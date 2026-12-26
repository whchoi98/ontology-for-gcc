"""Bedrock Converse (Claude Sonnet 5.6) + Cohere embed + Cohere rerank.

Common service for the chat router, the scenario summaries and the search
pipeline. Use ``from api.aws_clients import session`` for region pinning.

What Claude Sonnet 5.6 asks of a Converse request, encoded here (ADR-0023):

- No sampling parameters. ``temperature`` / ``topP`` / ``topK`` are rejected,
  so ``inferenceConfig`` carries ``maxTokens`` only.
- The model thinks before it answers and thinking counts toward ``maxTokens``.
  Budgets are generous (8192 by default); a small budget ends in ``max_tokens``
  before any text.
- Depth is ``output_config.effort`` (``settings.sonnet_effort``), sent through
  ``additionalModelRequestFields``. Thinking itself cannot be turned off
  (``disabled``, ``between_tools`` and ``budget_tokens`` are rejected).
- No forced tool: ``toolChoice`` ``tool`` / ``any`` is rejected. Send the tools
  and let the model choose (``auto``, the default).
- A response can open with a reasoning block. Read text with ``text_of()``,
  never ``content[0]['text']``.
- In a tool loop the reasoning blocks go back unchanged, signature included.
  ``StreamedMessage`` rebuilds the assistant message in stream order.
- A turn can end with ``refusal`` (or ``max_tokens``, …) instead of
  ``end_turn``. ``stop_note()`` has the sentence to show for each.
"""
from __future__ import annotations
import json
import logging
from functools import lru_cache
from typing import Any, List, Optional

from botocore.config import Config
from pydantic import BaseModel

from api.aws_clients import session
from api.config import settings

log = logging.getLogger("gcc.bedrock")

# botocore's defaults (60s per socket read, legacy retries with 5 attempts) let
# one stuck call hold a worker for minutes. For converse_stream the read
# timeout is the gap between chunks — the silent thinking phase included.
_BEDROCK_CONFIG = Config(
    connect_timeout=5,
    read_timeout=90,
    retries={'mode': 'standard', 'max_attempts': 2},
)

# Models that reject `output_config.effort`. Everything newer accepts it.
_NO_EFFORT = ('claude-3', 'sonnet-4-5', 'haiku-4-5', 'opus-4-1')


@lru_cache
def _client():
    return session().client('bedrock-runtime', config=_BEDROCK_CONFIG)


class ConverseRequest(BaseModel):
    system: str
    messages: List[dict]
    tool_specs: Optional[List[dict]] = None
    model_id: Optional[str] = None
    # Thinking counts toward this, so it is a ceiling for thinking + answer.
    max_tokens: int = 8192
    # Overrides settings.sonnet_effort for this call.
    effort: Optional[str] = None


def _kwargs(req: ConverseRequest) -> dict[str, Any]:
    model_id = req.model_id or settings.BEDROCK_CHAT_MODEL_ID
    kwargs: dict[str, Any] = {
        'modelId': model_id,
        'system': [{'text': req.system}],
        'messages': req.messages,
        'inferenceConfig': {'maxTokens': req.max_tokens},
    }
    effort = req.effort or settings.sonnet_effort
    if effort and not any(tag in model_id for tag in _NO_EFFORT):
        kwargs['additionalModelRequestFields'] = {'output_config': {'effort': effort}}
    if req.tool_specs:
        kwargs['toolConfig'] = {'tools': req.tool_specs}
    return kwargs


def converse(req: ConverseRequest) -> dict:
    """Single-shot Bedrock Converse — returns response dict."""
    return _client().converse(**_kwargs(req))


def converse_stream(req: ConverseRequest):
    """Generator yielding Bedrock streaming events (delta/tool-use)."""
    resp = _client().converse_stream(**_kwargs(req))
    for event in resp['stream']:
        yield event


def text_of(resp: dict) -> str:
    """The text of a Converse response: its text blocks, joined.

    The first block may be reasoning, and a refusal has no text block at all,
    so indexing ``content[0]['text']`` is not safe.
    """
    content = (((resp or {}).get('output') or {}).get('message') or {}).get('content') or []
    return ''.join(b['text'] for b in content if isinstance(b, dict) and isinstance(b.get('text'), str))


_STOP_NOTES = {
    'max_tokens': '응답이 길이 제한에 걸려 중간에서 끝났습니다',
    'refusal': '모델이 이 요청에는 답하지 않았습니다',
    'content_filtered': '응답이 콘텐츠 필터에 걸려 표시되지 않았습니다',
    'guardrail_intervened': '가드레일 정책에 따라 응답이 차단되었습니다',
    'guardrail_blocked': '가드레일 정책에 따라 차단되었습니다',
    'model_context_window_exceeded': '대화가 너무 길어 더 이어갈 수 없습니다. 새 대화를 시작해 주세요',
    'max_iterations': '도구 호출 횟수 한도에 도달해 여기서 멈췄습니다',
    'bedrock_error': '모델 호출에 실패했습니다. 잠시 뒤 다시 시도해 주세요',
}


def stop_note(stop_reason: Optional[str]) -> Optional[str]:
    """Sentence to show when a turn ended some other way than ``end_turn``.

    ``None`` for a normal end (``end_turn``, ``stop_sequence``) and while the
    reason is unknown (``None``); a generic sentence for a reason not listed.
    """
    if stop_reason in (None, 'end_turn', 'stop_sequence', 'tool_use'):
        return None
    return _STOP_NOTES.get(stop_reason, '응답이 정상적으로 끝나지 않았습니다')


def stream_text(req: ConverseRequest):
    """Yield the text of a streamed response, chunk by chunk.

    For the one-shot summaries (no tools). Reasoning deltas are skipped. When
    the response ends some other way than ``end_turn`` — cut at ``max_tokens``,
    refused — a last chunk says so, so a partial report is not read as whole.
    """
    stop_reason: Optional[str] = None
    for ev in converse_stream(req):
        if 'contentBlockDelta' in ev:
            text = (ev['contentBlockDelta'].get('delta') or {}).get('text')
            if text:
                yield text
        elif 'messageStop' in ev:
            stop_reason = ev['messageStop'].get('stopReason')
    note = stop_note(stop_reason)
    if note:
        yield f'\n\n({note})'


class StreamedMessage:
    """One ConverseStream response, rebuilt as content blocks in stream order.

    Feed it every stream event. ``feed`` returns the visible text an event
    carried (if any) so the caller can forward it as it arrives. Afterwards
    ``content()`` is the assistant message to append for the next round:
    reasoning blocks unchanged (signature or redacted bytes included), then
    text and toolUse blocks where they occurred.
    """

    def __init__(self) -> None:
        self._blocks: list[dict[str, Any]] = []
        self.stop_reason: Optional[str] = None

    def _open(self, kind: str, idx: Any) -> dict[str, Any]:
        # A delta belongs to the open block of its kind and index. Streams in
        # tests omit contentBlockIndex; consecutive same-kind deltas then group.
        if not self._blocks or self._blocks[-1]['kind'] != kind or self._blocks[-1]['idx'] != idx:
            self._blocks.append({'kind': kind, 'idx': idx, 'text': '', 'signature': '', 'redacted': b''})
        return self._blocks[-1]

    def feed(self, ev: dict) -> Optional[str]:
        if 'contentBlockStart' in ev:
            body = ev['contentBlockStart']
            start = body.get('start') or {}
            if 'toolUse' in start:
                tu = start['toolUse']
                self._blocks.append({
                    'kind': 'tool', 'idx': body.get('contentBlockIndex'),
                    'name': tu.get('name', ''), 'toolUseId': tu.get('toolUseId', ''),
                    'input_raw': '',
                })
        elif 'contentBlockDelta' in ev:
            body = ev['contentBlockDelta']
            idx = body.get('contentBlockIndex')
            delta = body.get('delta') or {}
            if 'text' in delta:
                chunk = delta['text'] or ''
                self._open('text', idx)['text'] += chunk
                return chunk or None
            if 'reasoningContent' in delta:
                rc = delta['reasoningContent'] or {}
                block = self._open('reasoning', idx)
                block['text'] += rc.get('text', '') or ''
                block['signature'] += rc.get('signature', '') or ''
                block['redacted'] += rc.get('redactedContent', b'') or b''
            elif 'toolUse' in delta:
                tool = next((b for b in reversed(self._blocks) if b['kind'] == 'tool'), None)
                if tool is not None:
                    tool['input_raw'] += delta['toolUse'].get('input', '') or ''
        elif 'messageStop' in ev:
            self.stop_reason = ev['messageStop'].get('stopReason')
        return None

    def text(self) -> str:
        return ''.join(b['text'] for b in self._blocks if b['kind'] == 'text')

    def tool_uses(self) -> list[dict[str, Any]]:
        """``[{toolUseId, name, input}]`` with the streamed JSON input parsed."""
        out: list[dict[str, Any]] = []
        for b in self._blocks:
            if b['kind'] != 'tool':
                continue
            raw = b['input_raw']
            try:
                parsed = json.loads(raw) if raw else {}
            except json.JSONDecodeError:
                log.warning("tool %s input is not valid JSON; raw=%r", b['name'], raw[:200])
                parsed = {}
            if not isinstance(parsed, dict):
                parsed = {}
            out.append({'toolUseId': b['toolUseId'], 'name': b['name'], 'input': parsed})
        return out

    def content(self) -> list[dict[str, Any]]:
        tools = iter(self.tool_uses())
        out: list[dict[str, Any]] = []
        for b in self._blocks:
            if b['kind'] == 'reasoning':
                if b['redacted']:
                    out.append({'reasoningContent': {'redactedContent': b['redacted']}})
                elif b['signature']:
                    out.append({'reasoningContent': {'reasoningText': {
                        'text': b['text'], 'signature': b['signature'],
                    }}})
            elif b['kind'] == 'text':
                if b['text']:
                    out.append({'text': b['text']})
            else:
                out.append({'toolUse': next(tools)})
        return out


def embed(texts: list[str]) -> list[list[float]]:
    """Cohere embed-v4. Returns list of float vectors (1536-dim by default, the
    dimension the index mapping in data/loader/opensearch_index.py declares).

    Response shape varies between Cohere versions and inference profiles —
    handle dict before list to avoid KeyError(0) on dict-style payloads.
    """
    body = json.dumps({'texts': texts, 'input_type': 'search_document'})
    resp = _client().invoke_model(modelId=settings.BEDROCK_EMBED_MODEL_ID, body=body)
    payload = json.loads(resp['body'].read())
    embeddings = payload.get('embeddings', [])
    # Cohere v4 dict shape: {'float': [[...], [...]]}
    if isinstance(embeddings, dict):
        return embeddings.get('float', embeddings.get('embeddings', []))
    # Cohere v3 list-of-dicts: [{'float': [...]}, ...]
    if isinstance(embeddings, list) and embeddings and isinstance(embeddings[0], dict) and 'float' in embeddings[0]:
        return [e['float'] for e in embeddings]
    # Plain list of lists
    if isinstance(embeddings, list):
        return embeddings
    return []


def rerank(query: str, docs: list[dict], top_k: int = 10) -> list[dict]:
    """Cohere rerank-v3 cross-region inference profile.

    Without a configured reranker (the default: none is offered in
    ap-northeast-2) the input order is returned with no call. Falls back to
    input order on any error (preserves RRF order from upstream).
    """
    if not docs:
        return []
    if not settings.BEDROCK_RERANKER_INFERENCE_PROFILE_ARN:
        return docs[:top_k]
    try:
        body = json.dumps({
            'query': query,
            'documents': [d.get('text', '') for d in docs],
            'top_n': min(top_k, len(docs)),
        })
        resp = _client().invoke_model(
            modelId=settings.BEDROCK_RERANKER_INFERENCE_PROFILE_ARN,
            body=body,
        )
        scores = json.loads(resp['body'].read())['results']
        ordered = sorted(scores, key=lambda r: r['relevance_score'], reverse=True)
        return [docs[r['index']] for r in ordered]
    except Exception:
        return docs[:top_k]

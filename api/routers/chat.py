"""POST /api/chat — Converse 다회차 + 10 도구 + Memory + Guardrail (SSE).

Plan 3 Task 3.4.3 — replaces the legacy mfg-template chat router.

One turn, as SSE events (`{"type": ..., "data": {...}}`):

    log     {guardrail: 'INPUT'|'OUTPUT', violations: [...], blocked: bool}
    log     {guardrail_error: 'INPUT'|'OUTPUT'}      the check could not run
    phase   {name: 'turn_start', persona}
    delta   {text}                                   answer text as it arrives
    log     {tool_call: name, input}
    log     {tool_result: name, output_summary}
    log     {bedrock_error: <exception type>}
    result  {final_text, stop_reason, stop_note, iterations, trace,
             suggested_followups}
    final   {ok}

`stop_reason` is `end_turn` for a complete answer. Anything else
(`max_tokens`, `refusal`, `guardrail_blocked`, `max_iterations`,
`bedrock_error`, …) is a turn the client must not replay as context;
`stop_note` is the sentence to show for it. @see ADR-0023
"""
from __future__ import annotations
import logging
import time
from typing import Optional

from fastapi import APIRouter
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field, field_validator

from api.config import settings
from api.services.bedrock import converse_stream, ConverseRequest, StreamedMessage, stop_note
from api.services.persona import system_prompt
from api.services.agent import available_tool_specs, dispatch
from api.services.agentcore import write_event
from api.services.guardrails import check as guardrail_check
from api.services.ops_metrics import push_guardrail
from api.services.sse import stream_phases
from api.services.followups import generate as generate_followups

log = logging.getLogger("gcc.chat")

router = APIRouter(prefix='/api', tags=['chat'])

# web/lib/input-limits.ts mirrors this (tests/api/test_web_contract.py).
MESSAGE_MAX_CHARS = 4000
# Prior messages taken from the client per request (20 turns).
HISTORY_MAX_MESSAGES = 40
# Model rounds per turn: each round is one Converse call, tools run between.
MAX_ROUNDS = 6


class ChatRequest(BaseModel):
    message: str = Field(min_length=1, max_length=MESSAGE_MAX_CHARS)
    persona_id: Optional[str] = 'marketing'
    session_id: str = Field(default='default', max_length=128)
    cust_id: Optional[str] = Field(default=None, max_length=64)
    history: list = Field(default_factory=list)  # 이전 turn (Bedrock messages 형식)

    @field_validator('message')
    @classmethod
    def _not_blank(cls, v: str) -> str:
        if not v.strip():
            raise ValueError('message must not be blank')
        return v


def _memory_id() -> str:
    # '' for AiStack's placeholder id: `write_event` is then a no-op.
    return settings.AGENTCORE_MEMORY_ID


def _history(raw: list) -> list[dict]:
    """Prior turns as Bedrock messages: text only, alternating, user first.

    The client holds the conversation, so what it sends is not trusted as is.
    Tool and reasoning blocks are dropped (a toolUse without its toolResult is
    rejected, and a reasoning block is only valid in the request that produced
    it), empty messages are skipped, and two messages of the same role in a row
    keep the later one — an unanswered question must not sit next to the new one.
    """
    out: list[dict] = []
    for m in raw[-HISTORY_MAX_MESSAGES:]:
        if not isinstance(m, dict) or m.get('role') not in ('user', 'assistant'):
            continue
        content = m.get('content')
        if isinstance(content, str):
            text = content
        elif isinstance(content, list):
            text = ''.join(
                b['text'] for b in content
                if isinstance(b, dict) and isinstance(b.get('text'), str)
            )
        else:
            continue
        text = text.strip()
        if not text:
            continue
        msg = {'role': m['role'], 'content': [{'text': text}]}
        if out and out[-1]['role'] == msg['role']:
            out[-1] = msg
        else:
            out.append(msg)
    while out and out[0]['role'] != 'user':
        out.pop(0)
    while out and out[-1]['role'] != 'assistant':
        out.pop()
    return out


def _summary(output: object) -> str:
    return str(output)[:200]


@router.post('/chat')
async def chat(req: ChatRequest):
    # A plain generator: every step blocks (Bedrock stream, Neptune, tools), and
    # stream_phases iterates sync generators in a worker thread, so a long
    # answer does not hold the event loop.
    def gen():
        persona = req.persona_id or 'marketing'

        def result(text: str, rounds: int, stop_reason: str, trace: list, followups: list) -> tuple:
            return ('result', {
                'final_text': text,
                'stop_reason': stop_reason,
                'stop_note': stop_note(stop_reason),
                'iterations': rounds,
                'trace': trace,
                'suggested_followups': followups,
            })

        # 1) input guardrail — the question only (tool results are not re-screened)
        verdict = guardrail_check(req.message, source='INPUT')
        if verdict.failed:
            yield ('log', {'guardrail_error': 'INPUT'})
        if verdict.violations:
            yield ('log', {'guardrail': 'INPUT', 'violations': verdict.violations,
                           'blocked': verdict.blocked})
            push_guardrail('INPUT', verdict.violations, verdict.text)
        if verdict.blocked:
            # A blocked question reaches neither the model nor the memory store.
            # The guardrail's message is the answer.
            yield ('delta', {'text': verdict.text})
            yield result(verdict.text, 0, 'guardrail_blocked', [], [])
            return
        question = verdict.text  # unchanged, or with sensitive values masked

        # 2) memory write (user turn)
        write_event(_memory_id(), persona, req.session_id, 'user', question, req.cust_id)

        sys_prompt = system_prompt(req.persona_id, 'B')
        messages = _history(req.history) + [
            {'role': 'user', 'content': [{'text': question}]},
        ]

        yield ('phase', {'name': 'turn_start', 'persona': req.persona_id})

        # 3) Converse loop with tool use. The assistant message of each round is
        # appended as StreamedMessage rebuilt it — reasoning blocks included, in
        # stream order — or the next round is rejected.
        answer = ''
        stop_reason = 'max_iterations'
        rounds = 0
        trace: list = []
        while rounds < MAX_ROUNDS:
            rounds += 1
            msg = StreamedMessage()
            try:
                for ev in converse_stream(ConverseRequest(
                    system=sys_prompt, messages=messages, tool_specs=available_tool_specs(),
                )):
                    chunk = msg.feed(ev)
                    if chunk:
                        yield ('delta', {'text': chunk})
            except Exception as e:
                log.exception("chat round %d failed: %s: %s", rounds, type(e).__name__, e)
                yield ('log', {'bedrock_error': type(e).__name__})
                answer = msg.text()
                stop_reason = 'bedrock_error'
                break

            answer = msg.text()
            content = msg.content()
            if content:
                messages.append({'role': 'assistant', 'content': content})

            tool_uses = msg.tool_uses()
            if msg.stop_reason != 'tool_use' or not tool_uses:
                # end_turn, or a stop that leaves nothing to run (max_tokens can
                # cut a toolUse block short — its input is not run).
                stop_reason = msg.stop_reason or 'unknown'
                break

            # 4) tool dispatch
            tool_results: list = []
            for tu in tool_uses:
                yield ('log', {'tool_call': tu['name'], 'input': tu['input']})
                t0 = time.monotonic()
                output = dispatch(tu['name'], tu['input'], persona, req.session_id, req.cust_id)
                trace.append({'tool': tu['name'], 'input': tu['input'],
                              'ms': int((time.monotonic() - t0) * 1000)})
                yield ('log', {'tool_result': tu['name'], 'output_summary': _summary(output)})
                tool_results.append({'toolResult': {
                    'toolUseId': tu['toolUseId'],
                    'content': [{'json': output}],
                }})
            messages.append({'role': 'user', 'content': tool_results})
        log.info("chat persona=%s rounds=%d stop=%s tools=%d", persona, rounds, stop_reason, len(trace))

        # 5) output guardrail + memory write (assistant)
        final_text = answer
        if final_text.strip():
            out = guardrail_check(final_text, source='OUTPUT')
            if out.failed:
                yield ('log', {'guardrail_error': 'OUTPUT'})
            if out.violations:
                yield ('log', {'guardrail': 'OUTPUT', 'violations': out.violations,
                               'blocked': out.blocked})
                push_guardrail('OUTPUT', out.violations, out.text)
            final_text = out.text
            if out.blocked:
                stop_reason = 'guardrail_blocked'
            write_event(_memory_id(), persona, req.session_id, 'assistant', final_text, req.cust_id)

        # Follow-ups only for a complete answer.
        followups = generate_followups(final_text, persona, question) if stop_reason == 'end_turn' else []

        yield result(final_text, rounds, stop_reason, trace, followups)

    return StreamingResponse(stream_phases(gen()), media_type='text/event-stream')

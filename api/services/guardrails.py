"""Bedrock Guardrail — check the chat input and the answer.

``check(text, source)`` returns a ``GuardrailVerdict``: the text to carry on
with, what the guardrail found, whether a policy blocked the text, and whether
the check itself failed. ``apply()`` is the older ``(text, violations)`` form
of the same call. Legacy ``apply_guardrail()`` is retained for backward compat
with mfg-template tests.
"""
from __future__ import annotations
import logging
from dataclasses import dataclass, field
from functools import lru_cache
from typing import Literal, Tuple, List

from api.aws_clients import bedrock_runtime, session
from api.config import settings

log = logging.getLogger("gcc.guardrails")


@lru_cache
def _client():
    return session().client('bedrock-runtime')


@dataclass(frozen=True)
class GuardrailVerdict:
    """Outcome of one guardrail check.

    ``text`` is what to carry on with: the input unchanged, the input with
    sensitive values masked, or — when ``blocked`` — the guardrail's own
    message, which is shown to the user and never sent to the model.
    """
    text: str
    violations: List[str] = field(default_factory=list)
    blocked: bool = False
    # The check could not run (API error). It fails open; the caller says so.
    failed: bool = False


def _findings(assessments: list) -> Tuple[List[str], bool]:
    """Names of what the guardrail acted on, and whether anything was blocked.

    A masked value (``ANONYMIZED``) is a finding but not a block: the masked
    text goes on to the model.
    """
    names: List[str] = []
    blocked = False

    def note(name: str, action: str) -> None:
        nonlocal blocked
        if action in ('', 'NONE'):
            return
        if name not in names:
            names.append(name)
        if action == 'BLOCKED':
            blocked = True

    for a in assessments or []:
        for t in (a.get('topicPolicy') or {}).get('topics') or []:
            note(t.get('name') or 'topic', t.get('action', ''))
        for f in (a.get('contentPolicy') or {}).get('filters') or []:
            note(f.get('type') or 'content', f.get('action', ''))
        words = a.get('wordPolicy') or {}
        for w in (words.get('customWords') or []) + (words.get('managedWordLists') or []):
            note('WORD_FILTER', w.get('action', ''))
        pii = a.get('sensitiveInformationPolicy') or {}
        for e in pii.get('piiEntities') or []:
            note(e.get('type') or 'PII', e.get('action', ''))
        for r in pii.get('regexes') or []:
            note(r.get('name') or 'PII', r.get('action', ''))
    return names, blocked


def check(text: str, source: str = 'INPUT') -> GuardrailVerdict:
    """Run ``text`` through the configured guardrail.

    ``source`` is ``'INPUT'`` or ``'OUTPUT'`` (Bedrock convention). With no
    guardrail configured, or for empty text, the text passes unchanged. On an
    API error the check fails open and the verdict carries ``failed=True`` —
    it never claims a pass.
    """
    if not settings.BEDROCK_GUARDRAIL_ID or not text.strip():
        return GuardrailVerdict(text)
    try:
        resp = _client().apply_guardrail(
            guardrailIdentifier=settings.BEDROCK_GUARDRAIL_ID,
            guardrailVersion='DRAFT',
            source=source,
            content=[{'text': {'text': text, 'qualifiers': []}}],
        )
    except Exception as e:
        log.warning("guardrail %s check failed: %s: %s", source, type(e).__name__, e)
        return GuardrailVerdict(text, failed=True)

    if resp.get('action', 'NONE') != 'GUARDRAIL_INTERVENED':
        return GuardrailVerdict(text)
    outputs = resp.get('outputs') or []
    out_text = (outputs[0].get('text') if outputs else None) or text
    violations, blocked = _findings(resp.get('assessments') or [])
    # Intervened without a finding we can read: treat it as a block, so the
    # guardrail's message is never taken for the user's question.
    if not violations:
        return GuardrailVerdict(out_text, ['unknown'], blocked=True)
    return GuardrailVerdict(out_text, violations, blocked=blocked)


def apply(text: str, source: str = 'INPUT') -> Tuple[str, List[str]]:
    """``check()`` as ``(text, violations)`` — for callers that only list them."""
    verdict = check(text, source)
    return verdict.text, verdict.violations


# ---- Legacy mfg-template compatibility (used by existing test_bedrock_services.py) ----
def apply_guardrail(
    text: str,
    guardrail_id: str = None,
    source: Literal['INPUT', 'OUTPUT'] = 'OUTPUT',
    guardrail_version: str = 'DRAFT',
) -> dict:
    """Legacy signature returning the raw Bedrock response dict."""
    gid = guardrail_id or settings.bedrock_guardrail_id
    return bedrock_runtime().apply_guardrail(
        guardrailIdentifier=gid,
        guardrailVersion=guardrail_version,
        source=source,
        content=[{'text': {'text': text}}],
    )

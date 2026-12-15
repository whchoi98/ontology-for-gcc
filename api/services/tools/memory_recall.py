"""Tool: memory_recall — long-term namespace 회상."""
from __future__ import annotations

from api.config import settings
from api.services import agentcore


def run(input: dict, *, persona_id: str, session_id: str, cust_id):
    memory_id = settings.AGENTCORE_MEMORY_ID
    reason = agentcore.unavailable_reason(memory_id)
    if reason:
        # An empty list alone reads as "nothing was said before"; the model is
        # told the store is not there, so it does not answer from a blank memory.
        return {'recalled': [], 'unavailable': reason}
    items = agentcore.recall(
        memory_id, persona_id, session_id,
        input.get('query', ''), cust_id, input.get('top_k', 5),
    )
    return {'recalled': items}

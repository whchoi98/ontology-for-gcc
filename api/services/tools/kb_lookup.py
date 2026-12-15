"""Tool: kb_lookup — Bedrock Knowledge Base retrieve."""
from __future__ import annotations
from functools import lru_cache

from api.aws_clients import session
from api.config import settings


@lru_cache
def _agent():
    return session().client('bedrock-agent-runtime')


def run(input: dict, *, persona_id: str, session_id: str, cust_id):
    kb_id = settings.BEDROCK_KB_ID
    if not kb_id:
        # No knowledge base is provisioned: say so, instead of "no document matched".
        return {'snippets': [], 'unavailable': 'not_configured'}
    try:
        resp = _agent().retrieve(
            knowledgeBaseId=kb_id,
            retrievalQuery={'text': input.get('query', '')},
            retrievalConfiguration={
                'vectorSearchConfiguration': {
                    'numberOfResults': input.get('top_k', 3),
                },
            },
        )
        return {
            'snippets': [
                r['content']['text']
                for r in resp.get('retrievalResults', [])
                if 'content' in r and 'text' in r['content']
            ],
        }
    except Exception as e:
        return {'snippets': [], 'error': str(e)}

"""Plan 3 Task 3.2.2 — /api/search + /api/search/stream router tests."""
from __future__ import annotations
import os

os.environ.setdefault('DEMO_PUBLIC_MODE', 'true')

from unittest.mock import patch
from fastapi.testclient import TestClient

from api.main import app

client = TestClient(app)


def test_search_post_returns_results():
    fake = {
        'query': 'q',
        'persona_id': 'marketing',
        'results': [{'id': 'X', 'text': 'x'}],
        'subgraph': {'nodes': [], 'edges': []},
    }
    with patch('api.routers.search._run_search', return_value=fake):
        r = client.post(
            '/api/search',
            json={'query': '고급휘발유 충성', 'persona_id': 'marketing'},
        )
    assert r.status_code == 200
    assert r.json()['results'][0]['id'] == 'X'


def test_search_stream_yields_phases():
    fake = {
        'query': 'q',
        'persona_id': 'marketing',
        'results': [{'id': 'X'}],
        'subgraph': {'nodes': [], 'edges': []},
    }
    with patch('api.routers.search._run_search', return_value=fake):
        with client.stream(
            'POST',
            '/api/search/stream',
            json={'query': 'x', 'persona_id': 'marketing'},
        ) as r:
            body = b''.join(r.iter_bytes())
    assert b'"type": "phase"' in body
    assert b'"type": "result"' in body
    assert b'"type": "final"' in body


def test_search_query_bounds():
    from api.routers.search import QUERY_MAX_CHARS

    fake = {'query': 'q', 'persona_id': 'marketing', 'results': [], 'subgraph': {'nodes': [], 'edges': []}}
    with patch('api.routers.search._run_search', return_value=fake) as run:
        empty = client.post('/api/search', json={'query': ''})
        too_long = client.post('/api/search', json={'query': '가' * (QUERY_MAX_CHARS + 1)})
        too_many = client.post('/api/search', json={'query': 'x', 'size': 51})
        at_limit = client.post('/api/search', json={'query': '가' * QUERY_MAX_CHARS, 'size': 50})
    assert empty.status_code == 422
    assert too_long.status_code == 422
    assert too_many.status_code == 422
    assert at_limit.status_code == 200
    assert run.call_count == 1

"""The web's mirror files against the API registries they copy.

`web/lib/{personas,ontology-meta,standards,input-limits,scenarios}.ts` restate
values whose source of truth is on the Python side. Nothing at build time ties
the two together, so this test reads the TypeScript literals with regular
expressions and compares. When it fails, fix the web file (or, for an
intended change, both sides) — see web/CLAUDE.md.
"""
from __future__ import annotations
import os
import re
from pathlib import Path

os.environ.setdefault('DEMO_PUBLIC_MODE', 'true')

import yaml

from api.routers.chat import MESSAGE_MAX_CHARS
from api.routers.objects import _TYPE_REGISTRY
from api.routers.search import QUERY_MAX_CHARS
from api.services.persona import PERSONA_REGISTRY
from data.schemas import ALL_CLASSES, ALL_RELATIONS

ROOT = Path(__file__).resolve().parents[2]
WEB_LIB = ROOT / 'web' / 'lib'

_STR = r'''["']([^"']*)["']'''


def _read(name: str) -> str:
    return (WEB_LIB / name).read_text(encoding='utf-8')


def _block(src: str, const: str) -> str:
    """The array literal assigned to `export const <const>`."""
    m = re.search(r'export const ' + re.escape(const) + r'\b[^=]*=\s*\[(.*?)\n\];', src, re.S)
    assert m, f'{const} not found'
    return m.group(1)


def _strings(text: str) -> list[str]:
    return re.findall(_STR, text)


# ---- personas.ts ↔ PERSONA_REGISTRY ----------------------------------------

def _web_personas() -> list[dict]:
    rows = re.findall(
        r'\{\s*id:\s*' + _STR + r',\s*label:\s*' + _STR + r',.*?priority:\s*\[(.*?)\]',
        _block(_read('personas.ts'), 'PERSONAS'),
    )
    return [{'id': i, 'label': label, 'priority': _strings(p)} for i, label, p in rows]


def test_personas_match_the_registry():
    web = _web_personas()
    assert [p['id'] for p in web] == list(PERSONA_REGISTRY)
    for p in web:
        api = PERSONA_REGISTRY[p['id']]
        assert p['label'] == api['name_kr'], p['id']
        assert p['priority'] == api['scenario_priority'], p['id']


def test_persona_type_lists_the_same_ids():
    src = _read('types.ts')
    m = re.search(r'export type Persona\s*=(.*?);', src, re.S)
    assert m
    assert _strings(m.group(1)) == list(PERSONA_REGISTRY)


# ---- scenarios.ts ----------------------------------------------------------

def _web_scenarios() -> list[tuple[str, str]]:
    return re.findall(
        r'\{\s*letter:\s*' + _STR + r',\s*href:\s*' + _STR,
        _block(_read('scenarios.ts'), 'SCENARIOS'),
    )


def test_fourteen_scenarios_a_to_n_each_with_a_page():
    scenarios = _web_scenarios()
    assert [letter for letter, _ in scenarios] == list('ABCDEFGHIJKLMN')
    for _, href in scenarios:
        assert (ROOT / 'web' / 'app' / href.lstrip('/') / 'page.tsx').is_file(), href


def test_persona_priorities_name_real_scenarios():
    letters = {letter for letter, _ in _web_scenarios()}
    for pid, spec in PERSONA_REGISTRY.items():
        assert set(spec['scenario_priority']) <= letters, pid


# ---- ontology-meta.ts ↔ _TYPE_REGISTRY, data/schemas.py --------------------

def _web_classes() -> list[dict]:
    rows = re.findall(
        r'\{\s*slug:\s*' + _STR + r',\s*label:\s*' + _STR + r',\s*schema:\s*' + _STR
        + r',.*?domain:\s*' + _STR,
        _block(_read('ontology-meta.ts'), 'CLASSES'),
    )
    return [{'slug': s, 'label': label, 'schema': schema, 'domain': d} for s, label, schema, d in rows]


def test_classes_match_the_object_registry():
    web = _web_classes()
    assert len(web) == 25
    assert {c['slug']: c['label'] for c in web} == {
        slug: spec['label'] for slug, spec in _TYPE_REGISTRY.items()
    }


def test_class_schema_names_match_the_pydantic_models():
    assert sorted(c['schema'] for c in _web_classes()) == sorted(c.__name__ for c in ALL_CLASSES)


def test_every_class_sits_in_a_declared_domain():
    src = _read('ontology-meta.ts')
    domains = re.findall(r'\{\s*id:\s*' + _STR, _block(src, 'DOMAINS'))
    assert len(domains) == 5
    assert {c['domain'] for c in _web_classes()} == set(domains)


def test_relations_match_the_schema():
    rows = re.findall(
        r'\[\s*' + _STR + r',\s*' + _STR + r',\s*' + _STR + r'\s*\]',
        _block(_read('ontology-meta.ts'), 'RELATIONS'),
    )
    assert len(rows) == 31
    assert sorted(rows) == sorted(tuple(r) for r in ALL_RELATIONS)


# ---- standards.ts ↔ ontology/standards/opinet_codes.yaml -------------------

def _codes() -> dict:
    with open(ROOT / 'ontology' / 'standards' / 'opinet_codes.yaml', encoding='utf-8') as f:
        return yaml.safe_load(f)


def _value_label(const: str) -> list[tuple[str, str]]:
    return re.findall(
        r'\{\s*value:\s*' + _STR + r',\s*label:\s*' + _STR,
        _block(_read('standards.ts'), const),
    )


def test_sido_list_matches_the_standard():
    web = _strings(_block(_read('standards.ts'), 'SIDO'))
    assert web == [v['sido_nm'] for v in _codes()['sido'].values()]
    assert len(web) == 17


def test_fuel_grades_match_the_standard():
    assert _value_label('FUEL_GRADES') == [
        (v['grade'], v['label_kr']) for v in _codes()['fuel_grade'].values()
    ]


def test_brands_match_the_standard():
    assert _value_label('BRANDS') == [
        (v['brand'], v['label_kr']) for v in _codes()['gass_trdm'].values()
    ]


# ---- input-limits.ts ↔ Pydantic Field(max_length) --------------------------

def _limit(name: str) -> int:
    m = re.search(r'export const ' + name + r'\s*=\s*(\d+)\s*;', _read('input-limits.ts'))
    assert m, name
    return int(m.group(1))


def test_input_limits_match_the_api_fields():
    from api.routers import compliance, external_signal, journey, weather

    assert _limit('CHAT_MSG_MAX') == MESSAGE_MAX_CHARS
    assert _limit('SEARCH_QUERY_MAX') == QUERY_MAX_CHARS
    assert _limit('WEATHER_QUESTION_MAX') == weather.NL_QUERY_MAX_CHARS
    assert _limit('COMPLIANCE_ACTION_MAX') == compliance.ACTION_MAX_CHARS
    assert _limit('CUST_ID_MAX') == journey.CUST_ID_MAX_CHARS == external_signal.CUST_ID_MAX_CHARS


def test_the_api_rejects_input_over_the_limit():
    import pytest
    from pydantic import ValidationError
    from api.routers import compliance, external_signal, journey, weather

    with pytest.raises(ValidationError):
        weather.CorrRequest(nl_query='가' * (weather.NL_QUERY_MAX_CHARS + 1))
    with pytest.raises(ValidationError):
        compliance.CheckRequest(
            target_cust_ids=['1'], marketing_action='가' * (compliance.ACTION_MAX_CHARS + 1))
    with pytest.raises(ValidationError):
        journey.JourneyRequest(cust_id='1' * (journey.CUST_ID_MAX_CHARS + 1))
    with pytest.raises(ValidationError):
        external_signal.FuseRequest(cust_id='1' * (external_signal.CUST_ID_MAX_CHARS + 1))
    # a value at the limit, and no value where the field is optional, pass
    assert weather.CorrRequest(nl_query='가' * weather.NL_QUERY_MAX_CHARS).nl_query
    assert weather.CorrRequest().nl_query is None
    assert external_signal.FuseRequest().cust_id is None


# ---- use-chat.ts ↔ agent tools, guardrail policy ---------------------------

def _record_keys(src: str, const: str) -> list[str]:
    m = re.search(r'const ' + re.escape(const) + r'\b[^=]*=\s*\{(.*?)\n\};', src, re.S)
    assert m, const
    return re.findall(r'^\s*([A-Za-z_]+):', m.group(1), re.M)


def test_every_agent_tool_has_a_label():
    from api.services.agent import TOOL_SPECS

    assert sorted(_record_keys(_read('use-chat.ts'), 'TOOL_LABELS')) == sorted(
        t['toolSpec']['name'] for t in TOOL_SPECS
    )


def test_every_guardrail_policy_has_a_label():
    stack = (ROOT / 'infra-cdk' / 'lib' / 'ai-stack.ts').read_text(encoding='utf-8')
    configured = set(re.findall(r"\{\s*type:\s*'([A-Z_]+)'", stack))
    assert configured, 'no guardrail filters found in ai-stack.ts'
    assert configured <= set(_record_keys(_read('use-chat.ts'), 'GUARDRAIL_LABELS'))


def test_history_sent_by_the_web_fits_what_the_api_keeps():
    from api.routers.chat import HISTORY_MAX_MESSAGES

    m = re.search(r'export const HISTORY_MAX_PAIRS\s*=\s*(\d+)\s*;', _read('use-chat.ts'))
    assert m
    assert int(m.group(1)) * 2 <= HISTORY_MAX_MESSAGES


def test_chat_samples_cover_every_department():
    src = _read('chat-samples.ts')
    m = re.search(r'export const CHAT_SAMPLES\b[^=]*=\s*\{(.*?)\n\};', src, re.S)
    assert m
    keys = re.findall(r'^\s*"?([a-z-]+)"?:\s*\[', m.group(1), re.M)
    assert keys == list(PERSONA_REGISTRY)

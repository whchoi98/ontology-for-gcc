"""GET /api/ontology/schema: the declared schema as one document.

The /meta page tells a reader which properties a class has, which one is its
id, how the loader keeps each, and which classes a relationship joins. Each of
those is tied here to the declaration it comes from: `data/schemas.py`,
`_TYPE_REGISTRY` in `api/routers/objects.py`, and what
`data.loader.cypher_bulk.load_label` writes for a record.
"""
from __future__ import annotations

import io
import os
import re
from datetime import date
from pathlib import Path
from typing import Any, Dict, List, Literal, Optional, Type, Union, get_args, get_origin
from unittest.mock import patch

os.environ.setdefault('DEMO_PUBLIC_MODE', 'true')

import pytest
from fastapi.testclient import TestClient
from pydantic import BaseModel, Field

from api.main import app
from api.routers.objects import _TYPE_REGISTRY
from api.services import ontology_schema
from data.loader import cypher_bulk
from data.schemas import ALL_CLASSES, ALL_RELATIONS, DataDepth, PriceSource

WEB_LIB = Path(__file__).resolve().parents[3] / 'web' / 'lib'


# Function-scoped: the auth bypass in conftest.py is patched in per test.
@pytest.fixture
def body() -> Dict[str, Any]:
    r = TestClient(app).get('/api/ontology/schema')
    assert r.status_code == 200
    return r.json()


@pytest.fixture
def classes(body: Dict[str, Any]) -> Dict[str, Dict[str, Any]]:
    return {c['name']: c for c in body['classes']}


def _field(classes: Dict[str, Dict[str, Any]], cls: str, name: str) -> Dict[str, Any]:
    return next(f for f in classes[cls]['fields'] if f['name'] == name)


# ---- the document covers exactly the declarations --------------------------

def test_classes_are_exactly_all_classes(body: Dict[str, Any]) -> None:
    assert [c['name'] for c in body['classes']] == [c.__name__ for c in ALL_CLASSES]
    assert body['class_count'] == len(ALL_CLASSES) == 25
    assert body['property_count'] == sum(len(c.model_fields) for c in ALL_CLASSES)


def test_every_property_of_every_model_with_its_required_flag(
    classes: Dict[str, Dict[str, Any]],
) -> None:
    for model in ALL_CLASSES:
        fields = classes[model.__name__]['fields']
        assert [f['name'] for f in fields] == list(model.model_fields)
        for f in fields:
            where = f"{model.__name__}.{f['name']}"
            assert f['required'] is model.model_fields[f['name']].is_required(), where


def test_relations_are_exactly_all_relations(body: Dict[str, Any]) -> None:
    declared = [tuple(r) for r in ALL_RELATIONS]
    # The flat list the endpoint has always returned: one row per class pair.
    assert [(r['source'], r['edge'], r['target']) for r in body['relations']] == declared
    assert body['relation_count'] == len(declared) == 31

    # The same pairs by type: a type appears once, with every pair that declares it.
    types = body['relation_types']
    edges = [t['edge'] for t in types]
    assert len(edges) == len(set(edges)) == body['relation_type_count']
    assert set(edges) == {edge for _s, edge, _t in declared}
    by_type = [(p['source'], t['edge'], p['target']) for t in types for p in t['pairs']]
    assert sorted(by_type) == sorted(declared)

    pairs = {t['edge']: [(p['source'], p['target']) for p in t['pairs']] for t in types}
    assert pairs['OF'] == [('FuelTransaction', 'FuelProduct'), ('CouponUse', 'Coupon')]
    assert pairs['AT_TIME'] == [('FuelTransaction', 'TimeSlot'), ('WeatherObservation', 'TimeSlot')]


def test_a_relationship_joins_declared_classes(body: Dict[str, Any]) -> None:
    names = {c['name'] for c in body['classes']}
    for t in body['relation_types']:
        for p in t['pairs']:
            assert {p['source'], p['target']} <= names, t['edge']


# ---- types, allowed values, defaults ---------------------------------------

def test_types_are_readable(classes: Dict[str, Dict[str, Any]]) -> None:
    assert _field(classes, 'Customer', 'cust_id')['type'] == 'str'
    assert _field(classes, 'Customer', 'age_val')['type'] == 'int'          # Optional[int]
    assert _field(classes, 'GasStation', 'lat')['type'] == 'float'
    assert _field(classes, 'Persona', 'kpi_focus')['type'] == 'list[str]'
    assert _field(classes, 'Cluster', 'centroid')['type'] == 'dict'
    for c in classes.values():
        for f in c['fields']:
            assert not re.search(r'typing\.|<class|Optional|Union', f['type']), f


def test_a_literal_field_lists_its_values(classes: Dict[str, Dict[str, Any]]) -> None:
    depth = _field(classes, 'Customer', 'data_depth')
    assert (depth['type'], depth['values']) == ('str', list(get_args(DataDepth)))
    source = _field(classes, 'FuelPrice', 'source')
    assert (source['type'], source['values']) == ('str', list(get_args(PriceSource)))
    assert _field(classes, 'Customer', 'cust_id')['values'] == []


def test_a_fixed_default_is_given_and_no_other(classes: Dict[str, Dict[str, Any]]) -> None:
    assert _field(classes, 'Customer', 'vip_yn')['default'] == 'N'
    assert _field(classes, 'Member', 'points')['default'] == 0
    assert _field(classes, 'Segment', 'similarity_threshold')['default'] == 0.7
    # None is a default like any other: the key is there and holds null.
    age = _field(classes, 'Customer', 'age_val')
    assert 'default' in age and age['default'] is None
    # A required field has none, and neither has one a factory computes.
    assert 'default' not in _field(classes, 'Customer', 'cust_id')
    extras = _field(classes, 'ConsumptionIndex', 'extras')
    assert extras['required'] is False and 'default' not in extras


class _Hostile:
    def __str__(self) -> str:
        raise RuntimeError('not printable')


def test_a_default_json_cannot_hold_and_a_factory_do_not_take_the_endpoint_down() -> None:
    """No class model has these today; one that starts to must still be served."""

    class Throwaway(BaseModel):
        made: list = Field(default_factory=list)
        stamp: str = Field(default_factory=lambda: 'generated')
        since: date = date(2026, 1, 1)
        ratio: float = float('nan')
        tags: frozenset = frozenset({'a'})
        odd: Any = _Hostile()
        kind: Literal['a', 'b'] = 'a'
        limit: Optional[int] = None

    ontology_schema.schema.cache_clear()
    try:
        with patch.object(ontology_schema, 'ALL_CLASSES', [*ALL_CLASSES, Throwaway]):
            r = TestClient(app).get('/api/ontology/schema')
    finally:
        ontology_schema.schema.cache_clear()  # the next caller gets the real one

    assert r.status_code == 200
    body = r.json()
    assert body['class_count'] == len(ALL_CLASSES) + 1
    cls = body['classes'][-1]
    fields = {f['name']: f for f in cls['fields']}

    # A factory computes a value per record, so there is no default to show.
    assert 'default' not in fields['made'] and fields['made']['required'] is False
    assert 'default' not in fields['stamp']
    # A default JSON cannot hold is given as text.
    assert fields['since']['default'] == '2026-01-01'
    assert fields['ratio']['default'] == 'nan'
    assert fields['tags']['default'] == "frozenset({'a'})"
    assert fields['odd']['default'] == '_Hostile'
    assert (fields['kind']['default'], fields['kind']['values']) == ('a', ['a', 'b'])
    assert 'default' in fields['limit'] and fields['limit']['default'] is None
    assert [fields[n]['type'] for n in ('made', 'since', 'tags', 'odd')] == ['list', 'date', 'frozenset', 'Any']

    # The object registry does not know it: nothing is made up for it.
    assert (cls['label'], cls['slug'], cls['id_prop'], cls['loaded']) == (None, None, None, False)
    assert not any('storage' in f or f['identifier'] for f in cls['fields'])


# ---- label, slug and id property: the object registry ----------------------

def test_the_id_property_of_each_class_is_the_object_registry_s(
    classes: Dict[str, Dict[str, Any]],
) -> None:
    assert {c['slug'] for c in classes.values()} == set(_TYPE_REGISTRY)
    for model in ALL_CLASSES:
        c = classes[model.__name__]
        spec = _TYPE_REGISTRY[c['slug']]
        assert (c['label'], c['id_prop']) == (spec['label'], spec['id_prop'])
        flagged = [f['name'] for f in c['fields'] if f['identifier']]
        assert flagged == ([spec['id_prop']] if spec['id_prop'] in model.model_fields else [])

    # The loader's label is not always the class name.
    assert classes['SurveyResponse']['label'] == 'Survey'
    assert classes['CampaignSms']['label'] == 'CampaignSMS'
    # Five classes are looked up by a key that is not one of their declared
    # properties (the loader adds it, see the storage test below).
    undeclared = sorted(n for n, c in classes.items() if not any(f['identifier'] for f in c['fields']))
    assert undeclared == ['CampaignAggregation', 'ConsumptionIndex', 'FuelPrice', 'Member', 'WeatherObservation']


def test_the_web_mirror_names_the_same_classes(classes: Dict[str, Dict[str, Any]]) -> None:
    """SchemaViews finds a class of the document by its schema name in
    web/lib/ontology-meta.ts and links it by slug."""
    src = (WEB_LIB / 'ontology-meta.ts').read_text(encoding='utf-8')
    string = r'''["']([^"']*)["']'''
    rows = re.findall(r'\{\s*slug:\s*' + string + r',\s*label:\s*' + string + r',\s*schema:\s*' + string, src)
    assert len(rows) == 25
    assert {schema: (slug, label) for slug, label, schema in rows} == {
        name: (c['slug'], c['label']) for name, c in classes.items()
    }


# ---- storage: what the loader writes ---------------------------------------

def _sample(tp: Any) -> Any:
    """A value of the annotated type."""
    origin = get_origin(tp)
    if origin is Union:  # Optional[X]
        return _sample(next(a for a in get_args(tp) if a is not type(None)))
    if origin is Literal:
        return get_args(tp)[0]
    if tp is dict or origin is dict:
        return {'k': 1}
    if origin is list:
        return ['x']
    return {str: 'x', int: 1, float: 1.5}[tp]


class _OneObjectS3:
    """An S3 prefix that holds one NDJSON object, as `load_label` reads it."""

    def __init__(self, lines: List[str]) -> None:
        self._body = '\n'.join(lines).encode('utf-8')

    def get_paginator(self, _name: str) -> '_OneObjectS3':
        return self

    def paginate(self, **_kwargs: Any) -> List[Dict[str, Any]]:
        return [{'Contents': [{'Key': 'nodes/sample/all.ndjson'}]}]

    def get_object(self, **_kwargs: Any) -> Dict[str, Any]:
        return {'Body': io.BytesIO(self._body)}


def _written_by_the_loader(model: Type[BaseModel], label: str, pk_field: str) -> Dict[str, Any]:
    """The properties `load_label` sets on the node of one full record."""
    values = {n: _sample(info.annotation) for n, info in model.model_fields.items()}
    line = model.model_construct(**values).model_dump_json()  # what data/load.py uploads
    with patch.object(cypher_bulk, '_flush_batch') as flush, \
         patch.object(cypher_bulk, 'synthetic_bucket', return_value='bucket'):
        cypher_bulk.load_label(_OneObjectS3([line]), 'nodes/sample/', label, pk_field)
    _label, _pk, batch = flush.call_args[0]
    assert len(batch) == 1
    return batch[0]


def test_storage_is_what_the_loader_writes(classes: Dict[str, Dict[str, Any]]) -> None:
    node_map = {label: pk for _prefix, label, pk in cypher_bulk.NODE_MAP}
    dropped = set()
    for model in ALL_CLASSES:
        c = classes[model.__name__]
        assert c['loaded'] is (c['label'] in node_map), c['name']
        by_storage: Dict[Optional[str], set] = {'node': set(), 'dropped': set(), None: set()}
        for f in c['fields']:
            by_storage[f.get('storage')].add(f['name'])

        if not c['loaded']:
            # No loader code to read it from: nothing is said.
            assert not by_storage['node'] and not by_storage['dropped'], c['name']
            continue

        # The page says the loader adds the id property: it must be the key
        # the loader merges on.
        assert node_map[c['label']] == c['id_prop'], c['name']
        written = _written_by_the_loader(model, c['label'], c['id_prop'])
        assert not by_storage[None], c['name']
        assert set(written) - {'__pk'} == by_storage['node'] | {c['id_prop']}, c['name']
        assert not set(written) & by_storage['dropped'], c['name']
        assert written[c['id_prop']], c['name']
        dropped |= {(c['name'], n) for n in by_storage['dropped']}

    assert sorted(n for n, c in classes.items() if not c['loaded']) == ['Channel', 'FuelProduct', 'PaymentMethod']
    assert dropped == {
        ('Persona', 'kpi_focus'),
        ('Cluster', 'centroid'),
        ('Segment', 'seed_cust_ids'),
        ('SurveyResponse', 'inconvenience_factors'),
        ('ConsumptionIndex', 'extras'),
    }


def test_the_web_knows_every_storage_value(classes: Dict[str, Dict[str, Any]]) -> None:
    src = (WEB_LIB / 'ontology-schema.ts').read_text(encoding='utf-8')
    m = re.search(r'export type FieldStorage\s*=([^;]*);', src)
    assert m
    sent = {f['storage'] for c in classes.values() for f in c['fields'] if 'storage' in f}
    assert sent <= set(re.findall(r'''['"]([a-z_]+)['"]''', m.group(1)))


# ---- the graph is never asked, and the document is built once --------------

def test_the_graph_is_not_asked() -> None:
    asked = AssertionError('the schema endpoint asked Neptune')
    ontology_schema.schema.cache_clear()
    try:
        with patch('api.services.neptune.open_cypher', side_effect=asked) as service, \
                patch('api.routers.objects.open_cypher', side_effect=asked) as router, \
                patch('data.loader.cypher_bulk._post_cypher', side_effect=asked) as loader:
            r = TestClient(app).get('/api/ontology/schema')
    finally:
        ontology_schema.schema.cache_clear()
    assert r.status_code == 200
    assert not (service.called or router.called or loader.called)


def test_the_schema_is_built_once() -> None:
    assert ontology_schema.schema() is ontology_schema.schema()

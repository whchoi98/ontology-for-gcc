"""The ontology as it is declared: every class with its properties, every
relationship type with the class pairs it joins. `GET /api/ontology/schema`
returns it for the /meta page.

Three declarations are joined here, and none of them is the graph:

* `data/schemas.py`: the class models (`ALL_CLASSES`) and the relationships
  (`ALL_RELATIONS`)
* `api/routers/objects.py` `_TYPE_REGISTRY`: the Neptune label, the URL slug
  and the id property of each class
* `data/loader/cypher_bulk.py` `NODE_MAP`: the classes the loader writes

Nothing here asks Neptune, so there is no fallback and no error state. The
document says what is declared and what the loader does with a record, not
what a graph holds.

Shape (the keys `schema_summary()` returned before are kept):

    class_count, property_count, relation_count, relation_type_count
    classes[]         name, label, slug, id_prop, loaded, fields[]
      fields[]        name, type, values, required, identifier,
                      default  only when the field has a fixed default
                      storage  only when the loader shows what it does
    relations[]       source, edge, target       one per declared class pair
    relation_types[]  edge, pairs[] {source, target}
"""
from __future__ import annotations

import json
import re
import types
from functools import lru_cache
from typing import Any, Dict, List, Literal, Optional, Sequence, Set, Tuple, Type, Union, get_args, get_origin

from pydantic import BaseModel
from pydantic.fields import FieldInfo

from data.schemas import ALL_CLASSES, ALL_RELATIONS

_SCALARS: Dict[Any, str] = {str: 'str', int: 'int', float: 'float', bool: 'bool'}
# `X | None` is a `types.UnionType` from Python 3.10; 3.9 only has `typing.Union`.
_UNIONS = tuple(u for u in (Union, getattr(types, 'UnionType', None)) if u is not None)
# JSON arrays and objects in a record: `cypher_bulk._flatten_props` skips them.
_CONTAINERS = (list, tuple, set, frozenset, dict)


def _text(value: Any) -> str:
    try:
        return str(value)
    except Exception:  # a __str__ that raises must not take the endpoint down
        return type(value).__name__


def _json(value: Any) -> Any:
    """`value` as JSON holds it, or as text when JSON cannot hold it (a date, a
    set, NaN). The response encoder refuses those, so they never reach it."""
    try:
        return json.loads(json.dumps(value, allow_nan=False))
    except Exception:  # whatever a default is, describing it must not raise
        return _text(value)


def _optional_arg(tp: Any) -> Any:
    """`X` for `Optional[X]`, else the annotation itself."""
    if get_origin(tp) in _UNIONS:
        args = [a for a in get_args(tp) if a is not type(None)]
        if len(args) == 1:
            return args[0]
    return tp


def _describe(tp: Any) -> Tuple[str, List[Any]]:
    """(readable type, allowed values) of a field annotation."""
    tp = _optional_arg(tp)  # `required` already says whether a value may be missing
    origin = get_origin(tp)
    if origin in _UNIONS:
        return ' | '.join(_describe(a)[0] for a in get_args(tp) if a is not type(None)), []
    if origin is Literal:
        values = list(get_args(tp))
        kinds: List[str] = []
        for v in values:
            kind = _SCALARS.get(type(v), type(v).__name__)
            if kind not in kinds:
                kinds.append(kind)
        return ' | '.join(kinds), [_json(v) for v in values]
    if origin is not None:  # list[str], dict[str, int]
        inner = [('...', []) if a is Ellipsis else _describe(a) for a in get_args(tp)]
        name = getattr(origin, '__name__', _text(origin))
        # The values of `list[Literal[...]]` are the values of the field.
        values = inner[0][1] if len(inner) == 1 else []
        return f"{name}[{', '.join(n for n, _ in inner)}]", values
    if isinstance(tp, type):
        return _SCALARS.get(tp, tp.__name__), []
    return _text(tp).replace('typing.', ''), []


def _storage(tp: Any) -> Optional[str]:
    """What `data.loader.cypher_bulk.load_label` does with a field of this type.

    `node`     a scalar: written as a node property when the record has a value
    `dropped`  a list or an object: `_flatten_props` leaves it out of the node
    None       the loader code does not make it clear for this type
    """
    tp = _optional_arg(tp)
    origin = get_origin(tp)
    if origin is Literal:
        return 'node' if all(type(v) in _SCALARS for v in get_args(tp)) else None
    base = origin or tp
    if not isinstance(base, type):
        return None
    if issubclass(base, _CONTAINERS) or issubclass(base, BaseModel):
        return 'dropped'
    return 'node' if base in _SCALARS else None


def _field(name: str, info: FieldInfo, id_prop: Optional[str], loaded: bool) -> Dict[str, Any]:
    type_name, values = _describe(info.annotation)
    out: Dict[str, Any] = {
        'name': name,
        'type': type_name,
        'values': values,
        'required': info.is_required(),
        'identifier': name == id_prop,
    }
    # A factory computes a value per record, so there is no one default to
    # show (`info.default` is then pydantic's "undefined" marker).
    if not info.is_required() and info.default_factory is None:
        out['default'] = _json(info.default)
    storage = _storage(info.annotation) if loaded else None
    if storage is not None:
        out['storage'] = storage
    return out


def _slug(name: str) -> str:
    """`SurveyResponse` -> `survey_response`: how `_TYPE_REGISTRY` keys a class."""
    return re.sub(r'(?<=[a-z0-9])(?=[A-Z])', '_', name).lower()


def _registry() -> Dict[str, Dict[str, str]]:
    # Imported here: it is a router module, and a router imports this service.
    from api.routers.objects import _TYPE_REGISTRY
    return _TYPE_REGISTRY


def _loaded_labels() -> Set[str]:
    # Imported here: the loader module brings in boto3 and requests, which
    # nothing else in this service needs.
    from data.loader.cypher_bulk import NODE_MAP
    return {label for _prefix, label, _pk in NODE_MAP}


def _class(model: Type[BaseModel], registry: Dict[str, Dict[str, str]], loaded_labels: Set[str]) -> Dict[str, Any]:
    slug = _slug(model.__name__)
    spec = registry.get(slug)
    # The loader's label can differ from the class name (Survey, CampaignSMS).
    label = spec['label'] if spec else None
    id_prop = spec['id_prop'] if spec else None
    loaded = label in loaded_labels
    return {
        'name': model.__name__,
        'label': label,
        'slug': slug if spec else None,
        'id_prop': id_prop,
        'loaded': loaded,
        'fields': [_field(n, info, id_prop, loaded) for n, info in model.model_fields.items()],
    }


def build(classes: Sequence[Type[BaseModel]], relations: Sequence[Tuple[str, str, str]]) -> Dict[str, Any]:
    """The document for the given declarations. A class the object registry
    does not know has no label, slug or id property, and no storage."""
    registry = _registry()
    loaded_labels = _loaded_labels()
    described = [_class(c, registry, loaded_labels) for c in classes]

    # One edge name can join several class pairs (OF, AT_TIME).
    pairs: Dict[str, List[Dict[str, str]]] = {}
    for source, edge, target in relations:
        pairs.setdefault(edge, []).append({'source': source, 'target': target})

    return {
        'class_count': len(described),
        'property_count': sum(len(c['fields']) for c in described),
        'relation_count': len(relations),
        'relation_type_count': len(pairs),
        'classes': described,
        'relations': [{'source': s, 'edge': e, 'target': t} for s, e, t in relations],
        'relation_types': [{'edge': edge, 'pairs': p} for edge, p in pairs.items()],
    }


@lru_cache(maxsize=1)
def schema() -> Dict[str, Any]:
    """The whole schema. The declarations are import-time constants, so it is
    built once per process; callers must not change what they get."""
    return build(ALL_CLASSES, ALL_RELATIONS)

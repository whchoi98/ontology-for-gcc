"""Store contents — what GET /api/ops/stores reports.

What the two data stores hold right now: the classes and relationships of the
Neptune graph and the documents of the OpenSearch Serverless index.
`infra_status` answers "is the resource up"; this answers "what is in it".

The rules are those of `infra_status`. Each store answers on its own, and inside
a store each read does: a class whose count did not come back carries its own
`error` and no figure — a count this page did not get is `None`, never a zero,
and a total is given only when every row answered. The reads run in parallel
under one deadline and the result is kept for ``CACHE_TTL_S`` per task (the
counts change only on a data reload).

Only names, counts and samples leave this module: no endpoint or ARN, no vector,
and of a document only the three fields in ``_SAMPLE_FIELDS``.

@see ADR-0025
"""
from __future__ import annotations

import concurrent.futures
import datetime as _dt
import logging
import threading
import time
from typing import Any, Callable, Dict, List, Optional, Tuple, TypeVar

from pydantic import BaseModel

from api.config import settings
from api.services import infra_status, neptune
from api.services.infra_status import ProbeError, Skip, attempt

log = logging.getLogger("gcc.store_contents")

CACHE_TTL_S = 60
# Both stores together, inside CloudFront's 30 s origin timeout.
_DEADLINE_S = 12
# One Cypher query. Neptune's own HTTP timeout (120 s) is longer than the page waits.
_QUERY_TIMEOUT_S = 8
_GRAPH_BUDGET_S = _DEADLINE_S - 1
_SEARCH_TIMEOUT_S = 4
# The index is asked up to eight times, one request after another. A request is
# sent only while it can still end inside the deadline.
_SEARCH_BUDGET_S = _DEADLINE_S - 1

SAMPLES = 5
TEXT_CHARS = 120
NAME_CHARS = 80

T = TypeVar("T")


# ─── what the page gets ─────────────────────────────────────────────────────


class ClassCount(BaseModel):
    label: str  # the label nodes are loaded under (`Survey`, not `SurveyResponse`)
    slug: str  # its object-explorer route: /objects/<slug>
    count: Optional[int] = None
    sample_id: Optional[str] = None  # one id of the class, to open in the explorer
    error: Optional[ProbeError] = None  # why this row has no count


class RelationshipCount(BaseModel):
    rel: str
    # The labels the loader joins with it; empty for a type the loader does not declare.
    sources: List[str] = []
    targets: List[str] = []
    count: Optional[int] = None


class GraphContents(BaseModel):
    nodes: Optional[int] = None  # only when every class answered
    edges: Optional[int] = None
    classes: List[ClassCount] = []
    relationships: List[RelationshipCount] = []
    # The relationship counts are one query of their own: without it the declared
    # types are listed with no figures.
    relationships_error: Optional[ProbeError] = None
    error: Optional[ProbeError] = None


class LabelCount(BaseModel):
    label: str
    count: int


class VectorField(BaseModel):
    field: str
    dimension: Optional[int] = None
    method: Optional[str] = None
    space_type: Optional[str] = None
    engine: Optional[str] = None


class SearchSample(BaseModel):
    id: Optional[str] = None  # the application id (`doc_id`), not the index's `_id`
    class_name: Optional[str] = None
    text: Optional[str] = None  # at most TEXT_CHARS characters


class SearchContents(BaseModel):
    index: Optional[str] = None
    documents: Optional[int] = None
    # Three more reads of the same index, each with its own reason: the count can
    # answer while the aggregation, the mapping or the samples cannot.
    classes: List[LabelCount] = []
    classes_error: Optional[ProbeError] = None
    vector: Optional[VectorField] = None
    vector_error: Optional[ProbeError] = None
    samples: List[SearchSample] = []
    samples_error: Optional[ProbeError] = None
    error: Optional[ProbeError] = None


class StoreContents(BaseModel):
    checked_at: str  # ISO 8601, UTC — when the reads ran, not when this copy was served
    cache_ttl_s: int
    graph: GraphContents
    search: SearchContents


def _cut(text: Any, chars: int) -> Optional[str]:
    if text is None:
        return None
    text = " ".join(str(text).split())
    return text if len(text) <= chars else text[: chars - 1] + "…"


# ─── graph ──────────────────────────────────────────────────────────────────

_REL_COUNTS = "MATCH ()-[r]->() RETURN type(r) AS rel, count(r) AS c"

_graph_pool = concurrent.futures.ThreadPoolExecutor(max_workers=8, thread_name_prefix="store-graph")


def _class_specs() -> List[Tuple[str, str, str]]:
    """(slug, label, id property) of the 25 classes of the object registry."""
    from api.routers.objects import _TYPE_REGISTRY

    return [(slug, spec["label"], spec["id_prop"]) for slug, spec in _TYPE_REGISTRY.items()]


def _declared_relationships() -> Dict[str, Tuple[List[str], List[str]]]:
    """Relationship type → the labels the loader joins with it (data/loader EDGE_MAP)."""
    from data.loader.cypher_bulk import EDGE_MAP, _edge_cypher_type

    declared: Dict[str, Tuple[List[str], List[str]]] = {}
    for spec in EDGE_MAP:
        sources, targets = declared.setdefault(_edge_cypher_type(spec.edge_type), ([], []))
        if spec.source_label not in sources:
            sources.append(spec.source_label)
        if spec.target_label not in targets:
            targets.append(spec.target_label)
    return declared


def _cypher(query: str) -> List[Dict[str, Any]]:
    return neptune.open_cypher(query=query, parameters={}, timeout=_QUERY_TIMEOUT_S).get("results") or []


def _class_row(slug: str, label: str, id_prop: str) -> ClassCount:
    """Count and one id of a class. `label` and `id_prop` come from the object
    registry, never from a request."""
    row = ClassCount(label=label, slug=slug)
    counted, reason = attempt(
        f"graph count {label}",
        lambda: int((_cypher(f"MATCH (n:{label}) RETURN count(n) AS c") or [{}])[0].get("c", 0)),
    )
    if counted is None:
        return row.model_copy(update={"error": reason})
    if counted == 0:
        return row.model_copy(update={"count": 0})
    # The sample is the less certain read and must not cost the count.
    sampled, _ = attempt(
        f"graph sample {label}",
        lambda: _cypher(f"MATCH (n:{label}) RETURN n.{id_prop} AS id LIMIT 1"),
    )
    sample = (sampled or [{}])[0].get("id") if sampled else None
    return row.model_copy(update={"count": counted, "sample_id": _cut(sample, NAME_CHARS)})


def _relationships() -> Tuple[List[RelationshipCount], Optional[ProbeError]]:
    declared, _ = attempt("declared relationships", _declared_relationships)
    declared = declared or {}
    counted, reason = attempt("graph relationship counts", lambda: _cypher(_REL_COUNTS))
    if counted is None:
        return (
            [RelationshipCount(rel=rel, sources=s, targets=t) for rel, (s, t) in declared.items()],
            reason,
        )
    counts = {str(r["rel"]): int(r["c"]) for r in counted if r.get("rel") and r.get("c") is not None}
    rows = [
        RelationshipCount(rel=rel, sources=s, targets=t, count=counts.get(rel, 0))
        for rel, (s, t) in declared.items()
    ]
    rows += [RelationshipCount(rel=rel, count=n) for rel, n in counts.items() if rel not in declared]
    return rows, None


def _graph() -> GraphContents:
    if not neptune.NEPTUNE_ENDPOINT:
        return GraphContents(error="not_configured")
    deadline = time.monotonic() + _GRAPH_BUDGET_S
    specs = _class_specs()
    class_futures = [(spec, _graph_pool.submit(_class_row, *spec)) for spec in specs]
    rel_future = _graph_pool.submit(_relationships)

    def wait(future: "concurrent.futures.Future[T]", late: T) -> T:
        try:
            return future.result(timeout=max(0.0, deadline - time.monotonic()))
        except concurrent.futures.TimeoutError:
            return late

    classes = [
        wait(future, ClassCount(label=label, slug=slug, error="unreachable"))
        for (slug, label, _), future in class_futures
    ]
    relationships, relationships_error = wait(rel_future, ([], "unreachable"))

    reasons = {row.error for row in classes}
    if None not in reasons and relationships_error is not None:
        # Nothing answered: one reason for the store, not twenty-five failed rows.
        only = reasons.pop() if len(reasons) == 1 else "error"
        return GraphContents(error=only)
    complete = reasons == {None}
    return GraphContents(
        nodes=sum(row.count or 0 for row in classes) if complete else None,
        edges=(
            sum(row.count or 0 for row in relationships) if relationships_error is None else None
        ),
        classes=classes,
        relationships=relationships,
        relationships_error=relationships_error,
    )


# ─── search ─────────────────────────────────────────────────────────────────

_SAMPLE_FIELDS = ["doc_id", "class_name", "text"]  # an allow-list: the vector never leaves


def _label_counts(client: Any, index: str) -> List[LabelCount]:
    body = {"size": 0, "aggs": {"by_class": {"terms": {"field": "class_name", "size": 50}}}}
    found = client.search(index=index, body=body, request_timeout=_SEARCH_TIMEOUT_S)
    return [
        LabelCount(label=str(b["key"]), count=int(b["doc_count"]))
        for b in found["aggregations"]["by_class"]["buckets"]
    ]


def _vector_field(client: Any, index: str) -> VectorField:
    mapping = client.indices.get_mapping(index=index, request_timeout=_SEARCH_TIMEOUT_S)
    for body in mapping.values():
        for name, prop in ((body.get("mappings") or {}).get("properties") or {}).items():
            if prop.get("type") == "knn_vector":
                method = prop.get("method") or {}
                return VectorField(
                    field=name,
                    dimension=prop.get("dimension"),
                    method=method.get("name"),
                    space_type=method.get("space_type"),
                    engine=method.get("engine"),
                )
    raise Skip("not_found")


def _samples(client: Any, index: str, labels: List[str], in_time: Callable[[], bool]) -> List[SearchSample]:
    """One document of each of the largest classes, so the samples show what kinds
    of thing the index holds; without the class counts, the first few documents.
    Stops asking when ``in_time`` says another request would not end in time."""

    def hits(query: Dict[str, Any], size: int) -> List[SearchSample]:
        body = {"size": size, "query": query, "_source": {"includes": _SAMPLE_FIELDS}}
        found = client.search(index=index, body=body, request_timeout=_SEARCH_TIMEOUT_S)
        return [
            SearchSample(
                id=_cut(src.get("doc_id"), NAME_CHARS),
                class_name=_cut(src.get("class_name"), NAME_CHARS),
                text=_cut(src.get("text"), TEXT_CHARS),
            )
            for src in (hit.get("_source") or {} for hit in found["hits"]["hits"])
        ]

    if not labels:
        return hits({"match_all": {}}, SAMPLES)
    out: List[SearchSample] = []
    for label in labels[:SAMPLES]:
        if out and not in_time():
            break
        out += hits({"bool": {"filter": [{"term": {"class_name": label}}]}}, 1)
    return out


def _search() -> SearchContents:
    index = settings.OPENSEARCH_INDEX
    base = SearchContents(index=index)
    started = time.monotonic()

    def in_time() -> bool:
        return time.monotonic() - started + _SEARCH_TIMEOUT_S <= _SEARCH_BUDGET_S

    def read(what: str, ask: Callable[[], T]) -> Tuple[Optional[T], Optional[ProbeError]]:
        """A secondary read, or ``unreachable`` when the index answers too slowly
        for one more request: the group would be cut at the deadline and lose its count."""
        if not in_time():
            log.warning("store contents: %s not asked, the index answers too slowly", what)
            return None, "unreachable"
        return attempt(what, ask)

    def count() -> Tuple[Any, int]:
        if not settings.OPENSEARCH_ENDPOINT:
            raise Skip("not_configured")
        from api.services import opensearch

        client = opensearch.client()
        return client, int(client.count(index=index, request_timeout=_SEARCH_TIMEOUT_S)["count"])

    counted, reason = attempt("search index count", count)
    if counted is None:
        return base.model_copy(update={"error": reason})
    client, documents = counted
    classes, classes_error = read("search index classes", lambda: _label_counts(client, index))
    vector, vector_error = read("search index mapping", lambda: _vector_field(client, index))
    samples, samples_error = read(
        "search index samples",
        lambda: _samples(client, index, [c.label for c in classes or []], in_time),
    )
    return base.model_copy(update={
        "documents": documents,
        "classes": classes or [],
        "classes_error": classes_error,
        "vector": vector,
        "vector_error": vector_error,
        "samples": samples or [],
        "samples_error": samples_error,
    })


# ─── the page ───────────────────────────────────────────────────────────────

# Field of StoreContents → its read, and what the field holds when the read gave nothing.
_PROBES: Dict[str, Tuple[Callable[[], BaseModel], Callable[[ProbeError], BaseModel]]] = {
    "graph": (_graph, lambda reason: GraphContents(error=reason)),
    "search": (_search, lambda reason: SearchContents(index=settings.OPENSEARCH_INDEX, error=reason)),
}

_pool = concurrent.futures.ThreadPoolExecutor(
    max_workers=len(_PROBES), thread_name_prefix="store-contents"
)
_cache_lock = threading.Lock()
_cache: Optional[Tuple[float, StoreContents]] = None


def _collect() -> StoreContents:
    checked_at = _dt.datetime.now(_dt.timezone.utc)
    groups = infra_status.gather(_pool, _PROBES, _DEADLINE_S, "store contents")
    return StoreContents(
        checked_at=checked_at.isoformat(timespec="seconds"),
        cache_ttl_s=CACHE_TTL_S,
        **groups,  # type: ignore[arg-type]
    )


def collect() -> StoreContents:
    """Both stores, read now or at most ``CACHE_TTL_S`` ago. One caller reads; a
    caller that arrives meanwhile waits for that result instead of asking again."""
    global _cache
    with _cache_lock:
        if _cache is not None and time.monotonic() - _cache[0] < CACHE_TTL_S:
            return _cache[1]
        contents = _collect()
        _cache = (time.monotonic(), contents)
        return contents


def reset_cache() -> None:
    """Forget the kept result (tests)."""
    global _cache
    with _cache_lock:
        _cache = None

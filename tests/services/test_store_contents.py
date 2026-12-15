"""api/services/store_contents.py — what GET /api/ops/stores reports.

Neptune and the search index are mocks patched at the import site.
"""
from __future__ import annotations

import re
from unittest.mock import MagicMock, patch

import pytest

from api.config import settings
from api.routers.objects import _TYPE_REGISTRY
from api.services import neptune, store_contents

COUNT = re.compile(r"^MATCH \(n:(\w+)\) RETURN count\(n\) AS c$")
SAMPLE = re.compile(r"^MATCH \(n:(\w+)\) RETURN n\.(\w+) AS id LIMIT 1$")


@pytest.fixture(autouse=True)
def _fresh():
    store_contents.reset_cache()
    yield
    store_contents.reset_cache()


@pytest.fixture
def graph(monkeypatch):
    """Neptune answering from a dict: label → count, relationship type → count."""
    monkeypatch.setattr(neptune, "NEPTUNE_ENDPOINT", "neptune.test")
    state = {"labels": {}, "rels": {}, "fail": {}, "queries": []}

    def open_cypher(query, parameters=None, timeout=120):
        state["queries"].append((query, parameters, timeout))
        counted, sampled = COUNT.match(query), SAMPLE.match(query)
        if counted:
            label = counted.group(1)
            if label in state["fail"]:
                raise state["fail"][label]
            return {"results": [{"c": state["labels"].get(label, 0)}]}
        if sampled:
            return {"results": [{"id": f"{sampled.group(1)}-{sampled.group(2)}-1"}]}
        if query == store_contents._REL_COUNTS:
            if "rels" in state["fail"]:
                raise state["fail"]["rels"]
            return {"results": [{"rel": r, "c": n} for r, n in state["rels"].items()]}
        raise AssertionError(f"unexpected query: {query}")

    monkeypatch.setattr(neptune, "open_cypher", open_cypher)
    return state


def _timeout() -> Exception:
    return type("ReadTimeout", (Exception,), {})("read timed out")


def _forbidden() -> Exception:
    exc = type("HTTPError", (Exception,), {})("403")
    exc.response = MagicMock(status_code=403)
    return exc


# ─── graph ──────────────────────────────────────────────────────────────────


def test_graph_without_an_endpoint_asks_nothing(monkeypatch):
    monkeypatch.setattr(neptune, "NEPTUNE_ENDPOINT", "")
    with patch.object(neptune, "open_cypher") as cypher:
        contents = store_contents._graph()
    cypher.assert_not_called()
    assert contents.error == "not_configured"
    assert contents.classes == [] and contents.nodes is None


def test_graph_counts_every_registry_class_under_its_loaded_label(graph):
    graph["labels"] = {"Customer": 500, "Survey": 40, "CampaignSMS": 7}
    graph["rels"] = {"REFUELED": 150000, "ANSWERED": 40}
    contents = store_contents._graph()

    assert contents.error is None
    assert len(contents.classes) == len(_TYPE_REGISTRY) == 25
    by_slug = {c.slug: c for c in contents.classes}
    assert (by_slug["customer"].label, by_slug["customer"].count) == ("Customer", 500)
    assert by_slug["customer"].sample_id == "Customer-cust_id-1"
    # Loaded under a label that differs from the schema class name.
    assert (by_slug["survey_response"].label, by_slug["survey_response"].count) == ("Survey", 40)
    assert by_slug["campaign_sms"].label == "CampaignSMS"
    # A class the graph was asked about and has none of is a 0, with no sample asked for.
    assert (by_slug["persona"].count, by_slug["persona"].sample_id, by_slug["persona"].error) == (0, None, None)
    assert contents.nodes == 547
    assert contents.edges == 150040
    # Parameters are passed, and every query has the short timeout.
    assert all(params == {} and timeout == store_contents._QUERY_TIMEOUT_S
               for _, params, timeout in graph["queries"])


def test_graph_relationships_are_the_loaders_declarations_plus_what_else_is_there(graph):
    graph["rels"] = {"REFUELED": 9, "AT_TIME": 4, "LEGACY_EDGE": 2}
    contents = store_contents._graph()
    by_rel = {r.rel: r for r in contents.relationships}

    assert (by_rel["REFUELED"].sources, by_rel["REFUELED"].targets) == (["Customer"], ["FuelTransaction"])
    # One type, two declarations: both ends are listed.
    assert by_rel["AT_TIME"].sources == ["FuelTransaction", "WeatherObservation"]
    assert by_rel["AT_TIME"].targets == ["TimeSlot"]
    assert by_rel["ANSWERED"].targets == ["Survey"]  # the graph's label, not SurveyResponse
    assert by_rel["HAS_PERSONA"].count == 0  # declared, nothing loaded
    assert (by_rel["LEGACY_EDGE"].count, by_rel["LEGACY_EDGE"].sources) == (2, [])
    assert contents.edges == 15


def test_a_class_that_did_not_answer_has_no_count_and_there_is_no_total(graph):
    graph["labels"] = {"Customer": 500}
    graph["fail"] = {"FuelTransaction": _timeout()}
    contents = store_contents._graph()
    by_slug = {c.slug: c for c in contents.classes}

    assert by_slug["fuel_transaction"].count is None  # unknown, not zero
    assert by_slug["fuel_transaction"].error == "unreachable"
    assert by_slug["customer"].count == 500
    assert contents.nodes is None
    assert contents.error is None and contents.edges == 0


def test_relationship_counts_fail_on_their_own(graph):
    graph["labels"] = {"Customer": 500}
    graph["fail"] = {"rels": _timeout()}
    contents = store_contents._graph()

    assert contents.relationships_error == "unreachable"
    assert contents.edges is None
    assert contents.nodes == 500
    # The declared types are still listed, with no figures.
    assert {r.rel for r in contents.relationships} >= {"REFUELED", "HAS_PERSONA"}
    assert all(r.count is None for r in contents.relationships)


def test_a_graph_that_refuses_everything_is_one_reason_not_twenty_five_rows(graph):
    graph["fail"] = {spec["label"]: _forbidden() for spec in _TYPE_REGISTRY.values()}
    graph["fail"]["rels"] = _forbidden()
    contents = store_contents._graph()
    assert contents.error == "access_denied"
    assert contents.classes == [] and contents.relationships == []


def test_a_failed_sample_does_not_cost_the_count(graph, monkeypatch):
    graph["labels"] = {"Customer": 500}
    answer = neptune.open_cypher

    def open_cypher(query, parameters=None, timeout=120):
        if SAMPLE.match(query):
            raise _timeout()
        return answer(query, parameters, timeout)

    monkeypatch.setattr(neptune, "open_cypher", open_cypher)
    customer = next(c for c in store_contents._graph().classes if c.slug == "customer")
    assert (customer.count, customer.sample_id, customer.error) == (500, None, None)


# ─── search ─────────────────────────────────────────────────────────────────


def _index() -> MagicMock:
    client = MagicMock()
    client.count.return_value = {"count": 50561}
    client.indices.get_mapping.return_value = {"ontology-gcc-dev-kb-index": {"mappings": {"properties": {
        "doc_id": {"type": "keyword"}, "text": {"type": "text"},
        "embedding": {"type": "knn_vector", "dimension": 1024,
                      "method": {"name": "hnsw", "space_type": "cosinesimil", "engine": "faiss"}},
    }}}}

    def search(index, body, request_timeout):
        if "aggs" in body:
            return {"aggregations": {"by_class": {"buckets": [
                {"key": "GasStation", "doc_count": 11000}, {"key": "Customer", "doc_count": 500}]}}}
        label = body["query"]["bool"]["filter"][0]["term"]["class_name"]
        return {"hits": {"hits": [{"_id": "internal-id", "_source": {
            "doc_id": f"{label}-1", "class_name": label, "text": "가 " * 200,
            "embedding": [0.1, 0.2], "metadata": {"phone": "010-0000-0000"}}}]}}

    client.search.side_effect = search
    return client


@pytest.fixture
def search_configured(monkeypatch):
    monkeypatch.setattr(settings, "opensearch_host", "abc.ap-northeast-2.aoss.amazonaws.com")
    monkeypatch.setattr(settings, "opensearch_index", "ontology-gcc-dev-kb-index")


def test_search_reads_count_classes_vector_and_samples(search_configured):
    client = _index()
    with patch("api.services.opensearch.client", return_value=client):
        contents = store_contents._search()

    assert contents.error is None
    assert (contents.index, contents.documents) == ("ontology-gcc-dev-kb-index", 50561)
    assert [(c.label, c.count) for c in contents.classes] == [("GasStation", 11000), ("Customer", 500)]
    assert contents.vector.model_dump() == {
        "field": "embedding", "dimension": 1024, "method": "hnsw",
        "space_type": "cosinesimil", "engine": "faiss"}
    # One document of each of the largest classes.
    assert [s.id for s in contents.samples] == ["GasStation-1", "Customer-1"]
    assert len(contents.samples[0].text) == store_contents.TEXT_CHARS
    assert contents.samples[0].text.endswith("…")
    # Every request carries the short timeout, and a sample request names its fields.
    assert all(call.kwargs["request_timeout"] == store_contents._SEARCH_TIMEOUT_S
               for call in client.search.call_args_list)
    sample_body = client.search.call_args_list[-1].kwargs["body"]
    assert sample_body["_source"] == {"includes": ["doc_id", "class_name", "text"]}
    dumped = contents.model_dump_json()
    for kept_in_the_index in ("0.1", "010-0000-0000", "internal-id", "aoss.amazonaws.com"):
        assert kept_in_the_index not in dumped


def test_search_secondary_reads_fail_on_their_own(search_configured):
    client = _index()
    client.indices.get_mapping.side_effect = type("AuthorizationException", (Exception,), {})()
    with patch("api.services.opensearch.client", return_value=client):
        contents = store_contents._search()
    assert contents.documents == 50561 and contents.error is None
    assert contents.vector is None and contents.vector_error == "access_denied"
    assert contents.classes_error is None and contents.samples_error is None
    assert len(contents.samples) == 2


def test_search_without_class_counts_samples_the_first_documents(search_configured):
    client = _index()
    answer = client.search.side_effect

    def search(index, body, request_timeout):
        if "aggs" in body:
            raise type("ConnectionTimeout", (Exception,), {})()
        if "match_all" in body["query"]:
            return {"hits": {"hits": [{"_source": {"doc_id": "d1", "class_name": "Term", "text": "약관"}}]}}
        return answer(index, body, request_timeout)

    client.search.side_effect = search
    with patch("api.services.opensearch.client", return_value=client):
        contents = store_contents._search()
    assert contents.classes == [] and contents.classes_error == "unreachable"
    assert [(s.id, s.class_name, s.text) for s in contents.samples] == [("d1", "Term", "약관")]


def test_search_count_failure_is_the_groups_error(search_configured):
    client = MagicMock()
    client.count.side_effect = type("AuthorizationException", (Exception,), {})()
    with patch("api.services.opensearch.client", return_value=client):
        contents = store_contents._search()
    assert contents.error == "access_denied" and contents.documents is None
    client.search.assert_not_called()


def test_search_without_an_endpoint_is_not_configured(monkeypatch):
    monkeypatch.setattr(settings, "opensearch_host", "")
    with patch("api.services.opensearch.client") as client:
        contents = store_contents._search()
    client.assert_not_called()
    assert contents.error == "not_configured"


def test_search_stops_asking_when_the_index_is_too_slow(search_configured, monkeypatch):
    client = _index()
    clock = iter([0.0, 100.0, 100.0, 100.0, 100.0, 100.0, 100.0])
    monkeypatch.setattr(store_contents.time, "monotonic", lambda: next(clock))
    with patch("api.services.opensearch.client", return_value=client):
        contents = store_contents._search()
    # The count was read; nothing more was sent once another request could not end in time.
    assert contents.documents == 50561
    client.search.assert_not_called()
    assert contents.classes_error == contents.vector_error == contents.samples_error == "unreachable"


# ─── the page ───────────────────────────────────────────────────────────────


def test_collect_keeps_the_result_for_the_ttl(monkeypatch):
    monkeypatch.setattr(neptune, "NEPTUNE_ENDPOINT", "")
    monkeypatch.setattr(settings, "opensearch_host", "")
    first = store_contents.collect()
    assert store_contents.collect() is first
    assert first.cache_ttl_s == store_contents.CACHE_TTL_S
    assert first.graph.error == first.search.error == "not_configured"
    store_contents.reset_cache()
    assert store_contents.collect() is not first

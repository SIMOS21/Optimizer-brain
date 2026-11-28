"""UMB-2 preview and persistence exercise the existing composer, RLS and worker."""

from copy import deepcopy
from concurrent.futures import ThreadPoolExecutor
import pytest
from brain.platform.worker import OptimizationWorker, WorkerSettings
from tests.conftest_platform import platform_fixture, postgres_urls_fixture  # noqa: F401


def body(p):
    return {"graph_snapshot_id": p.graph(publish=True), "model": deepcopy(p.source)}


def preview(p, payload, role="builder"):
    return p.request("POST", p.base + "/model-builder/preview", role=role, json=payload)


def test_preview_read_only_matches_persisted_composition(platform, monkeypatch):
    p = platform
    payload = body(p)

    def forbidden(*args, **kwargs):
        raise AssertionError("No provider or solver during compilation")

    for path in ("brain.llm_gateway.provider.NvidiaProvider.complete", "brain.solvers.highs.milp"):
        monkeypatch.setattr(path, forbidden)
    before = p.request("GET", p.base + "/audit-events").json()
    response = preview(p, payload)
    assert response.status_code == 200, response.text
    result = response.json()
    assert result["validation_scope"] == "COMPILED_NOT_SOLVED"
    assert result["organization_id"] == p.organization_id
    assert result["graph_snapshot_id"] == payload["graph_snapshot_id"]
    assert p.request("GET", p.base + "/model-versions").json()["items"] == []
    assert p.request("GET", p.base + "/optimization-runs").json()["items"] == []
    assert p.request("GET", p.base + "/audit-events").json() == before
    canonical = {
        "graph_snapshot_id": result["graph_snapshot_id"],
        "model": result["document"]["organization_model"],
    }
    saved = p.request("POST", p.base + "/model-versions", json=canonical)
    assert saved.status_code == 201, saved.text
    record = saved.json()
    assert record["state"] == "DRAFT"
    assert record["document"] == result["document"]
    assert record["content_hash"] == result["content_hash"]
    assert (
        p.request("POST", p.base + "/model-versions", json=canonical).json()["id"] == record["id"]
    )
    assert p.request("GET", p.base + "/model-versions/" + record["id"]).json() == record


@pytest.mark.parametrize(
    "role,status",
    [("admin", 200), ("builder", 200), ("approver", 403), ("viewer", 403), ("outsider", 404)],
)
def test_preview_roles(platform, role, status):
    assert preview(platform, body(platform), role).status_code == status


@pytest.mark.parametrize(
    "corruption",
    [
        "draft_graph",
        "graph_identity",
        "parameters",
        "duplicate",
        "unknown",
        "ownership",
        "unit",
        "number",
        "bounds",
        "objective",
        "unapproved",
        "imports",
        "foreign_graph",
    ],
)
def test_preview_and_creation_reject_same_invalid_models(platform, corruption):
    p = platform
    payload = body(p)
    model = payload["model"]
    fragment = next(f for f in model["fragments"] if f["variables"])
    if corruption == "draft_graph":
        draft = p.graph_body()
        draft["graph"]["organization"]["version"] = "unpublished"
        payload["graph_snapshot_id"] = p.request("POST", p.base + "/graphs", json=draft).json()[
            "id"
        ]
        model["graph"] = draft["graph"]
        for f in model["fragments"]:
            f["organization_version"] = "unpublished"
    elif corruption == "graph_identity":
        model["graph"]["organization"]["name"] = "Changed silently"
    elif corruption == "parameters":
        model["shared_parameters"]["machine_capacity_hours"]["value"] = "101"
    elif corruption == "duplicate":
        fragment["variables"].append(deepcopy(fragment["variables"][0]))
    elif corruption == "unknown":
        model["objective"]["terms"][0]["variable"] = "missing"
    elif corruption == "ownership":
        fragment["variables"][0]["department"] = "finance"
    elif corruption == "unit":
        model["objective"]["terms"][0]["coefficient_unit"] = "hour"
    elif corruption == "number":
        model["objective"]["terms"][0]["coefficient"] = "NaN"
    elif corruption == "bounds":
        fragment["variables"][0]["lb"] = "1000"
    elif corruption == "objective":
        del model["objective"]
    elif corruption == "unapproved":
        model["objective"]["approved"] = False
    elif corruption == "imports":
        for f in model["fragments"]:
            f["variable_refs"] = []
    else:
        payload["graph_snapshot_id"] = "foreign-graph"
    first = preview(p, payload)
    second = p.request("POST", p.base + "/model-versions", json=payload)
    assert first.status_code == second.status_code and first.status_code in (404, 409, 422), (
        first.text,
        second.text,
    )
    assert p.request("GET", p.base + "/model-versions").json()["items"] == []


def test_preview_immutable_and_explicit_publication_before_worker(platform):
    p = platform
    payload = body(p)
    result = preview(p, payload).json()
    created = p.request("POST", p.base + "/model-versions", role="builder", json=payload).json()
    jobpath = p.base + f"/model-versions/{created['id']}/optimization-jobs"
    args = {
        "json": {"settings": {}},
        "headers": {**p.headers["builder"], "Idempotency-Key": "umb2-explicit-job-001"},
    }
    assert p.client.post(jobpath, **args).status_code == 409
    assert (
        p.request(
            "POST", p.base + f"/model-versions/{created['id']}/publish", role="builder"
        ).status_code
        == 403
    )
    published = p.request(
        "POST", p.base + f"/model-versions/{created['id']}/publish", role="approver"
    )
    assert published.status_code == 200
    assert published.json()["content_hash"] == result["content_hash"]
    queued = p.client.post(jobpath, **args)
    assert queued.status_code == 202, queued.text
    if p.app.state.engine.dialect.name != "postgresql":
        return  # Publication gates also run on SQLite; worker requires real RLS.
    worker = OptimizationWorker(
        p.app.state.engine,
        p.app.state.session_factory,
        WorkerSettings(),
        database_url=p.app.state.settings.database_url,
    )
    assert worker.run_once()
    job = p.request("GET", p.base + "/optimization-jobs/" + queued.json()["id"]).json()
    assert job["state"] == "SUCCEEDED"
    run = p.request("GET", p.base + "/optimization-runs/" + job["run_id"]).json()
    assert str(run["document"]["solve"]["objective_value"]) in ("4100", "4100.0")
    assert (
        p.request("GET", p.base + "/model-versions/" + created["id"]).json()["document"]
        == result["document"]
    )


@pytest.mark.parametrize("platform", ["postgresql"], indirect=True)
def test_concurrent_canonical_model_creations_are_atomic_and_idempotent(platform):
    p = platform
    payload = body(p)
    result = preview(p, payload).json()
    canonical = {
        "graph_snapshot_id": result["graph_snapshot_id"],
        "model": result["document"]["organization_model"],
    }
    with ThreadPoolExecutor(max_workers=2) as pool:
        responses = list(
            pool.map(
                lambda _: p.request(
                    "POST", p.base + "/model-versions", role="builder", json=canonical
                ),
                range(2),
            )
        )
    assert [r.status_code for r in responses] == [201, 201]
    assert responses[0].json()["id"] == responses[1].json()["id"]
    conflict = deepcopy(canonical)
    conflict["model"]["model_name"] = "Different immutable version"
    assert p.request("POST", p.base + "/model-versions", json=conflict).status_code == 409
    events = p.request("GET", p.base + "/audit-events").json()["items"]
    assert sum(e["action"] == "model.created" for e in events) == 1
    assert len(p.request("GET", p.base + "/model-versions").json()["items"]) == 1


def test_exact_scientific_compilation_and_untrusted_expressions(platform):
    p = platform
    payload = body(p)
    payload["model"]["objective"]["terms"][0]["coefficient"] = "1e-18"
    result = preview(p, payload)
    assert result.status_code == 200
    assert result.json()["document"]["dsl"]["objectives"][0]["terms"][0]["coefficient"] == "1E-18"
    assert (
        result.json()["document"]["ir"]["objectives"][0]["terms"][0]["coefficient"]
        == "1/1000000000000000000"
    )
    payload["model"]["objective"]["terms"][0]["coefficient"] = "__import__('os').system('bad')"
    assert preview(p, payload).status_code == 422
    payload["model"]["objective"]["terms"][0]["coefficient"] = "1"
    fragment = next(f for f in payload["model"]["fragments"] if f["variables"])
    fragment["constraints"].append(
        {
            "id": "forbidden_soft",
            "owner_department": fragment["department_id"],
            "kind": "SOFT",
            "terms": [],
            "operator": "<=",
            "rhs": "1",
            "unit": "1",
            "source": "synthetic",
            "approved": True,
            "version": "1",
        }
    )
    assert preview(p, payload).status_code == 422

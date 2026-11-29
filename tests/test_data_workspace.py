"""Data and incomplete form workflows on SQLite and opt-in real PostgreSQL."""

import base64
from concurrent.futures import ThreadPoolExecutor
from copy import deepcopy
import json
from uuid import uuid4

import pytest
from sqlalchemy import select, text, literal
from sqlalchemy.exc import DBAPIError

from brain.platform.models import DataSnapshot, GraphDataSnapshot, WorkspaceRevision
from brain.platform.database import set_tenant, text_byte_length
from brain.platform import service
from tests.test_optimization_jobs import _submit_job
from brain.platform.worker import OptimizationWorker, WorkerSettings
from tests.conftest_platform import platform_fixture, postgres_urls_fixture  # noqa: F401


def import_request(p, text="id,value\ncustom,3\n", **updates):
    graph_id = p.graph(publish=True)
    graph = p.request("GET", p.base + f"/graphs/{graph_id}").json()
    body = dict(
        key="synthetic_data",
        version="1",
        source="synthetic:csv",
        source_graph_id=graph_id,
        expected_graph_hash=graph["content_hash"],
        content_base64=base64.b64encode(text.encode()).decode(),
        mapping=dict(kind="PARAMETER", columns={"id": "id", "value": "value"}, unit="1"),
    )
    body.update(updates)
    return body


def snapshot(p, body=None):
    body = body or import_request(p)
    preview = p.request("POST", p.base + "/data/import-preview", role="builder", json=body)
    assert preview.status_code == 200, preview.text
    committed = p.request(
        "POST",
        p.base + "/data/snapshots",
        role="builder",
        json=dict(
            request=body,
            expected_preview_hash=preview.json()["preview_hash"],
            confirm_provenance=True,
        ),
    )
    assert committed.status_code == 201, committed.text
    return committed.json(), preview.json()


def fork(p, record):
    document = record["document"]
    body = dict(
        source_graph_id=document["source_graph_id"],
        expected_graph_hash=document["source_graph_hash"],
        data_snapshot_ids=[record["id"]],
        graph_version="imported_1",
        data_snapshot_label="synthetic_import_1",
        source="synthetic:data_workspace",
    )
    preview = p.request("POST", p.base + "/data/graph-preview", role="builder", json=body)
    assert preview.status_code == 200, preview.text
    committed = p.request(
        "POST",
        p.base + "/data/graphs",
        role="builder",
        json=dict(
            request=body,
            expected_preview_hash=preview.json()["preview_hash"],
            confirm_provenance=True,
        ),
    )
    assert committed.status_code == 201, committed.text
    return committed.json(), body, preview.json()


def workspace_body(**updates):
    body = dict(
        key="project_one",
        title="Mon brouillon privé",
        mutation_id=str(uuid4()),
        expected_revision=0,
        expected_content_hash=None,
        document=dict(
            kind="STRUCTURE_FORM",
            step=3,
            resources=[],
            buffers=dict(resource=dict(name="Libellé non terminé", capacity="-")),
        ),
    )
    body.update(updates)
    return body


def test_preview_confirmation_and_immutable_snapshot(platform):
    p = platform
    body = import_request(p, "id,value,unused\ncustom,3,synthetic-unused-cell-not-retained\n")
    preview = p.request("POST", p.base + "/data/import-preview", role="builder", json=body).json()
    assert not p.request("GET", p.base + "/data/snapshots").json()["items"]
    for confirm in (False, None, 0, 1, "true"):
        response = p.request(
            "POST",
            p.base + "/data/snapshots",
            json=dict(
                request=body,
                expected_preview_hash=preview["preview_hash"],
                confirm_provenance=confirm,
            ),
        )
        assert response.status_code == 422
    record, preview = snapshot(p, body)
    assert record["document"]["classification"] == "PRIVATE"
    assert record["created_by"] == p.users["builder"]
    assert "content_base64" not in json.dumps(record)
    assert "sample" not in record["document"]
    assert "synthetic-unused-cell-not-retained" not in json.dumps(record)
    assert record["document"]["entries"][0]["parameter"]["approved"] is True
    assert snapshot(p, body)[0] == record
    changed = deepcopy(body)
    changed["source"] = "another:source"
    assert (
        p.request(
            "POST",
            p.base + "/data/snapshots",
            role="builder",
            json=dict(
                request=changed,
                expected_preview_hash=preview["preview_hash"],
                confirm_provenance=True,
            ),
        ).status_code
        == 409
    )
    for operation in ("UPDATE data_snapshots SET created_at=0", "DELETE FROM data_snapshots"):
        with pytest.raises(DBAPIError), p.admin_engine.begin() as conn:
            conn.execute(text(operation))
    assert p.request("GET", p.base + f"/data/snapshots/{record['id']}").json() == record


def test_import_invalid_rows_and_permissions(platform):
    p = platform
    body = import_request(p, "id,value\ncustom,=1+2\n")
    preview = p.request("POST", p.base + "/data/import-preview", role="builder", json=body).json()
    assert not preview["report"]["valid"]
    assert (
        p.request(
            "POST",
            p.base + "/data/snapshots",
            role="builder",
            json=dict(
                request=body, expected_preview_hash=preview["preview_hash"], confirm_provenance=True
            ),
        ).status_code
        == 422
    )
    for role, status in (("viewer", 403), ("approver", 403), ("outsider", 404)):
        assert (
            p.request("POST", p.base + "/data/import-preview", role=role, json=body).status_code
            == status
        )
    record, _ = snapshot(p)
    other = p.request(
        "POST", "/api/v1/organizations", role="outsider", json=dict(key="other_data", name="Other")
    ).json()["id"]
    assert (
        p.request(
            "GET", f"/api/v1/organizations/{other}/data/snapshots/{record['id']}", role="outsider"
        ).status_code
        == 404
    )
    assert (
        p.request("GET", p.base + f"/data/snapshots/{record['id']}", role="outsider").status_code
        == 404
    )
    assert p.request("GET", p.base + "/data/snapshots", role="viewer").status_code == 200


def test_data_to_graph_model_consumers_and_separate_publications(platform):
    p = platform
    record, _ = snapshot(p)
    source_before = p.request(
        "GET", p.base + f"/graphs/{record['document']['source_graph_id']}"
    ).json()
    graph, body, preview = fork(p, record)
    assert graph["state"] == "DRAFT"
    assert graph["document"]["shared_parameters"]["custom"]["value"] == "3"
    repeated = p.request(
        "POST",
        p.base + "/data/graphs",
        role="builder",
        json=dict(
            request=body, expected_preview_hash=preview["preview_hash"], confirm_provenance=True
        ),
    )
    assert repeated.status_code == 201 and repeated.json()["id"] == graph["id"]
    model = deepcopy(p.source)
    model["graph"] = graph["document"]["graph"]
    model["shared_parameters"] = graph["document"]["shared_parameters"]
    model["model_version"] = "imported_1"
    for fragment in model["fragments"]:
        fragment["organization_version"] = "imported_1"
    request = dict(graph_snapshot_id=graph["id"], model=model)
    assert (
        p.request("POST", p.base + "/model-versions", role="builder", json=request).status_code
        == 409
    )
    assert (
        p.request("POST", p.base + f"/graphs/{graph['id']}/publish", role="approver").status_code
        == 200
    )
    created = p.request("POST", p.base + "/model-versions", role="builder", json=request)
    assert created.status_code == 201, created.text
    assert created.json()["state"] == "DRAFT"
    consumers = p.request("GET", p.base + f"/data/snapshots/{record['id']}").json()
    assert consumers["graph_consumers"] == [graph["id"]]
    assert consumers["model_consumers"] == [created.json()["id"]]
    assert p.request("GET", p.base + f"/graphs/{source_before['id']}").json() == source_before
    linked = p.request("GET", p.base + f"/graphs/{graph['id']}/data-snapshots").json()["items"]
    assert [r["id"] for r in linked] == [record["id"]]
    assert (
        p.request("GET", p.base + "/data/snapshots").json()["items"][0]["document"].get("entries")
        is None
    )
    # Bindings cannot be attached after publication, even by a privileged SQL client.
    with pytest.raises(DBAPIError), p.admin_engine.begin() as conn:
        conn.execute(
            text(
                "INSERT INTO graph_data_snapshots (organization_id,graph_snapshot_id,data_snapshot_id) VALUES (:org,:graph,:data)"
            ),
            dict(org=p.organization_id, graph=source_before["id"], data=record["id"]),
        )


def test_import_cannot_change_published_model_capacity(platform):
    p = platform
    p.model()
    resource = p.source["graph"]["resources"][0]
    body = import_request(
        p,
        f"id,value\n{resource['id']},999\n",
        mapping=dict(
            kind="RESOURCE_CAPACITY", columns={"id": "id", "value": "value"}, unit=resource["unit"]
        ),
    )
    record, _ = snapshot(p, body)
    request = dict(
        source_graph_id=record["document"]["source_graph_id"],
        expected_graph_hash=record["document"]["source_graph_hash"],
        data_snapshot_ids=[record["id"]],
        graph_version="changed",
        data_snapshot_label="changed",
        source="synthetic:import",
    )
    response = p.request("POST", p.base + "/data/graph-preview", role="builder", json=request)
    assert (
        response.status_code == 403
        and response.json()["detail"] == "DATA_PUBLISHED_MODEL_CHANGE_USE_POLICY"
    )


def test_imported_variables_must_match_the_compiled_declarations(platform):
    p = platform
    variable = p.source["fragments"][0]["variables"][0]
    unit = variable["unit"]
    body = import_request(
        p,
        f"id,name,department,type,lb,ub\n{variable['id']},Imported,{variable['department']},{variable['type']},0,1\n",
        mapping=dict(
            kind="VARIABLE",
            columns={f: f for f in ("id", "name", "department", "type", "lb", "ub")},
            unit=unit,
        ),
    )
    record, _ = snapshot(p, body)
    graph, _, _ = fork(p, record)
    assert (
        p.request("POST", p.base + f"/graphs/{graph['id']}/publish", role="approver").status_code
        == 200
    )
    source = deepcopy(p.source)
    source["graph"] = graph["document"]["graph"]
    source["shared_parameters"] = graph["document"]["shared_parameters"]
    for fragment in source["fragments"]:
        fragment["organization_version"] = "imported_1"
    request = dict(graph_snapshot_id=graph["id"], model=source)
    response = p.request("POST", p.base + "/model-builder/preview", role="builder", json=request)
    assert (
        response.status_code == 409
        and response.json()["detail"] == "DATA_VARIABLE_DECLARATION_MISMATCH"
    )
    for fragment in source["fragments"]:
        for i, v in enumerate(fragment["variables"]):
            if v["id"] == variable["id"]:
                fragment["variables"][i] = record["document"]["entries"][0]["variable"]
    assert (
        p.request(
            "POST", p.base + "/model-builder/preview", role="builder", json=request
        ).status_code
        == 200
    )


@pytest.mark.parametrize("platform", ["postgresql"], indirect=True)
def test_data_model_runs_through_real_worker_and_preserves_reference(platform):
    p = platform
    record, _ = snapshot(p)
    graph, _, _ = fork(p, record)
    assert (
        p.request("POST", p.base + f"/graphs/{graph['id']}/publish", role="approver").status_code
        == 200
    )
    source = deepcopy(p.source)
    source["graph"] = graph["document"]["graph"]
    source["shared_parameters"] = graph["document"]["shared_parameters"]
    for fragment in source["fragments"]:
        fragment["organization_version"] = "imported_1"
    created = p.request(
        "POST",
        p.base + "/model-versions",
        role="builder",
        json=dict(graph_snapshot_id=graph["id"], model=source),
    )
    assert created.status_code == 201, created.text
    model = created.json()["id"]
    assert _submit_job(p, model, "data-workspace-unpublished").status_code == 409
    assert (
        p.request("POST", p.base + f"/model-versions/{model}/publish", role="approver").status_code
        == 200
    )
    submitted = _submit_job(p, model, "data-workspace-published")
    assert submitted.status_code == 202, submitted.text
    worker = OptimizationWorker(
        p.app.state.engine,
        p.app.state.session_factory,
        WorkerSettings(),
        database_url=p.app.state.settings.database_url,
    )
    assert worker.run_once()
    job = p.request("GET", p.base + f"/optimization-jobs/{submitted.json()['id']}").json()
    assert job["state"] == "SUCCEEDED", job
    run = p.request("GET", p.base + f"/optimization-runs/{job['run_id']}").json()
    assert str(run["document"]["solve"]["objective_value"]) == "4100"
    assert run["document"]["solve"]["validation_report"]["valid"] is True
    assert run["document"]["report"]["has_verified_plan"] is True


def test_private_workspace_resume_idempotency_cas_and_history(platform):
    p = platform
    body = workspace_body(title="Mon brouillon\nprivé avec retour à la ligne")
    response = p.request("POST", p.base + "/workspaces", role="builder", json=body)
    assert response.status_code == 201, response.text
    first = response.json()
    assert first["document"]["buffers"]["resource"]["capacity"] == "-"
    assert first["revision"] == 1 and first["parent_content_hash"] is None
    assert p.request("POST", p.base + "/workspaces", role="builder", json=body).json() == first
    assert p.request("GET", p.base + f"/workspaces/{first['id']}", role="admin").status_code == 404
    assert p.request("GET", p.base + "/workspaces", role="admin").json()["items"] == []
    next_body = deepcopy(body)
    next_body.update(
        mutation_id=str(uuid4()), expected_revision=1, expected_content_hash=first["content_hash"]
    )
    next_body["document"]["buffers"]["resource"]["capacity"] = "3"
    second = p.request("POST", p.base + "/workspaces", role="builder", json=next_body).json()
    assert second["revision"] == 2 and second["parent_content_hash"] == first["content_hash"]
    assert p.request("POST", p.base + "/workspaces", role="builder", json=body).json() == first
    assert p.request("GET", p.base + f"/workspaces/{first['id']}", role="builder").json() == first
    assert p.request("GET", p.base + "/workspaces", role="builder").json()["items"] == [second]
    next_body["mutation_id"] = str(uuid4())
    assert (
        p.request("POST", p.base + "/workspaces", role="builder", json=next_body).status_code == 409
    )
    changed = deepcopy(body)
    changed["title"] = "Different request"
    assert (
        p.request("POST", p.base + "/workspaces", role="builder", json=changed).status_code == 409
    )
    for operation in (
        "UPDATE workspace_revisions SET created_at=0",
        "DELETE FROM workspace_revisions",
    ):
        with pytest.raises(DBAPIError), p.admin_engine.begin() as conn:
            conn.execute(text(operation))


def test_workspace_rejects_approval_identity_and_foreign_graph(platform):
    p = platform
    for field in ("approved", "confirmed", "access_token", "published", "preview"):
        body = workspace_body()
        body["document"][field] = True
        assert (
            p.request("POST", p.base + "/workspaces", role="builder", json=body).status_code == 422
        )
    body = workspace_body()
    for role, status in (("viewer", 403), ("approver", 403), ("outsider", 404)):
        assert p.request("POST", p.base + "/workspaces", role=role, json=body).status_code == status
    body["document"] = dict(
        kind="MATH_FORM", graph_snapshot_id=str(uuid4()), graph_content_hash="a" * 64
    )
    assert p.request("POST", p.base + "/workspaces", role="builder", json=body).status_code == 404


@pytest.mark.parametrize("platform", ["postgresql"], indirect=True)
def test_postgres_private_rls_and_concurrent_cas(platform):
    p = platform
    body = workspace_body()
    with ThreadPoolExecutor(max_workers=2) as pool:
        responses = list(
            pool.map(
                lambda _: p.request("POST", p.base + "/workspaces", role="builder", json=body),
                range(2),
            )
        )
    assert [r.status_code for r in responses] == [201, 201]
    first = responses[0].json()
    assert first == responses[1].json()
    concurrent = []
    for capacity in ("3", "4"):
        b = deepcopy(body)
        b.update(
            mutation_id=str(uuid4()),
            expected_revision=1,
            expected_content_hash=first["content_hash"],
        )
        b["document"]["buffers"]["resource"]["capacity"] = capacity
        concurrent.append(b)
    with ThreadPoolExecutor(max_workers=2) as pool:
        responses = list(
            pool.map(
                lambda b: p.request("POST", p.base + "/workspaces", role="builder", json=b),
                concurrent,
            )
        )
    assert sorted(r.status_code for r in responses) == [201, 409]
    with p.app.state.session_factory.begin() as session:
        set_tenant(session, p.organization_id)
        assert not session.scalars(
            select(WorkspaceRevision)
        ).all()  # No authenticated actor context.
        session.execute(
            text("SELECT set_config('brain.user_id', :actor, true)"), {"actor": p.users["admin"]}
        )
        assert not session.scalars(select(WorkspaceRevision)).all()
        session.execute(
            text("SELECT set_config('brain.user_id', :actor, true)"), {"actor": p.users["builder"]}
        )
        assert len(session.scalars(select(WorkspaceRevision)).all()) == 2
        set_tenant(session, str(uuid4()))
        assert not session.scalars(select(WorkspaceRevision)).all()
    record, _ = snapshot(p)
    with p.app.state.session_factory.begin() as session:
        set_tenant(session, str(uuid4()))
        assert not session.scalars(select(DataSnapshot)).all()
        assert not session.scalars(select(GraphDataSnapshot)).all()
    assert (
        p.request(
            "PUT",
            p.base + "/memberships",
            json=dict(user_id=p.users["builder"], role="BUILDER", active=False),
        ).status_code
        == 200
    )
    assert (
        p.request("GET", p.base + f"/workspaces/{first['id']}", role="builder").status_code == 404
    )


def test_data_and_workspace_writes_roll_back_when_audit_fails(platform, monkeypatch):
    p = platform
    body = import_request(p)
    preview = p.request("POST", p.base + "/data/import-preview", role="builder", json=body).json()

    def fail(*args, **kwargs):
        raise RuntimeError("synthetic audit storage failure")

    with monkeypatch.context() as scoped:
        scoped.setattr(service, "audit", fail)
        with pytest.raises(RuntimeError, match="synthetic audit storage failure"):
            p.request(
                "POST",
                p.base + "/data/snapshots",
                role="builder",
                json=dict(
                    request=body,
                    expected_preview_hash=preview["preview_hash"],
                    confirm_provenance=True,
                ),
            )
        with pytest.raises(RuntimeError, match="synthetic audit storage failure"):
            p.request("POST", p.base + "/workspaces", role="builder", json=workspace_body())
    assert p.request("GET", p.base + "/data/snapshots").json()["items"] == []
    assert p.request("GET", p.base + "/workspaces", role="builder").json()["items"] == []


def test_data_graph_and_bindings_roll_back_together(platform, monkeypatch):
    p = platform
    record, _ = snapshot(p)
    body = dict(
        source_graph_id=record["document"]["source_graph_id"],
        expected_graph_hash=record["document"]["source_graph_hash"],
        data_snapshot_ids=[record["id"]],
        graph_version="rollback",
        data_snapshot_label="rollback",
        source="synthetic:rollback",
    )
    preview = p.request("POST", p.base + "/data/graph-preview", role="builder", json=body).json()

    def fail(*args, **kwargs):
        raise RuntimeError("synthetic graph audit failure")

    with monkeypatch.context() as scoped:
        scoped.setattr(service, "audit", fail)
        with pytest.raises(RuntimeError, match="synthetic graph audit failure"):
            p.request(
                "POST",
                p.base + "/data/graphs",
                role="builder",
                json=dict(
                    request=body,
                    expected_preview_hash=preview["preview_hash"],
                    confirm_provenance=True,
                ),
            )
    assert len(p.request("GET", p.base + "/graphs").json()["items"]) == 1
    assert (
        p.request("GET", p.base + f"/data/snapshots/{record['id']}").json()["graph_consumers"] == []
    )


@pytest.mark.parametrize("platform", ["postgresql"], indirect=True)
def test_postgres_data_creation_concurrent_idempotency_and_rls_insert(platform):
    p = platform
    body = import_request(p)
    preview = p.request("POST", p.base + "/data/import-preview", role="builder", json=body).json()
    commit = dict(
        request=body, expected_preview_hash=preview["preview_hash"], confirm_provenance=True
    )
    with ThreadPoolExecutor(max_workers=2) as pool:
        responses = list(
            pool.map(
                lambda _: p.request(
                    "POST", p.base + "/data/snapshots", role="builder", json=commit
                ),
                range(2),
            )
        )
    assert [r.status_code for r in responses] == [201, 201]
    assert responses[0].json() == responses[1].json()
    events = p.request("GET", p.base + "/audit-events").json()["items"]
    assert sum(e["action"] == "data.imported" for e in events) == 1
    with pytest.raises(DBAPIError), p.app.state.session_factory.begin() as session:
        set_tenant(session, p.organization_id)
        session.execute(
            text("SELECT set_config('brain.user_id', :actor, true)"), {"actor": p.users["builder"]}
        )
        session.add(
            WorkspaceRevision(
                organization_id=p.organization_id,
                created_by=p.users["admin"],
                key="foreign_actor",
                kind="STRUCTURE_FORM",
                revision=1,
                mutation_id="synthetic_foreign_mutation",
                request_hash="a" * 64,
                payload="{}",
                content_hash="a" * 64,
                parent_content_hash=None,
            )
        )
        session.flush()


def test_storage_quota_counts_utf8_without_interpreting_json_escapes(platform):
    payload = json.dumps({"label": "é\nretour\\chemin"}, ensure_ascii=False)
    with platform.app.state.session_factory.begin() as session:
        measured = session.scalar(select(text_byte_length(session, literal(payload))))
        assert measured == len(payload.encode("utf-8"))

"""Sensitivity studies create approved scenario versions and use the real worker."""

from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pytest

from tests.conftest_platform import platform_fixture, postgres_urls_fixture  # noqa: F401
from brain.organization.runtime import solve_organization
from brain.organization.project import load_organization_file
from brain.platform import service
from brain.platform.database import set_tenant
from brain.platform.models import User
from brain.solvers.contracts import SolveSettings


def _baseline_run(platform, model_id: str, organization_id: str | None = None) -> str:
    base = platform.base if organization_id is None else f"/api/v1/organizations/{organization_id}"
    model = platform.request("GET", base + f"/model-versions/{model_id}").json()
    result = solve_organization(
        model["document"]["organization_model"], SolveSettings()
    ).solve
    with platform.app.state.session_factory.begin() as session:
        tenant_id = organization_id or platform.organization_id
        set_tenant(session, tenant_id)
        actor = session.get(User, platform.users["builder"])
        assert actor is not None
        recorded = service.record_run(
            session, actor, tenant_id, model_id, result
        )
        return recorded.id


def _published_policy(platform, model_id: str) -> dict:
    model = platform.request("GET", platform.base + f"/model-versions/{model_id}").json()
    body = {
        "key": "sensitivity_capacity",
        "version": "1",
        "name": "Approved capacity range",
        "reason": "Synthetic sensitivity acceptance range",
        "source_model_version_id": model_id,
        "expected_source_content_hash": model["content_hash"],
        "rules": [
            {
                "id": "delivery",
                "target": {
                    "kind": "RESOURCE_CAPACITY",
                    "resource_id": "logistics_resource",
                    "parameter_id": "delivery_capacity_units",
                    "path": "shared_parameters.delivery_capacity_units.value",
                },
                "operation": "SET",
                "domain": "INTEGER",
                "unit": "unit",
                "minimum": "40",
                "maximum": "70",
                "owner_department": "logistics",
                "owner_user_id": platform.users["builder"],
                "allowed_user_ids": [platform.users["builder"]],
                "approval": "OWNER_ACK_AND_PUBLICATION",
            }
        ],
    }
    response = platform.request(
        "POST", platform.base + "/scenario-change-policies", role="builder", json=body
    )
    assert response.status_code == 201, response.text
    policy = response.json()
    policy_path = platform.base + f"/scenario-change-policies/{policy['id']}"
    approval = {"expected_policy_content_hash": policy["content_hash"]}
    response = platform.request(
        "POST", policy_path + "/owner-approval", role="builder", json=approval
    )
    assert response.status_code == 200, response.text
    response = platform.request(
        "POST", policy_path + "/publish", role="approver", json=approval
    )
    assert response.status_code == 200, response.text
    return response.json()


def _publish_study_points(
    platform, study: dict, organization_id: str | None = None
) -> None:
    base = platform.base if organization_id is None else f"/api/v1/organizations/{organization_id}"
    for point in study["points"]:
        scenario = platform.request(
            "GET", base + f"/scenarios/{point['scenario_id']}"
        ).json()
        response = platform.request(
            "POST",
            base + f"/graphs/{scenario['document']['graph_snapshot_id']}/publish",
            role="approver",
        )
        assert response.status_code == 200, response.text
        response = platform.request(
            "POST",
            base + f"/model-versions/{point['model_version_id']}/publish",
            role="approver",
        )
        assert response.status_code == 200, response.text


def test_sensitivity_study_uses_governed_variations_and_verified_worker_runs(platform):
    source_id = platform.model()
    baseline_run = _baseline_run(platform, source_id)
    policy = _published_policy(platform, source_id)
    source = platform.request("GET", platform.base + f"/model-versions/{source_id}").json()
    request = {
        "key": "delivery_capacity_sweep",
        "name": "Delivery capacity sensitivity",
        "reason": "Evaluate explicitly approved capacity values",
        "source_model_version_id": source_id,
        "expected_source_content_hash": source["content_hash"],
        "baseline_run_id": baseline_run,
        "policy_version_id": policy["id"],
        "expected_policy_content_hash": policy["content_hash"],
        "rule_id": "delivery",
        "values": ["45", "60"],
    }

    before = platform.request("GET", platform.base + "/scenarios").json()["items"]
    denied = platform.request(
        "POST", platform.base + "/sensitivity-studies", role="viewer", json=request
    )
    assert denied.status_code == 403
    out_of_policy = platform.request(
        "POST",
        platform.base + "/sensitivity-studies",
        role="builder",
        json={**request, "key": "delivery_capacity_rejected", "values": ["45", "71"]},
    )
    assert out_of_policy.status_code == 422
    assert platform.request("GET", platform.base + "/scenarios").json()["items"] == before

    if platform.app.state.engine.dialect.name == "postgresql":
        concurrent_request = {**request, "key": "delivery_capacity_concurrent"}
        with ThreadPoolExecutor(max_workers=2) as executor:
            responses = list(
                executor.map(
                    lambda _: platform.request(
                        "POST",
                        platform.base + "/sensitivity-studies",
                        role="builder",
                        json=concurrent_request,
                    ),
                    range(2),
                )
            )
        assert [response.status_code for response in responses] == [201, 201]
        assert responses[0].json()["id"] == responses[1].json()["id"]
        assert [
            point["scenario_id"] for point in responses[0].json()["points"]
        ] == [point["scenario_id"] for point in responses[1].json()["points"]]

    created = platform.request(
        "POST", platform.base + "/sensitivity-studies", role="builder", json=request
    )
    assert created.status_code == 201, created.text
    study = created.json()
    assert [point["value"] for point in study["points"]] == ["45", "60"]
    assert {point["model_state"] for point in study["points"]} == {"DRAFT"}
    repeated = platform.request(
        "POST", platform.base + "/sensitivity-studies", role="builder", json=request
    )
    assert repeated.status_code == 201
    assert repeated.json()["id"] == study["id"]
    assert [point["scenario_id"] for point in repeated.json()["points"]] == [
        point["scenario_id"] for point in study["points"]
    ]

    not_published = platform.request(
        "POST",
        platform.base + f"/sensitivity-studies/{study['id']}/execute",
        role="builder",
        json={},
    )
    assert not_published.status_code == 409
    _publish_study_points(platform, study)

    queued = platform.request(
        "POST",
        platform.base + f"/sensitivity-studies/{study['id']}/execute",
        role="builder",
        json={},
    )
    assert queued.status_code == 202, queued.text
    assert {point["job_state"] for point in queued.json()["points"]} == {"QUEUED"}

    if platform.app.state.engine.dialect.name == "postgresql":
        from brain.platform.worker import OptimizationWorker, WorkerSettings

        worker = OptimizationWorker(
            platform.app.state.engine,
            platform.app.state.session_factory,
            WorkerSettings(),
            database_url=platform.app.state.settings.database_url,
        )
        assert worker.run_once()
        assert worker.run_once()
    else:
        return
    completed = platform.request(
        "GET",
        platform.base + f"/sensitivity-studies/{study['id']}",
        role="viewer",
    )
    assert completed.status_code == 200, completed.text
    points = completed.json()["points"]
    assert {point["job_state"] for point in points} == {"SUCCEEDED"}
    assert {point["solver_status"] for point in points} == {"OPTIMAL"}
    expected = {
        "45": ("3500", {"qty_A": "40", "qty_B": "5"}),
        "60": ("4400", {"qty_A": "40", "qty_B": "20"}),
    }
    for point in points:
        assert point["run_id"]
        comparison = point["comparison"]
        objective, decisions = expected[point["value"]]
        assert comparison["baseline"]["objective_value"] == "4100"
        assert comparison["candidate"]["verified_plan"] is True
        assert comparison["candidate"]["objective_value"] == objective
        assert {
            decision["id"]: decision["candidate_value"]
            for decision in comparison["decisions"]
        } == decisions
        logistics = next(
            resource
            for resource in comparison["resources"]
            if resource["id"] == "logistics_resource"
        )["candidate"]
        assert logistics["capacity"] == point["value"]
        assert logistics["consumption"] == point["value"]
        assert logistics["remaining"] == "0"
        assert logistics["state"] == "SATURATED"
        assert point["diagnostics"]["plan_checked"] is True
        assert point["diagnostics"]["plan_valid"] is True
        logistics_activity = next(
            activity
            for activity in point["diagnostics"]["activities"]
            if activity["constraint"]["resource_id"] == "logistics_resource"
        )
        assert logistics_activity["state"] == "SATURATED"
        assert logistics_activity["slack"] == "0"

    outsider = platform.request(
        "GET",
        platform.base + f"/sensitivity-studies/{study['id']}",
        role="outsider",
    )
    assert outsider.status_code == 404
    other_organization = platform.request(
        "POST",
        "/api/v1/organizations",
        role="admin",
        json={
            "key": "sensitivity_isolation_test",
            "name": "Synthetic isolation test",
        },
    )
    assert other_organization.status_code == 201, other_organization.text
    cross_tenant = platform.request(
        "GET",
        f"/api/v1/organizations/{other_organization.json()['id']}"
        f"/sensitivity-studies/{study['id']}",
        role="admin",
    )
    assert cross_tenant.status_code == 404
    unchanged_source = platform.request(
        "GET", platform.base + f"/model-versions/{source_id}"
    ).json()
    assert unchanged_source["state"] == "PUBLISHED"
    assert unchanged_source["content_hash"] == source["content_hash"]


def test_sensitivity_study_preserves_worker_time_limit_status(platform):
    if platform.app.state.engine.dialect.name != "postgresql":
        pytest.skip("Le statut du solveur requiert PostgreSQL et le worker réel")
    source_id = platform.model()
    baseline_run = _baseline_run(platform, source_id)
    policy = _published_policy(platform, source_id)
    source = platform.request("GET", platform.base + f"/model-versions/{source_id}").json()
    request = {
        "key": "delivery_capacity_time_limit",
        "name": "Time-limited sensitivity",
        "reason": "Verify that solver limits remain explicit",
        "source_model_version_id": source_id,
        "expected_source_content_hash": source["content_hash"],
        "baseline_run_id": baseline_run,
        "policy_version_id": policy["id"],
        "expected_policy_content_hash": policy["content_hash"],
        "rule_id": "delivery",
        "values": ["45", "60"],
    }
    created = platform.request(
        "POST", platform.base + "/sensitivity-studies", role="builder", json=request
    )
    assert created.status_code == 201, created.text
    study = created.json()
    _publish_study_points(platform, study)
    queued = platform.request(
        "POST",
        platform.base + f"/sensitivity-studies/{study['id']}/execute",
        role="builder",
        json={"settings": {"time_limit_seconds": 0.0001}},
    )
    assert queued.status_code == 202, queued.text

    from brain.platform.worker import OptimizationWorker, WorkerSettings

    worker = OptimizationWorker(
        platform.app.state.engine,
        platform.app.state.session_factory,
        WorkerSettings(),
        database_url=platform.app.state.settings.database_url,
    )
    assert worker.run_once()
    assert worker.run_once()
    completed = platform.request(
        "GET",
        platform.base + f"/sensitivity-studies/{study['id']}",
        role="viewer",
    )
    assert completed.status_code == 200, completed.text
    points = completed.json()["points"]
    assert {point["job_state"] for point in points} == {"SUCCEEDED"}
    assert {point["solver_status"] for point in points} == {"TIME_LIMIT_NO_SOLUTION"}
    for point in points:
        assert point["comparison"]["candidate"]["native_status"] == "TIME_LIMIT"
        assert point["comparison"]["candidate"]["verified_plan"] is False
        assert point["comparison"]["candidate"]["objective_value"] is None


def test_university_sensitivity_reports_solver_infeasibility(platform):
    if platform.app.state.engine.dialect.name != "postgresql":
        pytest.skip("Le statut du solveur requiert PostgreSQL et le worker réel")
    source = load_organization_file(
        Path(__file__).resolve().parents[1]
        / "examples"
        / "organizations"
        / "university"
        / "project.json"
    ).model_dump(mode="json")
    created_organization = platform.request(
        "POST",
        "/api/v1/organizations",
        role="admin",
        json={"key": "synthetic_university", "name": "Synthetic university"},
    )
    assert created_organization.status_code == 201, created_organization.text
    organization_id = created_organization.json()["id"]
    base = f"/api/v1/organizations/{organization_id}"
    for role in ("builder", "approver", "viewer"):
        response = platform.request(
            "PUT",
            base + "/memberships",
            json={
                "user_id": platform.users[role],
                "role": role.upper(),
            },
        )
        assert response.status_code == 200, response.text
    for department in source["graph"]["departments"]:
        response = platform.request(
            "POST",
            base + "/departments",
            json={
                "key": department["id"],
                "name": department["name"],
                "owner_user_id": platform.users["builder"],
            },
        )
        assert response.status_code == 201, response.text

    graph_response = platform.request(
        "POST",
        base + "/graphs",
        role="builder",
        json={
            "graph": source["graph"],
            "shared_parameters": source["shared_parameters"],
        },
    )
    assert graph_response.status_code == 201, graph_response.text
    graph_id = graph_response.json()["id"]
    response = platform.request(
        "POST", base + f"/graphs/{graph_id}/publish", role="approver"
    )
    assert response.status_code == 200, response.text
    model_response = platform.request(
        "POST",
        base + "/model-versions",
        role="builder",
        json={"graph_snapshot_id": graph_id, "model": source},
    )
    assert model_response.status_code == 201, model_response.text
    model_id = model_response.json()["id"]
    response = platform.request(
        "POST", base + f"/model-versions/{model_id}/publish", role="approver"
    )
    assert response.status_code == 200, response.text

    result = solve_organization(source, SolveSettings()).solve
    assert str(result.objective_value) == "17"
    assert dict(result.decision_values or ()) == {
        "course_mathematics": 1.0,
        "course_languages": 0.0,
        "course_science": 1.0,
    }
    with platform.app.state.session_factory.begin() as session:
        set_tenant(session, organization_id)
        actor = session.get(User, platform.users["builder"])
        assert actor is not None
        baseline = service.record_run(session, actor, organization_id, model_id, result)

    model_document = platform.request(
        "GET", base + f"/model-versions/{model_id}"
    ).json()
    policy_body = {
        "key": "university_room_capacity",
        "version": "1",
        "name": "Approved room capacity",
        "reason": "Synthetic infeasibility status test",
        "source_model_version_id": model_id,
        "expected_source_content_hash": model_document["content_hash"],
        "rules": [
            {
                "id": "rooms",
                "target": {
                    "kind": "RESOURCE_CAPACITY",
                    "resource_id": "rooms",
                    "parameter_id": "room_slots",
                    "path": "shared_parameters.room_slots.value",
                },
                "operation": "SET",
                "domain": "INTEGER",
                "unit": "unit",
                "minimum": "0",
                "maximum": "2",
                "owner_department": "facilities",
                "owner_user_id": platform.users["builder"],
                "allowed_user_ids": [platform.users["builder"]],
                "approval": "OWNER_ACK_AND_PUBLICATION",
            }
        ],
    }
    policy_response = platform.request(
        "POST", base + "/scenario-change-policies", role="builder", json=policy_body
    )
    assert policy_response.status_code == 201, policy_response.text
    policy = policy_response.json()
    policy_path = base + f"/scenario-change-policies/{policy['id']}"
    approval = {"expected_policy_content_hash": policy["content_hash"]}
    response = platform.request(
        "POST", policy_path + "/owner-approval", role="builder", json=approval
    )
    assert response.status_code == 200, response.text
    response = platform.request(
        "POST", policy_path + "/publish", role="approver", json=approval
    )
    assert response.status_code == 200, response.text

    study_request = {
        "key": "university_rooms_sensitivity",
        "name": "University room sensitivity",
        "reason": "Compare approved room capacity variations",
        "source_model_version_id": model_id,
        "expected_source_content_hash": model_document["content_hash"],
        "baseline_run_id": baseline.id,
        "policy_version_id": policy["id"],
        "expected_policy_content_hash": policy["content_hash"],
        "rule_id": "rooms",
        "values": ["0", "1"],
    }
    study_response = platform.request(
        "POST", base + "/sensitivity-studies", role="builder", json=study_request
    )
    assert study_response.status_code == 201, study_response.text
    study = study_response.json()
    _publish_study_points(platform, study, organization_id)
    queued = platform.request(
        "POST",
        base + f"/sensitivity-studies/{study['id']}/execute",
        role="builder",
        json={},
    )
    assert queued.status_code == 202, queued.text

    from brain.platform.worker import OptimizationWorker, WorkerSettings

    worker = OptimizationWorker(
        platform.app.state.engine,
        platform.app.state.session_factory,
        WorkerSettings(),
        database_url=platform.app.state.settings.database_url,
    )
    assert worker.run_once()
    assert worker.run_once()
    completed = platform.request(
        "GET", base + f"/sensitivity-studies/{study['id']}", role="viewer"
    )
    assert completed.status_code == 200, completed.text
    points = {point["value"]: point for point in completed.json()["points"]}
    assert points["0"]["solver_status"] == "INFEASIBLE"
    assert points["0"]["comparison"]["baseline"]["objective_value"] == "17"
    assert points["0"]["comparison"]["candidate"]["native_status"] == "INFEASIBLE"
    assert points["0"]["comparison"]["candidate"]["verified_plan"] is False
    assert points["0"]["comparison"]["candidate"]["objective_value"] is None
    assert points["1"]["solver_status"] == "OPTIMAL"
    assert points["1"]["comparison"]["candidate"]["verified_plan"] is True

"""UMB-1 uses the existing tenant gates without creating a mathematical model."""

from copy import deepcopy
import pytest
from brain.organization.composition import checksum
from brain.platform import service
from brain.platform.schemas import GraphCreate
from tests.conftest_platform import platform_fixture, postgres_urls_fixture  # noqa: F401


def body(p):
    return {
        "document": p.graph_body(),
        "variables": [
            {
                "name": "Quantité personnalisée",
                "variable": {
                    "id": "custom_amount",
                    "department": "sales",
                    "type": "CONTINUOUS",
                    "lb": "0.000000000000000001",
                    "ub": "40",
                    "unit": "unit",
                },
            }
        ],
    }


def validate(p, payload, role="builder"):
    return p.request("POST", p.base + "/project-builder/validate", role=role, json=payload)


def test_validation_is_read_only_exact_and_no_provider_or_solver(platform, monkeypatch):
    p = platform

    def forbidden(*args, **kwargs):
        raise AssertionError("No solve or provider")

    for path in (
        "brain.llm_gateway.provider.NvidiaProvider.complete",
        "brain.solvers.highs.milp",
        "brain.optimizer.milp",
    ):
        monkeypatch.setattr(path, forbidden)
    payload = body(p)
    payload["document"]["shared_parameters"]["machine_capacity_hours"]["value"] = "1e2"
    response = validate(p, payload)
    assert response.status_code == 200, response.text
    result = response.json()
    assert (
        result["variable_persistence"] == "LOCAL_ONLY" and result["resource_status"] == "UNMODELED"
    )
    assert result["variables"][0]["variable"]["lb"] == "1E-18"
    canonical = GraphCreate.model_validate(result["document"])
    assert result["document_hash"] == checksum(
        service.graph_document(canonical.graph, canonical.shared_parameters)
    )
    for kind in ("graphs", "model-versions", "optimization-runs"):
        assert p.request("GET", p.base + "/" + kind).json()["items"] == []
    saved = p.request("POST", p.base + "/graphs", role="builder", json=result["document"])
    assert saved.status_code == 201 and saved.json()["state"] == "DRAFT"
    again = p.request("POST", p.base + "/graphs", role="builder", json=result["document"])
    assert again.json()["id"] == saved.json()["id"]
    fetched = p.request("GET", p.base + "/graphs/" + saved.json()["id"]).json()
    assert fetched["document"] == result["document"]
    assert "variables" not in fetched["document"]


@pytest.mark.parametrize(
    "role,status", [("admin", 200), ("approver", 403), ("viewer", 403), ("outsider", 404)]
)
def test_validation_permissions(platform, role, status):
    assert validate(platform, body(platform), role).status_code == status


@pytest.mark.parametrize(
    "field,value,code",
    [
        ("department", "foreign_dept", "UMB_VARIABLE_REFERENCE"),
        ("lb", "41", "UMB_VARIABLE_BOUNDS"),
        ("type", "BINARY", "UMB_INTEGER_BOUNDS"),
        ("lb", {"parameter": "machine_capacity_hours"}, "UMB_SCALAR_BOUNDS_ONLY"),
    ],
)
def test_invalid_preparation_rejected(platform, field, value, code):
    payload = body(platform)
    payload["variables"][0]["variable"][field] = value
    r = validate(platform, payload)
    assert r.status_code == 422 and r.json()["detail"]["code"] == code


@pytest.mark.parametrize(
    "change",
    [
        {"type": "BINARY", "lb": "0", "ub": "1", "unit": "unit"},
        {"type": "BINARY", "lb": None, "ub": "1", "unit": "1"},
        {"type": "BINARY", "lb": "0", "ub": "2", "unit": "1"},
    ],
)
def test_binary_domain_requires_exact_dimensionless_bounds(platform, change):
    payload = body(platform)
    payload["variables"][0]["variable"].update(change)
    r = validate(platform, payload)
    assert r.status_code == 422 and r.json()["detail"]["code"] == "UMB_BINARY_DOMAIN"


@pytest.mark.parametrize(
    "domain,unit", [("CONTINUOUS", "unit"), ("INTEGER", "unit"), ("BINARY", "1")]
)
def test_three_variable_domains_without_fake_objective(platform, domain, unit):
    payload = body(platform)
    payload["variables"][0]["variable"].update(type=domain, unit=unit, lb="0", ub="1")
    assert validate(platform, payload).status_code == 200


@pytest.mark.parametrize(
    "corruption",
    ["unit", "foreign_department", "foreign_org", "reference", "unconfirmed", "duplicate_variable"],
)
def test_graph_and_preparation_rejections_preserve_storage(platform, corruption):
    p = platform
    payload = deepcopy(body(p))
    doc = payload["document"]
    if corruption == "unit":
        doc["graph"]["resources"][0]["unit"] = "invalid_unit"
    elif corruption == "foreign_department":
        doc["graph"]["departments"][0]["id"] = "foreign_dept"
    elif corruption == "foreign_org":
        doc["graph"]["organization"]["id"] = "other_tenant"
    elif corruption == "reference":
        doc["graph"]["resources"][0]["capacity"]["parameter"] = "missing_param"
    elif corruption == "unconfirmed":
        doc["graph"]["organization"]["approved"] = False
    else:
        payload["variables"].append(deepcopy(payload["variables"][0]))
    assert validate(p, payload).status_code == 422
    assert p.request("GET", p.base + "/graphs").json()["items"] == []


def test_custom_organization_and_three_departments_without_model(platform):
    p = platform
    # Any authenticated account can create a separate tenant under the existing policy.
    created = p.request(
        "POST",
        "/api/v1/organizations",
        role="viewer",
        json={"key": "custom_collective", "name": "Collectif des Rives"},
    )
    assert created.status_code == 201 and created.json()["role"] == "ADMIN"
    base = "/api/v1/organizations/" + created.json()["id"]
    for key, name in (
        ("coordination", "Coordination"),
        ("atelier", "Atelier partagé"),
        ("mobilite", "Mobilité"),
    ):
        assert (
            p.request(
                "POST",
                base + "/departments",
                role="viewer",
                json={"key": key, "name": name, "owner_user_id": p.users["viewer"]},
            ).status_code
            == 201
        )
    assert len(p.request("GET", base + "/departments", role="viewer").json()["items"]) == 3
    # In its original tenant the same VIEWER still has no write/publication permission.
    assert (
        p.request(
            "POST",
            p.base + "/departments",
            role="viewer",
            json={"key": "forbidden", "name": "Forbidden"},
        ).status_code
        == 403
    )

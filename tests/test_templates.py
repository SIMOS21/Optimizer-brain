"""Synthetic template catalogue and secure duplication."""

from tests.conftest_platform import platform_fixture, postgres_urls_fixture  # noqa: F401


def test_template_catalog_and_duplicate_create_draft(platform):
    catalog = platform.request("GET", platform.base + "/templates", role="viewer")
    assert catalog.status_code == 200, catalog.text
    items = catalog.json()["items"]
    assert {item["id"] for item in items} == {
        "industry",
        "university",
        "hospital",
        "project",
    }
    assert all(item["synthetic"] is True for item in items)

    denied = platform.request(
        "POST",
        platform.base + "/templates/hospital/duplicate",
        role="builder",
        json={"key_suffix": "demo"},
    )
    assert denied.status_code == 403

    duplicated = platform.request(
        "POST",
        platform.base + "/templates/hospital/duplicate",
        role="admin",
        json={"key_suffix": "demo"},
    )
    assert duplicated.status_code == 201, duplicated.text
    document = duplicated.json()
    assert document["template_id"] == "hospital"
    assert document["model_state"] == "DRAFT"
    model = platform.request(
        "GET",
        platform.base + f"/model-versions/{document['model_version_id']}",
    )
    assert model.status_code == 200
    assert model.json()["state"] == "DRAFT"
    assert model.json()["document"]["dsl"]["id"].endswith("_demo")

"""Synthetic Phase 8 template catalog and guarded duplication."""

from pathlib import Path
from typing import Literal

from pydantic import StrictStr
from sqlalchemy.orm import Session

from brain.organization.project import load_organization_file
from brain.kernel.schema import StrictModel
from brain.organization.schema import OrganizationModel
from . import service
from .models import Department, User
from .schemas import DepartmentCreate, GraphCreate, ModelCreate
from sqlalchemy import select


ROOT = Path(__file__).resolve().parents[2]


class TemplateSummary(StrictModel):
    id: str
    name: str
    sector: Literal["industry", "university", "hospital", "project"]
    synthetic: Literal[True]
    path: str


class TemplateDuplicateRequest(StrictModel):
    key_suffix: StrictStr


class TemplateDuplicateResponse(StrictModel):
    template_id: str
    graph_snapshot_id: str
    model_version_id: str
    model_state: Literal["DRAFT"]


class TemplateCatalogResponse(StrictModel):
    items: tuple[TemplateSummary, ...]


def _catalog() -> tuple[TemplateSummary, ...]:
    return (
        TemplateSummary(
            id="industry",
            name="Usine — production, sous-traitance et logistique",
            sector="industry",
            synthetic=True,
            path="examples/organizations/factory/project.json",
        ),
        TemplateSummary(
            id="university",
            name="Université — sélection de cours",
            sector="university",
            synthetic=True,
            path="examples/organizations/university/project.json",
        ),
        TemplateSummary(
            id="hospital",
            name="Hôpital — planification synthétique des soins",
            sector="hospital",
            synthetic=True,
            path="templates/hospital/project.json",
        ),
        TemplateSummary(
            id="project",
            name="Projet — portefeuille budgétaire synthétique",
            sector="project",
            synthetic=True,
            path="templates/project/project.json",
        ),
    )


def catalog() -> TemplateCatalogResponse:
    items = _catalog()
    return TemplateCatalogResponse(items=items)


def duplicate(
    session: Session,
    actor: User,
    organization_id: str,
    template_id: str,
    key_suffix: str,
) -> TemplateDuplicateResponse:
    scope = service.tenant(session, actor, organization_id, roles=("ADMIN",), lock=True)
    template = next((item for item in _catalog() if item.id == template_id), None)
    if template is None:
        raise service.ServiceError(404, "Template introuvable")
    if not key_suffix or len(key_suffix) > 40 or not key_suffix.replace("_", "").isalnum():
        raise service.ServiceError(422, "Suffixe de clé invalide")
    source = load_organization_file(ROOT / template.path)
    model = source.model_dump(mode="json")
    graph = model["graph"]
    shared_parameters = model["shared_parameters"]
    graph["organization"]["id"] = scope.organization_key
    graph["organization"]["name"] = f"{scope.organization_key} — copie synthétique"
    graph["organization"]["version"] = (
        f"{graph['organization']['version']}-{template_id}-{key_suffix}"
    )
    for fragment in model["fragments"]:
        fragment["organization_id"] = scope.organization_key
        fragment["organization_version"] = graph["organization"]["version"]

    for department in graph["departments"]:
        existing = session.scalar(
            select(Department).where(
                Department.organization_id == organization_id,
                Department.key == department["id"],
            )
        )
        if existing is None:
            service.create_department(
                session,
                actor,
                organization_id,
                DepartmentCreate(
                    key=department["id"],
                    name=department["name"],
                    owner_user_id=actor.id,
                ),
            )

    graph_snapshot = service.create_graph(
        session,
        actor,
        organization_id,
        GraphCreate(
            graph=graph,
            shared_parameters=shared_parameters,
        ),
    )
    model["graph"] = graph
    model["model_id"] = f"{model['model_id']}_{key_suffix}"
    model["model_name"] = f"{model['model_name']} — copie"
    model["model_version"] = "1"
    model["scenario_id"] = f"{model['scenario_id']}_{key_suffix}"
    model["graph"]["organization"]["id"] = graph["organization"]["id"]
    model_version = service.create_model(
        session,
        actor,
        organization_id,
        ModelCreate(
            graph_snapshot_id=graph_snapshot.id,
            model=OrganizationModel.model_validate(model),
        ),
        allow_draft_graph=True,
    )
    return TemplateDuplicateResponse(
        template_id=template_id,
        graph_snapshot_id=graph_snapshot.id,
        model_version_id=model_version.id,
        model_state="DRAFT",
    )

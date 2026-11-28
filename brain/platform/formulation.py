"""Tenant-scoped, read-only formulation with current ownership and immutable source checks."""

from dataclasses import dataclass
from sqlalchemy import select
from sqlalchemy.orm import Session
from brain.constraint_assistant.context import build_preview
from brain.constraint_assistant.contracts import FormulationInput, FormulationPreview
from brain.llm_gateway.provider import GatewayError, NvidiaSettings
from brain.organization import Composition
from brain.organization.composition import canonical_json, checksum
from . import scenarios, service
from .models import Department, Membership, User


@dataclass(frozen=True)
class PreparedFormulation:
    preview: FormulationPreview
    composition: Composition


def prepare(
    session: Session,
    actor: User,
    org: str,
    body: FormulationInput,
    settings: NvidiaSettings,
    token: str,
) -> PreparedFormulation:
    scope = service.tenant(session, actor, org)
    model, composition, _ = scenarios._checked_model(session, org, body.model_version_id)
    if model.state != "PUBLISHED":
        raise GatewayError("FORMULATION_PUBLISHED_MODEL_REQUIRED", 409)
    if model.content_hash != body.expected_content_hash:
        raise GatewayError("FORMULATION_SOURCE_CHANGED", 409)
    if any(secret and secret in body.message for secret in (settings.api_key, token)):
        raise GatewayError("FORMULATION_INPUT_FORBIDDEN", 422)
    departments = list(session.scalars(select(Department).where(Department.organization_id == org)))
    members = {
        m.user_id: (m.role, u.active and m.active)
        for m, u in session.execute(
            select(Membership, User)
            .join(User, User.id == Membership.user_id)
            .where(Membership.organization_id == org)
        )
    }
    owners = {
        d.key: bool(
            d.owner_user_id
            and d.owner_user_id in members
            and members[d.owner_user_id][1]
            and members[d.owner_user_id][0] in ("ADMIN", "BUILDER", "APPROVER")
        )
        for d in departments
    }
    fingerprint = checksum(
        canonical_json(
            {
                "role": scope.role,
                "departments": [
                    (d.key, d.owner_user_id, owners[d.key])
                    for d in sorted(departments, key=lambda d: d.key)
                ],
            }
        )
    )
    return PreparedFormulation(
        build_preview(composition, body, org, model.version, owners, fingerprint, settings),
        composition,
    )

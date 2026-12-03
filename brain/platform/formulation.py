"""Tenant-scoped, read-only formulation with current ownership and immutable source checks."""

from dataclasses import dataclass
from sqlalchemy import select
from sqlalchemy.orm import Session
from brain.constraint_assistant.context import build_preview
from brain.constraint_assistant.contracts import (
    ConstraintProposal,
    DraftApprovalRequest,
    DraftApprovalResponse,
    DraftCreationResponse,
    FormulationInput,
    FormulationPreview,
)
from brain.llm_gateway.provider import GatewayError, NvidiaSettings
from brain.organization import Composition
from brain.organization.schema import VariableImport
from brain.organization.composition import canonical_json, checksum
from . import scenarios, service
from .models import AuditEvent, ConstraintAssistantProposal, Department, Membership, User
from .nvidia_governance import effective_settings, export_authorized
from .schemas import ModelCreate


@dataclass(frozen=True)
class PreparedFormulation:
    preview: FormulationPreview
    composition: Composition


def persist_proposal(
    session: Session,
    actor: User,
    org: str,
    proposal: ConstraintProposal,
) -> None:
    scope = service.tenant(session, actor, org)
    unsigned = proposal.model_dump(mode="json")
    unsigned.pop("proposal_hash", None)
    if checksum(canonical_json(unsigned)) != proposal.proposal_hash:
        raise GatewayError("DRAFT_PROPOSAL_HASH_MISMATCH", 409)
    model, _, _ = scenarios._checked_model(session, org, proposal.model_version_id)
    if model.state != "PUBLISHED" or model.content_hash != proposal.source_content_hash:
        raise GatewayError("FORMULATION_SOURCE_CHANGED", 409)

    payload = canonical_json(proposal.model_dump(mode="json"))
    content_hash = checksum(payload)
    existing = session.get(ConstraintAssistantProposal, (org, proposal.proposal_hash))
    if existing is not None:
        if existing.payload != payload or existing.content_hash != content_hash:
            raise GatewayError("DRAFT_PROPOSAL_HASH_CONFLICT", 409)
        return
    session.add(
        ConstraintAssistantProposal(
            organization_id=org,
            proposal_hash=proposal.proposal_hash,
            source_model_version_id=model.id,
            source_content_hash=model.content_hash,
            payload=payload,
            content_hash=content_hash,
            created_by=scope.user_id,
        )
    )
    session.flush()
    session.add(
        AuditEvent(
            organization_id=org,
            actor_id=scope.user_id,
            action="constraint_assistant.proposal.created",
            target_id=proposal.proposal_hash,
        )
    )
    session.flush()


def _require_recorded_proposal(
    session: Session, org: str, proposal: ConstraintProposal
) -> ConstraintAssistantProposal:
    record = session.get(ConstraintAssistantProposal, (org, proposal.proposal_hash))
    if record is None:
        raise GatewayError("DRAFT_PROPOSAL_NOT_RECORDED", 409)
    unsigned = proposal.model_dump(mode="json")
    unsigned.pop("proposal_hash", None)
    payload = canonical_json(proposal.model_dump(mode="json"))
    if (
        checksum(canonical_json(unsigned)) != proposal.proposal_hash
        or record.payload != payload
        or checksum(record.payload) != record.content_hash
        or record.source_model_version_id != proposal.model_version_id
        or record.source_content_hash != proposal.source_content_hash
    ):
        raise GatewayError("DRAFT_PROPOSAL_RECORD_MISMATCH", 409)
    return record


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
    effective, _ = effective_settings(session, org, settings)
    authorized = export_authorized(
        session,
        org,
        artifact_type="MODEL",
        artifact_id=model.id,
        content_hash=model.content_hash,
        purpose="FORMULATION",
    )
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
        build_preview(
            composition,
            body,
            org,
            model.version,
            owners,
            fingerprint,
            effective,
            authorized=authorized,
        ),
        composition,
    )


def owner_approve(
    session: Session,
    actor: User,
    org: str,
    body: DraftApprovalRequest,
) -> DraftApprovalResponse:
    scope = service.tenant(session, actor, org, roles=("ADMIN", "BUILDER"), lock=True)
    proposal = body.proposal
    if proposal.operation != "ADD_HARD_BOUND":
        raise GatewayError("DRAFT_CAPACITY_NOT_SUPPORTED", 422)
    _require_recorded_proposal(session, org, proposal)
    model, composition, _ = scenarios._checked_model(
        session, org, proposal.model_version_id
    )
    if model.state != "PUBLISHED":
        raise GatewayError("FORMULATION_PUBLISHED_MODEL_REQUIRED", 409)
    if model.content_hash != proposal.source_content_hash:
        raise GatewayError("FORMULATION_SOURCE_CHANGED", 409)
    department = session.scalar(
        select(Department).where(
            Department.organization_id == org,
            Department.key == proposal.owner_department,
        )
    )
    if department is None or department.owner_user_id != actor.id:
        raise GatewayError("DRAFT_OWNER_APPROVAL_REQUIRED", 403)
    if proposal.constraint.approved:
        raise GatewayError("DRAFT_PROPOSAL_UNAPPROVED_REQUIRED", 422)
    existing_approval = session.scalar(
        select(AuditEvent).where(
            AuditEvent.organization_id == org,
            AuditEvent.action == "constraint_assistant.proposal.owner_approved",
            AuditEvent.target_id == proposal.proposal_hash,
            AuditEvent.actor_id == actor.id,
        )
    )
    if existing_approval is None:
        session.add(
            AuditEvent(
                organization_id=org,
                actor_id=scope.user_id,
                action="constraint_assistant.proposal.owner_approved",
                target_id=proposal.proposal_hash,
            )
        )
        session.flush()
    return DraftApprovalResponse(
        proposal_hash=proposal.proposal_hash,
        owner_user_id=actor.id,
        approved=True,
    )


def create_draft(
    session: Session,
    actor: User,
    org: str,
    body: DraftApprovalRequest,
) -> DraftCreationResponse:
    scope = service.tenant(session, actor, org, roles=("APPROVER",), lock=True)
    proposal = body.proposal
    if proposal.operation != "ADD_HARD_BOUND":
        raise GatewayError("DRAFT_CAPACITY_NOT_SUPPORTED", 422)
    _require_recorded_proposal(session, org, proposal)
    model, composition, _ = scenarios._checked_model(
        session, org, proposal.model_version_id
    )
    if model.state != "PUBLISHED":
        raise GatewayError("FORMULATION_PUBLISHED_MODEL_REQUIRED", 409)
    if model.content_hash != proposal.source_content_hash:
        raise GatewayError("FORMULATION_SOURCE_CHANGED", 409)
    department = session.scalar(
        select(Department).where(
            Department.organization_id == org,
            Department.key == proposal.owner_department,
        )
    )
    if department is None or department.owner_user_id is None:
        raise GatewayError("DRAFT_OWNER_APPROVAL_REQUIRED", 409)
    owner_membership = session.get(
        Membership, (org, department.owner_user_id), populate_existing=True
    )
    owner = session.get(User, department.owner_user_id, populate_existing=True)
    if (
        owner_membership is None
        or not owner_membership.active
        or owner_membership.role not in ("ADMIN", "BUILDER")
        or owner is None
        or not owner.active
    ):
        raise GatewayError("DRAFT_OWNER_APPROVAL_REQUIRED", 409)
    owner_approval = session.scalar(
        select(AuditEvent).where(
            AuditEvent.organization_id == org,
            AuditEvent.action == "constraint_assistant.proposal.owner_approved",
            AuditEvent.target_id == proposal.proposal_hash,
            AuditEvent.actor_id == department.owner_user_id,
        )
    )
    if owner_approval is None:
        raise GatewayError("DRAFT_OWNER_APPROVAL_REQUIRED", 409)
    already_created = session.scalar(
        select(AuditEvent).where(
            AuditEvent.organization_id == org,
            AuditEvent.action == "constraint_assistant.draft.created",
            AuditEvent.target_id == proposal.proposal_hash,
        )
    )
    if already_created is not None:
        raise GatewayError("DRAFT_PROPOSAL_ALREADY_CONSUMED", 409)

    source_model = composition.source
    fragment_index = next(
        (
            index
            for index, fragment in enumerate(source_model.fragments)
            if fragment.department_id == proposal.owner_department
        ),
        None,
    )
    if fragment_index is None:
        raise GatewayError("DRAFT_OWNER_FRAGMENT_MISSING", 409)
    fragment = source_model.fragments[fragment_index]
    if any(row.id == proposal.constraint.id for row in fragment.constraints):
        raise GatewayError("DRAFT_PROPOSAL_ALREADY_PRESENT", 409)

    variable_refs = list(fragment.variable_refs)
    for variable_id in proposal.variable_ids:
        declared = any(row.id == variable_id for row in fragment.variables)
        referenced = any(ref.variable == variable_id for ref in variable_refs)
        if declared or referenced:
            continue
        declaration = next(
            (
                (candidate, candidate_fragment)
                for candidate_fragment in source_model.fragments
                for candidate in candidate_fragment.variables
                if candidate.id == variable_id
            ),
            None,
        )
        if declaration is None:
            raise GatewayError("DRAFT_VARIABLE_NOT_DECLARED", 409)
        variable, declaring_fragment = declaration
        variable_refs.append(
            VariableImport(
                variable=variable.id,
                owner_department=declaring_fragment.department_id,
                declaration_version=declaring_fragment.department_version,
                unit=variable.unit,
            )
        )

    updated_fragment = fragment.model_copy(
        update={
            "constraints": [
                *fragment.constraints,
                proposal.constraint.model_copy(
                    update={
                        "source": f"human_approved:{proposal.proposal_hash}",
                        "approved": True,
                        "version": "7.1",
                    }
                ),
            ],
            "variable_refs": variable_refs,
        }
    )
    updated_model = source_model.model_copy(
        update={
            "model_version": (
                f"{source_model.model_version}-draft-7-{proposal.proposal_hash[:12]}"
            ),
            "fragments": [
                updated_fragment if index == fragment_index else item
                for index, item in enumerate(source_model.fragments)
            ],
        }
    )
    created = service.create_model(
        session,
        actor,
        org,
        ModelCreate(
            graph_snapshot_id=model.graph_snapshot_id,
            model=updated_model,
        ),
        allow_approver=True,
    )
    session.add(
        AuditEvent(
            organization_id=org,
            actor_id=scope.user_id,
            action="constraint_assistant.draft.created",
            target_id=proposal.proposal_hash,
        )
    )
    session.flush()
    return DraftCreationResponse(
        proposal_hash=proposal.proposal_hash,
        model_version_id=created.id,
        model_state="DRAFT",
    )

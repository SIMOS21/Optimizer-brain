"""Tenant-scoped NVIDIA policy and explicit artifact export authorization."""

from dataclasses import replace

from pydantic import Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from brain.kernel.schema import StrictModel, Text
from brain.llm_gateway.provider import GatewayError, NvidiaSettings
from . import service
from .database import database_now
from .models import AuditEvent, NvidiaArtifactExport, NvidiaTenantPolicy, User


class NvidiaPolicyUpdate(StrictModel):
    enabled: bool
    model: Text = Field(default="nvidia/nemotron-3.5-lightning-30b-a3b")
    calls_per_hour: int = Field(default=20, ge=1, le=100)
    max_tokens: int = Field(default=512, ge=64, le=1024)
    consent_version: Text = Field(default="1")


class NvidiaPolicyResponse(StrictModel):
    organization_id: str
    enabled: bool
    model: str
    calls_per_hour: int
    max_tokens: int
    consent_version: str
    revision: int
    updated_by: str
    updated_at: int
    configured: bool
    has_api_key: bool


class NvidiaArtifactExportGrant(StrictModel):
    artifact_type: Text
    artifact_id: Text
    content_hash: Text
    purpose: Text


class NvidiaArtifactExportResponse(StrictModel):
    id: str
    organization_id: str
    artifact_type: str
    artifact_id: str
    content_hash: str
    purpose: str
    granted_by: str
    granted_at: int
    revoked_by: str | None
    revoked_at: int | None
    active: bool


def _admin(session: Session, actor: User, org: str) -> service.Tenant:
    return service.tenant(session, actor, org, roles=("ADMIN",), lock=True)


def policy_view(
    session: Session, org: str, base: NvidiaSettings, record: NvidiaTenantPolicy | None
) -> NvidiaPolicyResponse:
    if record is None:
        return NvidiaPolicyResponse(
            organization_id=org,
            enabled=False,
            model=base.model,
            calls_per_hour=base.calls_per_hour,
            max_tokens=base.max_tokens,
            consent_version="1",
            revision=0,
            updated_by="",
            updated_at=0,
            configured=False,
            has_api_key=bool(base.api_key),
        )
    return NvidiaPolicyResponse(
        organization_id=org,
        enabled=record.enabled,
        model=record.model,
        calls_per_hour=record.calls_per_hour,
        max_tokens=record.max_tokens,
        consent_version=record.consent_version,
        revision=record.revision,
        updated_by=record.updated_by,
        updated_at=record.updated_at,
        configured=True,
        has_api_key=bool(base.api_key),
    )


def get_policy(
    session: Session, actor: User, org: str, base: NvidiaSettings
) -> NvidiaPolicyResponse:
    service.tenant(session, actor, org)
    record = session.get(NvidiaTenantPolicy, org)
    return policy_view(session, org, base, record)


def update_policy(
    session: Session, actor: User, org: str, body: NvidiaPolicyUpdate, base: NvidiaSettings
) -> NvidiaPolicyResponse:
    scope = _admin(session, actor, org)
    record = session.get(NvidiaTenantPolicy, org)
    instant = database_now(session)
    if record is None:
        record = NvidiaTenantPolicy(
            organization_id=org,
            enabled=body.enabled,
            model=body.model,
            calls_per_hour=body.calls_per_hour,
            max_tokens=body.max_tokens,
            consent_version=body.consent_version,
            revision=1,
            updated_by=scope.user_id,
            updated_at=instant,
        )
        session.add(record)
    else:
        record.enabled = body.enabled
        record.model = body.model
        record.calls_per_hour = body.calls_per_hour
        record.max_tokens = body.max_tokens
        record.consent_version = body.consent_version
        record.revision += 1
        record.updated_by = scope.user_id
        record.updated_at = instant
    session.flush()
    session.add(
        AuditEvent(
            organization_id=org,
            actor_id=scope.user_id,
            action="nvidia.policy.updated",
            target_id=f"revision:{record.revision}",
            created_at=instant,
        )
    )
    session.commit()
    return policy_view(session, org, base, record)


def effective_settings(
    session: Session, org: str, base: NvidiaSettings
) -> tuple[NvidiaSettings, NvidiaTenantPolicy | None]:
    record = session.get(NvidiaTenantPolicy, org)
    if record is None:
        return replace(base, enabled=False), None
    return (
        replace(
            base,
            enabled=record.enabled,
            model=record.model,
            calls_per_hour=record.calls_per_hour,
            max_tokens=record.max_tokens,
        ),
        record,
    )


def export_view(record: NvidiaArtifactExport) -> NvidiaArtifactExportResponse:
    return NvidiaArtifactExportResponse(
        id=record.id,
        organization_id=record.organization_id,
        artifact_type=record.artifact_type,
        artifact_id=record.artifact_id,
        content_hash=record.content_hash,
        purpose=record.purpose,
        granted_by=record.granted_by,
        granted_at=record.granted_at,
        revoked_by=record.revoked_by,
        revoked_at=record.revoked_at,
        active=record.revoked_at is None,
    )


def grant_export(
    session: Session, actor: User, org: str, body: NvidiaArtifactExportGrant
) -> NvidiaArtifactExportResponse:
    scope = _admin(session, actor, org)
    if body.artifact_type not in ("MODEL", "RUN", "GRAPH", "DATA_SNAPSHOT"):
        raise GatewayError("NVIDIA_EXPORT_TYPE_INVALID", 422)
    if body.purpose not in ("EXPLANATIONS", "FORMULATION", "BOTH"):
        raise GatewayError("NVIDIA_EXPORT_PURPOSE_INVALID", 422)
    if len(body.content_hash) != 64 or any(c not in "0123456789abcdef" for c in body.content_hash):
        raise GatewayError("NVIDIA_EXPORT_HASH_INVALID", 422)
    instant = database_now(session)
    existing = session.scalar(
        select(NvidiaArtifactExport).where(
            NvidiaArtifactExport.organization_id == org,
            NvidiaArtifactExport.artifact_type == body.artifact_type,
            NvidiaArtifactExport.artifact_id == body.artifact_id,
            NvidiaArtifactExport.content_hash == body.content_hash,
            NvidiaArtifactExport.purpose == body.purpose,
            NvidiaArtifactExport.revoked_at.is_(None),
        )
    )
    if existing is not None:
        return export_view(existing)
    record = NvidiaArtifactExport(
        organization_id=org,
        artifact_type=body.artifact_type,
        artifact_id=body.artifact_id,
        content_hash=body.content_hash,
        purpose=body.purpose,
        granted_by=scope.user_id,
        granted_at=instant,
    )
    session.add(record)
    session.flush()
    session.add(
        AuditEvent(
            organization_id=org,
            actor_id=scope.user_id,
            action="nvidia.export.granted",
            target_id=record.id,
            created_at=instant,
        )
    )
    session.commit()
    return export_view(record)


def list_exports(session: Session, actor: User, org: str) -> list[NvidiaArtifactExportResponse]:
    service.tenant(session, actor, org)
    records = session.scalars(
        select(NvidiaArtifactExport)
        .where(NvidiaArtifactExport.organization_id == org)
        .order_by(NvidiaArtifactExport.granted_at.desc(), NvidiaArtifactExport.id)
    )
    return [export_view(record) for record in records]


def revoke_export(
    session: Session, actor: User, org: str, identity: str
) -> NvidiaArtifactExportResponse:
    scope = _admin(session, actor, org)
    record = session.get(NvidiaArtifactExport, identity)
    if record is None or record.organization_id != org:
        raise GatewayError("NVIDIA_EXPORT_NOT_FOUND", 404)
    if record.revoked_at is not None:
        return export_view(record)
    instant = database_now(session)
    record.revoked_at = instant
    record.revoked_by = scope.user_id
    session.flush()
    session.add(
        AuditEvent(
            organization_id=org,
            actor_id=scope.user_id,
            action="nvidia.export.revoked",
            target_id=record.id,
            created_at=instant,
        )
    )
    session.commit()
    return export_view(record)


def export_authorized(
    session: Session,
    org: str,
    *,
    artifact_type: str,
    artifact_id: str,
    content_hash: str,
    purpose: str,
) -> bool:
    record = session.scalar(
        select(NvidiaArtifactExport).where(
            NvidiaArtifactExport.organization_id == org,
            NvidiaArtifactExport.artifact_type == artifact_type,
            NvidiaArtifactExport.artifact_id == artifact_id,
            NvidiaArtifactExport.content_hash == content_hash,
            NvidiaArtifactExport.revoked_at.is_(None),
        )
    )
    return record is not None and record.purpose in (purpose, "BOTH")

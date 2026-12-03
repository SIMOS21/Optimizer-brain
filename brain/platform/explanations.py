"""Read-only artifact explanations with durable, cross-process outbound quotas."""

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from brain.llm_gateway.context import build_context
from brain.llm_gateway.contracts import ExplanationPreview, ExplanationSelection
from brain.llm_gateway.provider import GatewayError, NvidiaSettings
from . import service
from .comparisons import compare_artifacts
from .database import database_now
from .models import AuditEvent, User
from .nvidia_governance import effective_settings, export_authorized


def preview_artifacts(
    session: Session,
    actor: User,
    org: str,
    selection: ExplanationSelection,
    settings: NvidiaSettings,
) -> ExplanationPreview:
    # Self-comparison reuses the exact historical reconstruction and verifier path.
    report = compare_artifacts(
        session, actor, org, selection.baseline_run_id or selection.run_id, selection.run_id
    )
    effective, _ = effective_settings(session, org, settings)
    compared = tuple(
        item
        for item in (report.baseline, report.candidate)
        if item is not None
    )
    authorized = bool(compared) and all(
        export_authorized(
            session,
            org,
            artifact_type="MODEL",
            artifact_id=item.model_version_id,
            content_hash=item.model_content_hash,
            purpose="EXPLANATIONS",
        )
        for item in compared
    )
    return build_context(report, selection, effective, authorized=authorized)


def reserve_call(
    session: Session, actor: User, org: str, settings: NvidiaSettings, preview: ExplanationPreview
) -> None:
    reserve_context(session, actor, org, settings, preview.context_hash, "EXPLANATIONS")


def reserve_context(
    session: Session,
    actor: User,
    org: str,
    settings: NvidiaSettings,
    context_hash: str,
    purpose: str = "EXPLANATIONS",
) -> None:
    # Serializes quota reservations across API instances on PostgreSQL, not a process-local counter.
    scope = service.tenant(session, actor, org, lock=True)
    instant = database_now(session)
    calls = (
        session.scalar(
            select(func.count())
            .select_from(AuditEvent)
            .where(
                AuditEvent.organization_id == org,
                AuditEvent.action == "llm.request.reserved",
                AuditEvent.created_at >= instant - 3600,
            )
        )
        or 0
    )
    if calls >= settings.calls_per_hour:
        raise GatewayError("LLM_QUOTA_EXCEEDED", 429)
    session.add(
        AuditEvent(
            organization_id=org,
            actor_id=scope.user_id,
            action="llm.consent.recorded",
            target_id=f"{purpose}:{context_hash}",
            created_at=instant,
        )
    )
    session.add(
        AuditEvent(
            organization_id=org,
            actor_id=scope.user_id,
            action="llm.request.reserved",
            target_id=context_hash,
            created_at=instant,
        )
    )
    # Commit BEFORE external I/O. Failures/disconnects consume the reservation;
    # rollback of the HTTP response cannot erase usage and bypass the quota.
    session.commit()

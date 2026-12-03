"""Governed sensitivity batches using approved scenario policies and the worker queue."""

import hashlib
from typing import Literal

from sqlalchemy import select
from sqlalchemy.orm import Session

from brain.kernel.numbers import decimal_value
from brain.organization.composition import canonical_json, checksum
from . import comparisons, diagnostics, scenario_changes, scenarios, service
from .change_contracts import ControlledCommit, ControlledProposal, RequestedChange
from .change_errors import ChangeError
from .change_policies import require_policy
from .database import database_now
from .models import (
    AuditEvent,
    OptimizationJob,
    OptimizationRun,
    ScenarioVersion,
    SensitivityStudy,
    User,
    new_id,
)
from .schemas import OptimizationJobCreate
from .sensitivity_contracts import (
    SensitivityPointDocument,
    SensitivityPointResponse,
    SensitivityStudyCreate,
    SensitivityStudyDocument,
    SensitivityStudyResponse,
)


def _publication_state(value: str) -> Literal["DRAFT", "PUBLISHED"]:
    if value == "DRAFT":
        return "DRAFT"
    if value == "PUBLISHED":
        return "PUBLISHED"
    raise service.ServiceError(409, "État de publication incompatible")


def _job_state(
    job: OptimizationJob | None,
) -> Literal["QUEUED", "RUNNING", "SUCCEEDED", "FAILED", "CANCELLED"] | None:
    if job is None:
        return None
    if job.state == "QUEUED":
        return "QUEUED"
    if job.state == "RUNNING":
        return "RUNNING"
    if job.state == "SUCCEEDED":
        return "SUCCEEDED"
    if job.state == "FAILED":
        return "FAILED"
    if job.state == "CANCELLED":
        return "CANCELLED"
    raise service.ServiceError(409, "État de job incompatible")


def _job_key(study_id: str, index: int) -> str:
    return f"sensitivity:{study_id}:{index}"


def _record(session: Session, actor: User, organization_id: str, identity: str) -> SensitivityStudy:
    service.tenant(session, actor, organization_id)
    record = session.scalar(
        select(SensitivityStudy).where(
            SensitivityStudy.organization_id == organization_id,
            SensitivityStudy.id == identity,
        )
    )
    if record is None:
        raise service.ServiceError(404, "Étude de sensibilité introuvable")
    if checksum(record.payload) != record.content_hash:
        raise service.ServiceError(409, "Intégrité de l’étude de sensibilité invalide")
    return record


def create_study(
    session: Session, actor: User, organization_id: str, body: SensitivityStudyCreate
) -> SensitivityStudyResponse:
    scope = service.tenant(
        session, actor, organization_id, roles=("ADMIN", "BUILDER"), lock=True
    )
    request_hash = checksum(
        canonical_json({"request": body, "author_id": actor.id})
    )
    existing = session.scalar(
        select(SensitivityStudy).where(
            SensitivityStudy.organization_id == organization_id,
            SensitivityStudy.key == body.key,
        )
    )
    if existing is not None:
        if existing.request_hash != request_hash:
            raise service.ServiceError(409, "Clé d’étude déjà utilisée avec un autre contenu")
        return study_view(session, actor, organization_id, existing)

    source, _, _ = scenarios._checked_model(
        session, organization_id, body.source_model_version_id
    )
    if (
        source.state != "PUBLISHED"
        or source.content_hash != body.expected_source_content_hash
    ):
        raise service.ServiceError(409, "Référence publiée et empreinte exacte requises")

    baseline = session.scalar(
        select(OptimizationRun).where(
            OptimizationRun.organization_id == organization_id,
            OptimizationRun.id == body.baseline_run_id,
        )
    )
    if baseline is None:
        raise service.ServiceError(404, "Run de référence introuvable")
    baseline_report = comparisons.compare_artifacts(
        session, actor, organization_id, body.baseline_run_id, body.baseline_run_id
    )
    if (
        baseline.model_version_id != source.id
        or baseline_report.baseline is None
        or not baseline_report.baseline.verified_plan
    ):
        raise service.ServiceError(
            409, "Un run de référence vérifié du modèle publié sélectionné est requis"
        )

    policy, policy_document, _ = require_policy(
        session,
        organization_id,
        body.policy_version_id,
        expected_hash=body.expected_policy_content_hash,
        actor_id=actor.id,
        lock=True,
        extra_ids=(actor.id,),
    )
    if policy_document.source_model_version_id != source.id:
        raise service.ServiceError(409, "Politique et référence différentes")
    rule = next((item for item in policy_document.rules if item.id == body.rule_id), None)
    if rule is None:
        raise ChangeError(422, "RULE_NOT_ALLOWED")
    if len(set(body.values)) != len(body.values):
        raise service.ServiceError(422, "Les variations doivent être distinctes")

    identity = new_id()
    points: list[SensitivityPointDocument] = []
    for index, value in enumerate(body.values):
        key = f"sensitivity_{identity.replace('-', '')}_{index + 1}"
        proposal = ControlledProposal(
            key=key,
            version="1",
            name=body.name,
            reason=body.reason,
            source_model_version_id=source.id,
            expected_source_content_hash=source.content_hash,
            policy_version_id=policy.id,
            expected_policy_content_hash=policy.content_hash,
            changes=[
                RequestedChange(
                    rule_id=rule.id,
                    value=value,
                    unit=rule.unit,
                    source=f"sensitivity-study:{identity}:{index + 1}",
                )
            ],
        )
        preview = scenario_changes.preview(session, actor, organization_id, proposal)
        scenario = scenario_changes.create_controlled(
            session,
            actor,
            organization_id,
            ControlledCommit(proposal=proposal, expected_preview_hash=preview.preview_hash),
        )
        scenario_document = scenario.document
        if scenario_document.kind != "CONTROLLED_CHANGES":
            raise service.ServiceError(409, "La variation n’a pas conservé sa politique")
        points.append(
            SensitivityPointDocument(
                index=index,
                value=str(decimal_value(value)),
                scenario_id=scenario.id,
                model_version_id=scenario.model_version_id,
                graph_snapshot_id=scenario_document.graph_snapshot_id,
                preview_hash=preview.preview_hash,
                idempotency_key=_job_key(identity, index),
            )
        )

    study_document = SensitivityStudyDocument(
        id=identity,
        organization_id=organization_id,
        key=body.key,
        name=body.name,
        reason=body.reason,
        author_id=actor.id,
        source_model_version_id=source.id,
        source_content_hash=source.content_hash,
        baseline_run_id=baseline.id,
        policy_version_id=policy.id,
        policy_content_hash=policy.content_hash,
        rule_id=rule.id,
        unit=rule.unit,
        values=[str(decimal_value(value)) for value in body.values],
        points=points,
    )
    payload = canonical_json(study_document)
    record = SensitivityStudy(
        id=identity,
        organization_id=organization_id,
        key=body.key,
        source_model_version_id=source.id,
        baseline_run_id=baseline.id,
        policy_version_id=policy.id,
        request_hash=request_hash,
        payload=payload,
        content_hash=checksum(payload),
        created_by=actor.id,
    )
    session.add(record)
    session.flush()
    session.add(
        AuditEvent(
            organization_id=organization_id,
            actor_id=scope.user_id,
            action="sensitivity.study.created",
            target_id=identity,
            created_at=database_now(session),
        )
    )
    session.flush()
    return study_view(session, actor, organization_id, record)


def _job_for_point(
    session: Session, organization_id: str, author_id: str, point: SensitivityPointDocument
) -> OptimizationJob | None:
    key_hash = hashlib.sha256(point.idempotency_key.encode("utf-8")).hexdigest()
    return session.scalar(
        select(OptimizationJob).where(
            OptimizationJob.organization_id == organization_id,
            OptimizationJob.created_by == author_id,
            OptimizationJob.idempotency_key_hash == key_hash,
            OptimizationJob.model_version_id == point.model_version_id,
        )
    )


def study_view(
    session: Session,
    actor: User,
    organization_id: str,
    record: SensitivityStudy,
) -> SensitivityStudyResponse:
    if (
        record.organization_id != organization_id
        or checksum(record.payload) != record.content_hash
    ):
        raise service.ServiceError(409, "Intégrité de l’étude de sensibilité invalide")
    document = SensitivityStudyDocument.model_validate_json(record.payload)
    if (
        document.id,
        document.organization_id,
        document.key,
        document.author_id,
        document.source_model_version_id,
        document.baseline_run_id,
        document.policy_version_id,
    ) != (
        record.id,
        organization_id,
        record.key,
        record.created_by,
        record.source_model_version_id,
        record.baseline_run_id,
        record.policy_version_id,
    ) or len(document.points) != len(document.values):
        raise service.ServiceError(409, "Provenance de l’étude de sensibilité incompatible")

    results: list[SensitivityPointResponse] = []
    for point in document.points:
        if (
            point.index >= len(document.values)
            or point.index < 0
            or point.value != document.values[point.index]
            or point.idempotency_key != _job_key(record.id, point.index)
        ):
            raise service.ServiceError(409, "Valeur ou ordre de variation incompatible")
        scenario = session.scalar(
            select(ScenarioVersion).where(
                ScenarioVersion.organization_id == organization_id,
                ScenarioVersion.id == point.scenario_id,
                ScenarioVersion.model_version_id == point.model_version_id,
            )
        )
        if scenario is None or scenario.source_model_version_id != record.source_model_version_id:
            raise service.ServiceError(409, "Provenance d’une variation incompatible")
        scenario_response = scenarios.get_scenario(
            session, actor, organization_id, scenario.id
        )
        scenario_document = scenario_response.document
        if (
            scenario_document.kind != "CONTROLLED_CHANGES"
            or scenario_document.policy_version_id != document.policy_version_id
            or scenario_document.policy_content_hash != document.policy_content_hash
            or scenario_document.preview_hash != point.preview_hash
            or scenario_document.source_model_version_id != document.source_model_version_id
            or len(scenario_document.changes) != 1
            or scenario_document.changes[0].rule_id != document.rule_id
            or scenario_document.changes[0].proposed_value != point.value
        ):
            raise service.ServiceError(409, "Hypothèse de variation incompatible")
        model = service.get_model(session, organization_id, point.model_version_id)
        graph = service.get_graph(session, organization_id, point.graph_snapshot_id)
        if (
            model.graph_snapshot_id != graph.id
            or scenario_document.graph_snapshot_id != graph.id
        ):
            raise service.ServiceError(409, "Graphe et modèle de variation incompatibles")
        job = _job_for_point(
            session, organization_id, record.created_by, point
        )
        run = (
            session.scalar(
                select(OptimizationRun).where(
                    OptimizationRun.organization_id == organization_id,
                    OptimizationRun.id == job.run_id,
                )
            )
            if job is not None and job.run_id is not None
            else None
        )
        if run is not None and run.model_version_id != point.model_version_id:
            raise service.ServiceError(409, "Run de variation rattaché à un autre modèle")
        comparison = (
            comparisons.compare_artifacts(
                session, actor, organization_id, document.baseline_run_id, run.id
            )
            if run is not None
            else None
        )
        diagnostic = (
            diagnostics.artifact_diagnostics(
                session, actor, organization_id, run.id, run=True
            )
            if run is not None
            else None
        )
        results.append(
            SensitivityPointResponse(
                index=point.index,
                value=point.value,
                unit=document.unit,
                scenario_id=scenario.id,
                model_version_id=model.id,
                graph_snapshot_id=graph.id,
                graph_state=_publication_state(graph.state),
                model_state=scenario_response.model_state,
                job_id=job.id if job else None,
                job_state=_job_state(job),
                job_error=job.error_code if job else None,
                solver_status=job.solver_status if job else None,
                run_id=run.id if run else None,
                comparison=comparison,
                diagnostics=diagnostic.report if diagnostic else None,
            )
        )
    return SensitivityStudyResponse(
        id=record.id,
        organization_id=organization_id,
        key=record.key,
        name=document.name,
        reason=document.reason,
        created_by=record.created_by,
        created_at=record.created_at,
        content_hash=record.content_hash,
        source_model_version_id=record.source_model_version_id,
        baseline_run_id=record.baseline_run_id,
        policy_version_id=record.policy_version_id,
        rule_id=document.rule_id,
        unit=document.unit,
        points=results,
    )


def get_study(
    session: Session, actor: User, organization_id: str, identity: str
) -> SensitivityStudyResponse:
    record = _record(session, actor, organization_id, identity)
    return study_view(session, actor, organization_id, record)


def list_studies(
    session: Session, actor: User, organization_id: str, limit: int, offset: int
) -> dict[str, object]:
    service.tenant(session, actor, organization_id)
    records = session.scalars(
        select(SensitivityStudy)
        .where(SensitivityStudy.organization_id == organization_id)
        .order_by(SensitivityStudy.created_at.desc(), SensitivityStudy.id)
        .limit(limit)
        .offset(offset)
    )
    return {
        "items": [
            study_view(session, actor, organization_id, record) for record in records
        ],
        "limit": limit,
        "offset": offset,
    }


def execute_study(
    session: Session,
    actor: User,
    organization_id: str,
    identity: str,
    body: OptimizationJobCreate,
) -> SensitivityStudyResponse:
    record = _record(session, actor, organization_id, identity)
    document = SensitivityStudyDocument.model_validate_json(record.payload)
    if actor.id != record.created_by:
        raise service.ServiceError(403, "Seul le créateur de l’étude peut lancer ses variations")
    for point in document.points:
        model = service.get_model(session, organization_id, point.model_version_id)
        if model.state != "PUBLISHED":
            raise service.ServiceError(
                409, "Publiez explicitement chaque graphe et modèle dérivé avant le calcul"
            )
    for point in document.points:
        service.create_optimization_job(
            session,
            actor,
            organization_id,
            point.model_version_id,
            point.idempotency_key,
            body,
        )
    return study_view(session, actor, organization_id, record)

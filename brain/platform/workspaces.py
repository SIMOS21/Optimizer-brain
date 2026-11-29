"""Append-only, actor-private drafts with compare-and-swap and retry identity."""

from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from brain.kernel.schema import StrictModel
from brain.organization.composition import canonical_json, checksum
from . import service
from .database import database_now, text_byte_length
from .models import User, WorkspaceRevision, new_id
from .workspace_contracts import MathDraft, WorkspaceDocument, WorkspaceResponse, WorkspaceSave


class WorkspacePayload(StrictModel):
    id: str
    organization_id: str
    author_id: str
    key: str
    revision: int
    parent_content_hash: str | None
    title: str
    document: WorkspaceDocument


def authorize(session: Session, user: User, org: str, *, write: bool = False) -> service.Tenant:
    scope = service.tenant(
        session, user, org, roles=("ADMIN", "BUILDER") if write else (), lock=write
    )
    if session.bind is not None and session.bind.dialect.name == "postgresql":
        session.execute(
            text("SELECT set_config('brain.user_id', :actor, true)"), {"actor": user.id}
        )
    return scope


def view(record: WorkspaceRevision) -> WorkspaceResponse:
    if checksum(record.payload) != record.content_hash:
        raise service.ServiceError(409, "WORKSPACE_INTEGRITY_FAILED")
    value = WorkspacePayload.model_validate_json(record.payload)
    if (
        value.id != record.id
        or value.organization_id != record.organization_id
        or value.author_id != record.created_by
        or value.key != record.key
        or value.revision != record.revision
        or value.parent_content_hash != record.parent_content_hash
        or value.document.kind != record.kind
    ):
        raise service.ServiceError(409, "WORKSPACE_INTEGRITY_FAILED")
    return WorkspaceResponse(
        id=record.id,
        organization_id=record.organization_id,
        created_by=record.created_by,
        created_at=record.created_at,
        key=record.key,
        title=value.title,
        revision=record.revision,
        content_hash=record.content_hash,
        parent_content_hash=record.parent_content_hash,
        document=value.document,
    )


def get(session: Session, user: User, org: str, identity: str) -> WorkspaceResponse:
    authorize(session, user, org)
    record = session.scalar(
        select(WorkspaceRevision).where(
            WorkspaceRevision.organization_id == org,
            WorkspaceRevision.created_by == user.id,
            WorkspaceRevision.id == identity,
        )
    )
    if record is None:
        raise service.ServiceError(404, "WORKSPACE_NOT_FOUND")
    return view(record)


def latest(
    session: Session, user: User, org: str, limit: int, offset: int
) -> list[WorkspaceResponse]:
    authorize(session, user, org)
    last = (
        select(WorkspaceRevision.key, func.max(WorkspaceRevision.revision).label("revision"))
        .where(WorkspaceRevision.organization_id == org, WorkspaceRevision.created_by == user.id)
        .group_by(WorkspaceRevision.key)
        .subquery()
    )
    records = session.scalars(
        select(WorkspaceRevision)
        .join(
            last,
            (WorkspaceRevision.key == last.c.key) & (WorkspaceRevision.revision == last.c.revision),
        )
        .where(WorkspaceRevision.organization_id == org, WorkspaceRevision.created_by == user.id)
        .order_by(WorkspaceRevision.created_at.desc(), WorkspaceRevision.id)
        .limit(limit)
        .offset(offset)
    )
    return [view(record) for record in records]


def save(session: Session, user: User, org: str, body: WorkspaceSave) -> WorkspaceResponse:
    scope = authorize(session, user, org, write=True)
    request_hash = checksum(canonical_json(body))
    repeated = session.scalar(
        select(WorkspaceRevision).where(
            WorkspaceRevision.organization_id == org,
            WorkspaceRevision.created_by == user.id,
            WorkspaceRevision.mutation_id == body.mutation_id,
        )
    )
    if repeated is not None:
        if repeated.request_hash != request_hash:
            raise service.ServiceError(409, "WORKSPACE_MUTATION_REUSED")
        return view(repeated)  # Exact original revision, never claim it is the latest.
    previous = session.scalar(
        select(WorkspaceRevision)
        .where(
            WorkspaceRevision.organization_id == org,
            WorkspaceRevision.created_by == user.id,
            WorkspaceRevision.key == body.key,
        )
        .order_by(WorkspaceRevision.revision.desc())
        .limit(1)
    )
    if previous:
        view(previous)
        if (
            previous.revision != body.expected_revision
            or previous.content_hash != body.expected_content_hash
            or previous.kind != body.document.kind
        ):
            raise service.ServiceError(409, "WORKSPACE_STALE_REVISION")
    elif body.expected_revision != 0:
        raise service.ServiceError(409, "WORKSPACE_STALE_REVISION")
    if isinstance(body.document, MathDraft):
        graph = service.get_graph(session, org, body.document.graph_snapshot_id)
        if graph.content_hash != body.document.graph_content_hash:
            raise service.ServiceError(409, "WORKSPACE_GRAPH_CHANGED")
        if previous:
            old = view(previous).document
            if not isinstance(old, MathDraft) or old.graph_snapshot_id != graph.id:
                raise service.ServiceError(409, "WORKSPACE_GRAPH_CHANGED")
    revision = body.expected_revision + 1
    if revision > 256:
        raise service.ServiceError(409, "WORKSPACE_REVISION_LIMIT")
    value = WorkspacePayload(
        id=new_id(),
        organization_id=org,
        author_id=user.id,
        key=body.key,
        title=body.title,
        revision=revision,
        parent_content_hash=body.expected_content_hash,
        document=body.document,
    )
    payload = canonical_json(value)
    if len(payload.encode("utf-8")) > 256 * 1024:
        raise service.ServiceError(413, "WORKSPACE_SIZE_LIMIT")
    used = session.scalar(
        select(
            func.coalesce(func.sum(text_byte_length(session, WorkspaceRevision.payload)), 0)
        ).where(WorkspaceRevision.organization_id == org, WorkspaceRevision.created_by == user.id)
    )
    if int(used or 0) + len(payload.encode("utf-8")) > 10 * 1024 * 1024:
        raise service.ServiceError(409, "WORKSPACE_STORAGE_LIMIT")
    record = WorkspaceRevision(
        id=value.id,
        organization_id=org,
        created_by=user.id,
        key=body.key,
        kind=body.document.kind,
        revision=revision,
        mutation_id=body.mutation_id,
        request_hash=request_hash,
        parent_content_hash=body.expected_content_hash,
        payload=payload,
        content_hash=checksum(payload),
        created_at=database_now(session),
    )
    session.add(record)
    session.flush()
    service.audit(session, scope, "workspace.saved", record.id)
    session.flush()
    return view(record)

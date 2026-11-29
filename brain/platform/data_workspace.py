"""Tenant data catalog and explicit data-to-graph preparation. No solving or export."""

import json
from typing import Annotated, Literal
from pydantic import Field, StringConstraints, field_validator
from sqlalchemy import select, func
from sqlalchemy.orm import Session

from brain.data_catalog.contracts import (
    CsvImport,
    CsvMapping,
    CsvPreview,
    CsvQuality,
    DataEntry,
    Hash,
    ImportedParameter,
    ImportedVariable,
)
from brain.data_catalog.csv_import import CsvImportError, inspect_csv
from brain.kernel.schema import StrictModel, Text
from brain.organization.composition import canonical_json, checksum
from brain.organization.schema import OrganizationModel
from . import service
from .database import text_byte_length
from .models import (
    DataSnapshot,
    GraphDataSnapshot,
    GraphSnapshot,
    ModelVersion,
    ScenarioVersion,
    User,
)
from .schemas import GraphCreate


class DataImportPreview(StrictModel):
    organization_id: str
    source_graph_id: str
    source_graph_hash: Hash
    preview_hash: Hash
    report: CsvPreview


class DataConfirmation(StrictModel):
    confirm_provenance: Literal[True]

    @field_validator("confirm_provenance", mode="before")
    @classmethod
    def boolean_confirmation(cls, value: object) -> Literal[True]:
        if value is not True:
            raise ValueError("Confirmation booléenne explicite requise")
        return True


class DataImportCommit(DataConfirmation):
    request: CsvImport
    expected_preview_hash: Hash


class DataMetadata(StrictModel):
    schema_version: Literal["UMB3.1"] = "UMB3.1"
    classification: Literal["PRIVATE"] = "PRIVATE"
    organization_id: str
    author_id: str
    key: str
    version: str
    source: str
    source_graph_id: str
    source_graph_hash: Hash
    file_hash: Hash
    separator: str
    mapping: CsvMapping
    headers: list[str]
    quality: CsvQuality


class DataDocument(DataMetadata):
    entries: list[DataEntry]


class DataResponse(StrictModel):
    id: str
    organization_id: str
    key: str
    version: str
    created_by: str
    created_at: int
    content_hash: str
    document: DataDocument
    graph_consumers: list[str]
    model_consumers: list[str]


class DataSummary(StrictModel):
    id: str
    organization_id: str
    key: str
    version: str
    created_by: str
    created_at: int
    content_hash: str
    document: DataMetadata
    graph_consumers: list[str]
    model_consumers: list[str]


class DataGraphInput(StrictModel):
    source_graph_id: Annotated[str, StringConstraints(min_length=1, max_length=36)]
    expected_graph_hash: Hash
    data_snapshot_ids: list[Annotated[str, StringConstraints(min_length=1, max_length=36)]] = Field(
        min_length=1, max_length=20
    )
    graph_version: Text
    data_snapshot_label: Text
    source: Text


class DataGraphPreview(StrictModel):
    organization_id: str
    preview_hash: Hash
    document: GraphCreate
    data_snapshot_ids: list[str]
    variables: list[ImportedVariable]
    scope: Literal["DATA_PREPARATION_NOT_SOLVED"] = "DATA_PREPARATION_NOT_SOLVED"


class DataGraphCommit(DataConfirmation):
    request: DataGraphInput
    expected_preview_hash: Hash


def _published_graph(session: Session, org: str, identity: str, expected: str) -> GraphSnapshot:
    graph = service.get_graph(session, org, identity)
    if graph.state != "PUBLISHED" or graph.content_hash != expected:
        raise service.ServiceError(409, "DATA_SOURCE_GRAPH_CHANGED_OR_UNPUBLISHED")
    return graph


def preview_import(session: Session, user: User, org: str, body: CsvImport) -> DataImportPreview:
    service.tenant(session, user, org, roles=("ADMIN", "BUILDER"))
    graph = _published_graph(session, org, body.source_graph_id, body.expected_graph_hash)
    document = GraphCreate.model_validate_json(graph.payload)
    try:
        report = inspect_csv(body, document.graph, document.shared_parameters)
    except CsvImportError as exc:
        raise service.ServiceError(422, str(exc)) from None
    # Bind confirmation to the exact file, mapping, graph, version, actor and tenant.
    fingerprint = checksum(
        canonical_json(
            {
                "request": body.model_dump(mode="json", exclude={"content_base64"}),
                "file_hash": report.file_hash,
                "report": report,
                "organization_id": org,
                "author_id": user.id,
            }
        )
    )
    return DataImportPreview(
        organization_id=org,
        source_graph_id=graph.id,
        source_graph_hash=graph.content_hash,
        preview_hash=fingerprint,
        report=report,
    )


def create_snapshot(session: Session, user: User, org: str, body: DataImportCommit) -> DataResponse:
    scope = service.tenant(session, user, org, roles=("ADMIN", "BUILDER"), lock=True)
    preview = preview_import(session, user, org, body.request)
    if preview.preview_hash != body.expected_preview_hash:
        raise service.ServiceError(409, "DATA_PREVIEW_CHANGED")
    if not preview.report.valid:
        raise service.ServiceError(422, "DATA_IMPORT_HAS_ERRORS")
    entries: list[DataEntry] = []
    for item in preview.report.entries:
        if isinstance(item, ImportedParameter):
            item = item.model_copy(
                update={"parameter": item.parameter.model_copy(update={"approved": True})}
            )
        entries.append(item)
    request = body.request
    document = DataDocument(
        organization_id=org,
        author_id=user.id,
        key=request.key,
        version=request.version,
        source=request.source,
        source_graph_id=preview.source_graph_id,
        source_graph_hash=preview.source_graph_hash,
        file_hash=preview.report.file_hash,
        separator=request.separator,
        mapping=request.mapping,
        headers=preview.report.headers,
        entries=entries,
        quality=preview.report.quality,
    )
    payload = canonical_json(document)
    existing = session.scalar(
        select(DataSnapshot).where(
            DataSnapshot.organization_id == org,
            DataSnapshot.key == request.key,
            DataSnapshot.version == request.version,
        )
    )
    if existing:
        if existing.payload != payload:
            raise service.ServiceError(409, "DATA_VERSION_CONFLICT")
        return snapshot_view(session, org, existing)
    if len(payload.encode("utf-8")) > 1024 * 1024:
        raise service.ServiceError(413, "DATA_SNAPSHOT_SIZE_LIMIT")
    used = session.scalar(
        select(func.coalesce(func.sum(text_byte_length(session, DataSnapshot.payload)), 0)).where(
            DataSnapshot.organization_id == org
        )
    )
    if int(used or 0) + len(payload.encode("utf-8")) > 100 * 1024 * 1024:
        raise service.ServiceError(409, "DATA_STORAGE_LIMIT")
    record = DataSnapshot(
        organization_id=org,
        key=request.key,
        version=request.version,
        source_graph_id=request.source_graph_id,
        payload=payload,
        content_hash=checksum(payload),
        created_by=user.id,
    )
    session.add(record)
    session.flush()
    service.audit(session, scope, "data.imported", record.id)
    session.flush()
    return snapshot_view(session, org, record)


def get_snapshot(session: Session, org: str, identity: str) -> DataSnapshot:
    record = session.scalar(
        select(DataSnapshot).where(DataSnapshot.organization_id == org, DataSnapshot.id == identity)
    )
    if record is None:
        raise service.ServiceError(404, "DATA_NOT_FOUND")
    checked_snapshot(session, org, record)
    return record


def checked_snapshot(session: Session, org: str, record: DataSnapshot) -> DataDocument:
    if record.organization_id != org or checksum(record.payload) != record.content_hash:
        raise service.ServiceError(409, "DATA_INTEGRITY_FAILED")
    document = DataDocument.model_validate_json(record.payload)
    if (
        document.organization_id != org
        or document.author_id != record.created_by
        or document.source_graph_id != record.source_graph_id
        or document.key != record.key
        or document.version != record.version
        or not document.quality.rows
        or document.quality.error_count
        or document.quality.invalid_rows
        or document.quality.errors_truncated
        or document.quality.rows != len(document.entries)
        or document.quality.valid_rows != len(document.entries)
    ):
        raise service.ServiceError(409, "DATA_INTEGRITY_FAILED")
    for entry in document.entries:
        if entry.kind != document.mapping.kind:
            raise service.ServiceError(409, "DATA_INTEGRITY_FAILED")
        if isinstance(entry, ImportedParameter):
            parameter = entry.parameter
            if (
                not parameter.approved
                or parameter.source != document.source
                or parameter.version != document.version
                or parameter.unit != document.mapping.unit
            ):
                raise service.ServiceError(409, "DATA_INTEGRITY_FAILED")
        elif entry.variable.unit != document.mapping.unit:
            raise service.ServiceError(409, "DATA_INTEGRITY_FAILED")
    _published_graph(session, org, document.source_graph_id, document.source_graph_hash)
    return document


def snapshot_view(session: Session, org: str, record: DataSnapshot) -> DataResponse:
    document = checked_snapshot(session, org, record)
    graphs = list(
        session.scalars(
            select(GraphDataSnapshot.graph_snapshot_id)
            .where(
                GraphDataSnapshot.organization_id == org,
                GraphDataSnapshot.data_snapshot_id == record.id,
            )
            .order_by(GraphDataSnapshot.graph_snapshot_id)
        )
    )
    models = (
        list(
            session.scalars(
                select(ModelVersion.id)
                .where(
                    ModelVersion.organization_id == org, ModelVersion.graph_snapshot_id.in_(graphs)
                )
                .order_by(ModelVersion.id)
            )
        )
        if graphs
        else []
    )
    return DataResponse(
        id=record.id,
        organization_id=org,
        key=record.key,
        version=record.version,
        created_by=record.created_by,
        created_at=record.created_at,
        content_hash=record.content_hash,
        document=document,
        graph_consumers=graphs,
        model_consumers=models,
    )


def graph_entries(session: Session, org: str, graph_id: str) -> list[DataEntry]:
    identities = list(
        session.scalars(
            select(GraphDataSnapshot.data_snapshot_id)
            .where(
                GraphDataSnapshot.organization_id == org,
                GraphDataSnapshot.graph_snapshot_id == graph_id,
            )
            .order_by(GraphDataSnapshot.data_snapshot_id)
        )
    )
    entries = [
        e
        for identity in identities
        for e in checked_snapshot(session, org, get_snapshot(session, org, identity)).entries
    ]
    return entries


def snapshot_summary(session: Session, org: str, record: DataSnapshot) -> DataSummary:
    full = snapshot_view(session, org, record)
    return DataSummary.model_validate(
        full.model_dump(mode="python", exclude={"document": {"entries"}})
    )


def validate_model_data(
    session: Session, org: str, graph_id: str, source: OrganizationModel
) -> None:
    """Check declared consumption; never suggest unused parameters affect the objective."""
    variables = {v.id: v for fragment in source.fragments for v in fragment.variables}
    for item in graph_entries(session, org, graph_id):
        if isinstance(item, ImportedVariable):
            if variables.get(item.variable.id) != item.variable:
                raise service.ServiceError(409, "DATA_VARIABLE_DECLARATION_MISMATCH")
        elif source.shared_parameters.get(item.id) != item.parameter:
            raise service.ServiceError(409, "DATA_PARAMETER_DECLARATION_MISMATCH")


def validate_stored_model_data(session: Session, org: str, record: ModelVersion) -> None:
    linked = session.scalar(
        select(GraphDataSnapshot.data_snapshot_id)
        .where(
            GraphDataSnapshot.organization_id == org,
            GraphDataSnapshot.graph_snapshot_id == record.graph_snapshot_id,
        )
        .limit(1)
    )
    if linked is None:
        return  # Legacy artifacts retain their original reconstruction path.
    try:
        source = OrganizationModel.model_validate(json.loads(record.payload)["organization_model"])
        validate_model_data(session, org, record.graph_snapshot_id, source)
    except (KeyError, ValueError) as exc:
        if isinstance(exc, service.ServiceError):
            raise
        raise service.ServiceError(409, "DATA_MODEL_INTEGRITY_FAILED") from None


def preview_graph(session: Session, user: User, org: str, body: DataGraphInput) -> DataGraphPreview:
    scope = service.tenant(session, user, org, roles=("ADMIN", "BUILDER"))
    source = _published_graph(session, org, body.source_graph_id, body.expected_graph_hash)
    if body.graph_version == source.version or len(set(body.data_snapshot_ids)) != len(
        body.data_snapshot_ids
    ):
        raise service.ServiceError(422, "DATA_NEW_GRAPH_VERSION_REQUIRED")
    if session.scalar(
        select(ScenarioVersion.id).where(
            ScenarioVersion.organization_id == org, ScenarioVersion.graph_snapshot_id == source.id
        )
    ):
        raise service.ServiceError(403, "DATA_CONTROLLED_SCENARIO_USE_POLICY")
    # Do not silently discard the lineage of earlier data preparations.
    if graph_entries(session, org, source.id):
        raise service.ServiceError(409, "DATA_USE_ORIGINAL_STRUCTURE_GRAPH")
    raw = json.loads(source.payload)
    seen: set[str] = set()
    variables: list[ImportedVariable] = []
    immutable_models = (
        session.scalar(
            select(ModelVersion.id).where(
                ModelVersion.organization_id == org,
                ModelVersion.graph_snapshot_id == source.id,
                ModelVersion.state == "PUBLISHED",
            )
        )
        is not None
    )
    selected: list[dict[str, str]] = []
    entry_count = variable_count = 0
    for identity in sorted(body.data_snapshot_ids):
        record = get_snapshot(session, org, identity)
        document = checked_snapshot(session, org, record)
        if (
            document.source_graph_id != source.id
            or document.source_graph_hash != source.content_hash
        ):
            raise service.ServiceError(409, "DATA_SOURCE_GRAPH_MISMATCH")
        selected.append({"id": identity, "content_hash": record.content_hash})
        for entry in document.entries:
            entry_count += 1
            variable_count += isinstance(entry, ImportedVariable)
            if entry_count > 5000 or variable_count > 1000:
                raise service.ServiceError(422, "DATA_COMBINED_ROW_LIMIT")
            key = (
                ("variable:" + entry.variable.id)
                if isinstance(entry, ImportedVariable)
                else "parameter:" + entry.id
            )
            if key in seen:
                raise service.ServiceError(422, "DATA_OVERLAPPING_ENTRIES")
            seen.add(key)
            if isinstance(entry, ImportedVariable):
                variables.append(entry)
                continue
            old = raw["shared_parameters"].get(entry.id)
            if old and old["unit"] != entry.parameter.unit:
                raise service.ServiceError(422, "DATA_UNIT_CHANGE_FORBIDDEN")
            if old and immutable_models and old != entry.parameter.model_dump(mode="json"):
                raise service.ServiceError(403, "DATA_PUBLISHED_MODEL_CHANGE_USE_POLICY")
            raw["shared_parameters"][entry.id] = entry.parameter.model_dump(mode="json")
            for resource in raw["graph"]["resources"]:
                if resource["capacity"]["parameter"] == entry.id:
                    resource["capacity_version"] = entry.parameter.version
                    resource["version"] = body.graph_version
                    resource["source"] = body.source
    raw["graph"]["organization"].update(
        version=body.graph_version,
        source=body.source,
        data_snapshot_id=body.data_snapshot_label,
        approved=True,
    )
    graph_document = GraphCreate.model_validate(raw)
    service._validate_graph(session, scope, graph_document)
    fingerprint = checksum(
        canonical_json(
            {
                "organization_id": org,
                "author_id": user.id,
                "request": body,
                "snapshots": selected,
                "document": graph_document,
                "variables": variables,
            }
        )
    )
    return DataGraphPreview(
        organization_id=org,
        preview_hash=fingerprint,
        document=graph_document,
        data_snapshot_ids=sorted(body.data_snapshot_ids),
        variables=variables,
    )


def create_graph(session: Session, user: User, org: str, body: DataGraphCommit) -> GraphSnapshot:
    service.tenant(session, user, org, roles=("ADMIN", "BUILDER"), lock=True)
    preview = preview_graph(session, user, org, body.request)
    if preview.preview_hash != body.expected_preview_hash:
        raise service.ServiceError(409, "DATA_PREVIEW_CHANGED")
    existing = session.scalar(
        select(GraphSnapshot).where(
            GraphSnapshot.organization_id == org,
            GraphSnapshot.key == preview.document.graph.organization.id,
            GraphSnapshot.version == body.request.graph_version,
        )
    )
    if existing:
        linked = list(
            session.scalars(
                select(GraphDataSnapshot.data_snapshot_id)
                .where(
                    GraphDataSnapshot.organization_id == org,
                    GraphDataSnapshot.graph_snapshot_id == existing.id,
                )
                .order_by(GraphDataSnapshot.data_snapshot_id)
            )
        )
        if linked != preview.data_snapshot_ids:
            raise service.ServiceError(409, "DATA_GRAPH_BINDING_CONFLICT")
    graph = service.create_graph(session, user, org, preview.document)
    if not existing:
        session.add_all(
            GraphDataSnapshot(
                organization_id=org, graph_snapshot_id=graph.id, data_snapshot_id=identity
            )
            for identity in preview.data_snapshot_ids
        )
        session.flush()
    return graph

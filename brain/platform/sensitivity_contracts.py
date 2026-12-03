"""Strict, persisted contracts for governed sensitivity studies."""

from typing import Annotated, Literal

from pydantic import Field

from brain.constraint_diagnostics import DiagnosticsReport
from brain.kernel.numbers import Number
from brain.kernel.schema import Identifier, StrictModel, Text
from brain.scenario_comparison import ComparisonReport
from brain.solvers.contracts import SolveSettings
from .change_contracts import Hash


class SensitivityStudyCreate(StrictModel):
    key: Identifier
    name: Text
    reason: Text
    source_model_version_id: str
    expected_source_content_hash: Hash
    baseline_run_id: str
    policy_version_id: str
    expected_policy_content_hash: Hash
    rule_id: Identifier
    values: Annotated[list[Number], Field(min_length=2, max_length=20)]


class SensitivityStudyExecute(StrictModel):
    settings: SolveSettings = Field(default_factory=SolveSettings)


class SensitivityPointDocument(StrictModel):
    index: int
    value: str
    scenario_id: str
    model_version_id: str
    graph_snapshot_id: str
    preview_hash: Hash
    idempotency_key: str


class SensitivityStudyDocument(StrictModel):
    schema_version: Literal["5C.1"] = "5C.1"
    id: str
    organization_id: str
    key: str
    name: str
    reason: str
    author_id: str
    source_model_version_id: str
    source_content_hash: str
    baseline_run_id: str
    policy_version_id: str
    policy_content_hash: str
    rule_id: str
    unit: str
    values: list[str]
    points: list[SensitivityPointDocument]


class SensitivityPointResponse(StrictModel):
    index: int
    value: str
    unit: str
    scenario_id: str
    model_version_id: str
    graph_snapshot_id: str
    graph_state: Literal["DRAFT", "PUBLISHED"]
    model_state: Literal["DRAFT", "PUBLISHED"]
    job_id: str | None
    job_state: Literal["QUEUED", "RUNNING", "SUCCEEDED", "FAILED", "CANCELLED"] | None
    job_error: str | None
    solver_status: str | None
    run_id: str | None
    comparison: ComparisonReport | None
    diagnostics: DiagnosticsReport | None


class SensitivityStudyResponse(StrictModel):
    id: str
    organization_id: str
    key: str
    name: str
    reason: str
    created_by: str
    created_at: int
    content_hash: Hash
    source_model_version_id: str
    baseline_run_id: str
    policy_version_id: str
    rule_id: str
    unit: str
    points: list[SensitivityPointResponse]

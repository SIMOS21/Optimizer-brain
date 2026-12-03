"""Versioned proposal contracts. No model document or administrative action is accepted."""

from typing import Literal
from pydantic import Field, field_validator
from brain.kernel.schema import Constraint, StrictModel
from brain.constraint_diagnostics.contracts import Finding


class FormulationInput(StrictModel):
    model_version_id: str = Field(min_length=1, max_length=100)
    expected_content_hash: str = Field(pattern=r"^[a-f0-9]{64}$")
    message: str = Field(min_length=1, max_length=1200)


class FormulationGenerate(FormulationInput):
    context_hash: str = Field(pattern=r"^[a-f0-9]{64}$")
    consent_to_external_processing: Literal[True]
    public_text_confirmed: Literal[True]

    @field_validator("consent_to_external_processing", "public_text_confirmed", mode="before")
    @classmethod
    def explicit_consent(cls, value: object) -> object:
        if value is not True:
            raise ValueError("Confirmation booléenne explicite requise")
        return value


class CatalogTarget(StrictModel):
    alias: str
    kind: Literal["VARIABLE", "RESOURCE"]
    identifier: str
    unit: str
    domain: str
    department_alias: str
    department_id: str
    owner_available: bool


class LiteralEvidence(StrictModel):
    alias: str
    value: str
    unit: str | None
    start: int
    end: int


class FormulationPreview(StrictModel):
    schema_version: Literal["7B.1"] = "7B.1"
    organization_id: str
    source: FormulationInput
    model_version: str
    context_hash: str
    enabled: bool
    availability: Literal["READY", "DISABLED", "NOT_AUTHORIZED", "MISSING_API_KEY"]
    provider_model: str
    catalog: tuple[CatalogTarget, ...]
    literals: tuple[LiteralEvidence, ...]
    operators: tuple[Literal["<=", ">=", "=="], ...]
    clarifications: tuple[str, ...]
    outbound_json: str
    can_create_draft: Literal[False] = False
    disclosure: str = (
        "Le message affiché et le catalogue minimal ci-dessous seront envoyés à NVIDIA. "
        "Uniquement des données publiques ou synthétiques autorisées ; aucun secret ou document privé. "
        "L’historique de conversation n’est pas envoyé."
    )


class ProposalSelection(StrictModel):
    schema_version: Literal["7B.1"]
    operation: Literal["ADD_HARD_BOUND", "ADD_HARD_RESOURCE_LIMIT", "CLARIFY"]
    target_alias: str | None
    department_alias: str | None
    operator: Literal["<=", ">=", "=="] | None
    number_alias: str | None
    missing_information: tuple[Literal["TARGET", "BOUND", "UNIT", "SENSE", "SCOPE"], ...] = ()


class ParameterEvidence(StrictModel):
    identifier: str
    value: str
    unit: str
    source: str
    version: str


class ConstraintProposal(StrictModel):
    schema_version: Literal["7B.1"] = "7B.1"
    operation: Literal["ADD_HARD_BOUND", "ADD_HARD_RESOURCE_LIMIT"]
    model_version_id: str
    model_version: str
    source_content_hash: str
    source_ir_hash: str
    data_snapshot_id: str
    owner_department: str
    requested_by: str
    constraint: Constraint
    variable_ids: list[str]
    parameters: list[ParameterEvidence]
    literal: LiteralEvidence | None
    proposal_hash: str
    state: Literal["PROPOSED_READ_ONLY"] = "PROPOSED_READ_ONLY"

    @field_validator("constraint")
    @classmethod
    def unapproved(cls, value: Constraint) -> Constraint:
        if value.approved:
            raise ValueError("Une proposition n’est pas approuvée")
        return value


class ProposalCheck(StrictModel):
    code: str
    passed: bool
    message: str


class FormulationResult(StrictModel):
    schema_version: Literal["7B.1"] = "7B.1"
    organization_id: str
    model_version_id: str
    context_hash: str
    status: Literal["PROPOSAL", "CLARIFICATION_REQUIRED", "REJECTED"]
    provider_model: str
    proposal: ConstraintProposal | None = None
    expression: str | None = None
    before: Constraint | None = None
    checks: tuple[ProposalCheck, ...] = ()
    clarifications: tuple[str, ...] = ()
    static_conclusion: Literal["CONTRADICTION_PROVEN", "NO_CONCLUSION", "NOT_ANALYZED"] = (
        "NOT_ANALYZED"
    )
    findings: tuple[Finding, ...] = ()
    can_create_draft: Literal[False] = False
    approval_gate: Literal["OWNER_APPROVAL_WORKFLOW_MISSING"] = "OWNER_APPROVAL_WORKFLOW_MISSING"
    impact: Literal["UNKNOWN_NO_SOLVE"] = "UNKNOWN_NO_SOLVE"
    warnings: tuple[str, ...] = (
        "Proposition non approuvée : son interprétation métier reste à confirmer.",
        "Le workflow existant ne recueille pas l’accord des propriétaires pour de nouvelles contraintes ; aucun DRAFT créé.",
        "L’absence de contradiction détectée ne prouve ni faisabilité, ni optimalité, ni gain.",
    )


class DraftApprovalRequest(StrictModel):
    proposal: ConstraintProposal


class DraftApprovalResponse(StrictModel):
    proposal_hash: str
    owner_user_id: str
    approved: Literal[True]


class DraftCreationResponse(StrictModel):
    proposal_hash: str
    model_version_id: str
    model_state: Literal["DRAFT"]
    published: Literal[False] = False

"""Opt-in metadata projection only: no transport, logger, raw text or persistence."""

from typing import Literal
from pydantic import Field
from brain.kernel.schema import StrictModel
from .contracts import FormulationPreview, FormulationResult, ProposalSelection

RefusalCode = Literal[
    "AMBIGUOUS_SELECTION",
    "UNKNOWN_REFERENCE",
    "DEPARTMENT_NOT_ALLOWED",
    "OWNER_AUTHORITY_UNAVAILABLE",
    "SENSE_NOT_SUPPORTED_BY_REQUEST",
    "UNIT_MISMATCH",
    "CAPACITY_OVERRIDE_FORBIDDEN",
    "OPERATION_NOT_ALLOWED",
    "CAPACITY_NOT_REQUESTED",
    "UNSUPPORTED_RESOURCE",
    "KERNEL_VALIDATION_FAILED",
    "APPROVAL_GATE_INVALID",
]
REFUSAL_CODES: tuple[RefusalCode, ...] = (
    "AMBIGUOUS_SELECTION",
    "UNKNOWN_REFERENCE",
    "DEPARTMENT_NOT_ALLOWED",
    "OWNER_AUTHORITY_UNAVAILABLE",
    "SENSE_NOT_SUPPORTED_BY_REQUEST",
    "UNIT_MISMATCH",
    "CAPACITY_OVERRIDE_FORBIDDEN",
    "OPERATION_NOT_ALLOWED",
    "CAPACITY_NOT_REQUESTED",
    "UNSUPPORTED_RESOURCE",
    "KERNEL_VALIDATION_FAILED",
    "APPROVAL_GATE_INVALID",
)
AliasField = Literal["target_alias", "department_alias", "number_alias"]


class FormulationObservation(StrictModel):
    schema_version: Literal["7B.observation.1"] = "7B.observation.1"
    provider_http: int | None = Field(ge=100, le=599)
    api_http: int | None = Field(ge=100, le=599)
    provider_duration_ms: float | None = Field(ge=0)
    schema_7b1_valid: bool | None
    operation: Literal["ADD_HARD_BOUND", "ADD_HARD_RESOURCE_LIMIT", "CLARIFY"] | None
    target_alias: str | None = Field(pattern=r"^[vr][0-9]{1,6}$")
    department_alias: str | None = Field(pattern=r"^d[0-9]{1,6}$")
    operator: Literal["<=", ">=", "=="] | None
    number_alias: str | None = Field(pattern=r"^n[0-9]{1,6}$")
    unrecognized_alias_fields: tuple[AliasField, ...]
    result_status: Literal["PROPOSAL", "REJECTED", "CLARIFICATION_REQUIRED"] | None
    refused_checks: tuple[RefusalCode, ...]
    unrecognized_check_count: int = Field(ge=0)


def observe(
    preview: FormulationPreview,
    *,
    selection: ProposalSelection | None,
    result: FormulationResult | None,
    provider_http: int | None = None,
    api_http: int | None = None,
    provider_duration_ms: float | None = None,
    schema_rejected: bool = False,
) -> FormulationObservation:
    """Project validated objects into a closed metadata allowlist.

    Pass selection=None and schema_rejected=True after an actual schema rejection.
    Leave schema_rejected=False before parsing: conformity is unknown, not false.
    Pass result=None before evaluation.
    HTTP and duration must be observed at their respective boundaries, never
    inferred from an API status. Unknown aliases/codes are counted, not echoed.
    This function neither authorizes nor executes an inference and writes nothing.
    """
    if selection is not None:
        if schema_rejected:
            raise ValueError("Contradictory schema observation")
        selection = ProposalSelection.model_validate_json(selection.model_dump_json())
    if result is not None:
        result = FormulationResult.model_validate_json(result.model_dump_json())
        if (
            result.organization_id,
            result.model_version_id,
            result.context_hash,
            result.provider_model,
        ) != (
            preview.organization_id,
            preview.source.model_version_id,
            preview.context_hash,
            preview.provider_model,
        ):
            raise ValueError("Observation context mismatch")
    fields: dict[str, str | None] = {}
    unknown: list[AliasField] = []
    catalogs: tuple[tuple[AliasField, set[str]], ...] = (
        ("target_alias", {t.alias for t in preview.catalog}),
        ("department_alias", {t.department_alias for t in preview.catalog}),
        ("number_alias", {n.alias for n in preview.literals}),
    )
    for name, allowed in catalogs:
        value = getattr(selection, name) if selection else None
        fields[name] = value if value in allowed else None
        if value is not None and value not in allowed:
            unknown.append(name)
    refused = tuple(c.code for c in result.checks if not c.passed) if result else ()
    return FormulationObservation.model_validate(
        {
            "provider_http": provider_http,
            "api_http": api_http,
            "provider_duration_ms": provider_duration_ms,
            "schema_7b1_valid": True
            if selection is not None
            else False
            if schema_rejected
            else None,
            "operation": selection.operation if selection else None,
            **fields,
            "operator": selection.operator if selection else None,
            "unrecognized_alias_fields": tuple(unknown),
            "result_status": result.status if result else None,
            "refused_checks": tuple(c for c in refused if c in REFUSAL_CODES),
            "unrecognized_check_count": sum(c not in REFUSAL_CODES for c in refused),
        }
    )

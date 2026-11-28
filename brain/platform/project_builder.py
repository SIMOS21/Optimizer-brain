"""Read-only structural validation; variable preparations are never stored as models."""

from fractions import Fraction
from typing import Literal
from pydantic import Field
from sqlalchemy.orm import Session
from brain.kernel.schema import StrictModel, Text, Variable, ParameterRef
from brain.kernel.units import Unit, parse_unit
from brain.organization.composition import checksum
from . import service
from .models import User
from .schemas import GraphCreate


class PreparationError(service.ServiceError):
    def __init__(self, code: str):
        self.code = code
        super().__init__(422, code)


class PreparedVariable(StrictModel):
    name: Text
    variable: Variable


class ProjectValidationInput(StrictModel):
    document: GraphCreate
    variables: list[PreparedVariable] = Field(default_factory=list, max_length=1000)


class ProjectValidation(StrictModel):
    organization_id: str
    document_hash: str
    document: GraphCreate
    validation_scope: Literal["STRUCTURE_AND_VARIABLE_PREPARATION"] = (
        "STRUCTURE_AND_VARIABLE_PREPARATION"
    )
    variable_persistence: Literal["LOCAL_ONLY"] = "LOCAL_ONLY"
    resource_status: Literal["UNMODELED"] = "UNMODELED"
    variables: list[PreparedVariable]


def validate_project(
    session: Session, actor: User, org: str, body: ProjectValidationInput
) -> ProjectValidation:
    scope = service.tenant(session, actor, org, roles=("ADMIN", "BUILDER"))
    # Exactly the same structural/reference/unit/provenance gate as POST /graphs.
    service._validate_graph(session, scope, body.document)
    departments = {d.id for d in body.document.graph.departments}
    seen: set[str] = set()
    for item in body.variables:
        v = item.variable
        if v.id in seen or v.department not in departments:
            raise PreparationError("UMB_VARIABLE_REFERENCE")
        seen.add(v.id)
        if v.indices or isinstance(v.lb, ParameterRef) or isinstance(v.ub, ParameterRef):
            raise PreparationError("UMB_SCALAR_BOUNDS_ONLY")
        low = Fraction(v.lb) if v.lb is not None else None
        high = Fraction(v.ub) if v.ub is not None else None
        if low is not None and high is not None and low > high:
            raise PreparationError("UMB_VARIABLE_BOUNDS")
        if v.type != "CONTINUOUS" and any(
            b is not None and b.denominator != 1 for b in (low, high)
        ):
            raise PreparationError("UMB_INTEGER_BOUNDS")
        if v.type == "BINARY" and (
            low is None or high is None or low < 0 or high > 1 or parse_unit(v.unit) != Unit(())
        ):
            raise PreparationError("UMB_BINARY_DOMAIN")
    canonical = service.graph_document(body.document.graph, body.document.shared_parameters)
    return ProjectValidation(
        organization_id=org,
        document_hash=checksum(canonical),
        document=GraphCreate.model_validate_json(canonical),
        variables=body.variables,
    )

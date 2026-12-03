"""Exact epsilon-constraint exploration and Pareto filtering for the local solver."""

from copy import deepcopy
from decimal import Decimal
from fractions import Fraction
from typing import Annotated, Literal

from pydantic import Field, model_validator

from .kernel.numbers import Number
from .kernel.schema import Identifier, ModelDSL, StrictModel
from .solvers.contracts import SolveSettings
from .solvers.orchestrator import SolverOrchestrator

MAX_TOTAL_SOLVE_SECONDS = 120.0


class EpsilonExploreRequest(StrictModel):
    model: ModelDSL
    primary_objective_id: Identifier
    constrained_objective_id: Identifier
    epsilon_values: Annotated[list[Number], Field(min_length=2, max_length=50)]
    settings: SolveSettings = Field(default_factory=SolveSettings)

    @model_validator(mode="after")
    def validate_total_solve_budget(self) -> "EpsilonExploreRequest":
        total_budget = len(self.epsilon_values) * self.settings.time_limit_seconds
        if total_budget > MAX_TOTAL_SOLVE_SECONDS:
            raise ValueError(
                "Budget total de résolution epsilon dépassé "
                f"({MAX_TOTAL_SOLVE_SECONDS:g} secondes maximum)"
            )
        return self


class MultiobjectivePoint(StrictModel):
    epsilon: str
    status: str
    public_status: str
    verified_plan: bool
    decisions: dict[str, str] | None
    primary_objective_id: str
    primary_objective_value: str | None
    constrained_objective_id: str
    constrained_objective_value: str | None
    pareto: Literal["UNCOMPARABLE", "PARETO", "DOMINATED"]
    run_id: str
    warnings: tuple[str, ...]


class EpsilonExploreResponse(StrictModel):
    primary_objective_id: str
    constrained_objective_id: str
    primary_sense: Literal["MAX", "MIN"]
    constrained_sense: Literal["MAX", "MIN"]
    points: tuple[MultiobjectivePoint, ...]
    pareto_points: tuple[int, ...]


def _objective_value(result: object, objective_id: str) -> str | None:
    validation = getattr(result, "validation_report", None)
    if validation is None:
        return None
    plan = getattr(validation, "plan", None)
    if plan is None:
        return None
    for objective in getattr(plan, "objectives", ()) or ():
        if objective.id == objective_id:
            return str(objective.value)
    return None


def _objective_better(left: Fraction, right: Fraction, sense: Literal["MAX", "MIN"]) -> bool:
    return left >= right if sense == "MAX" else left <= right


def explore(request: EpsilonExploreRequest) -> EpsilonExploreResponse:
    model_document = request.model.model_dump(mode="json")
    objectives = model_document.get("objectives")
    if not isinstance(objectives, list):
        raise ValueError("Objectifs absents")
    primary = next(
        (
            objective
            for objective in objectives
            if objective.get("id") == request.primary_objective_id
        ),
        None,
    )
    constrained = next(
        (
            objective
            for objective in objectives
            if objective.get("id") == request.constrained_objective_id
        ),
        None,
    )
    if primary is None or constrained is None:
        raise ValueError("Identifiant d'objectif inconnu")
    if request.primary_objective_id == request.constrained_objective_id:
        raise ValueError("Les deux objectifs doivent être distincts")
    if len(set(request.epsilon_values)) != len(request.epsilon_values):
        raise ValueError("Les valeurs epsilon doivent être distinctes")

    primary_sense = primary["sense"]
    constrained_sense = constrained["sense"]
    points: list[MultiobjectivePoint] = []
    exact_values: dict[int, tuple[Fraction, Fraction] | None] = {}
    orchestrator = SolverOrchestrator()
    for index, epsilon in enumerate(request.epsilon_values):
        model = deepcopy(model_document)
        model["constraints"] = list(model.get("constraints", []))
        model["constraints"].append(
            {
                "id": f"epsilon_{constrained['id']}_{index}",
                "owner_department": constrained["owner_department"],
                "kind": "HARD",
                "terms": [
                    {
                        "variable": term["variable"],
                        "coefficient": term["coefficient"],
                        "coefficient_unit": term["coefficient_unit"],
                    }
                    for term in constrained["terms"]
                ],
                "operator": ">=" if constrained_sense == "MAX" else "<=",
                "rhs": str(epsilon),
                "unit": constrained["unit"],
                "source": "epsilon_constraint_exploration",
                "approved": True,
                "version": "1",
            }
        )
        result = orchestrator.run(model, request.settings)
        primary_value = _objective_value(result, request.primary_objective_id)
        constrained_value = _objective_value(result, request.constrained_objective_id)
        verified = bool(
            result.validation_report is not None
            and result.validation_report.valid
            and result.status in ("OPTIMAL", "FEASIBLE")
        )
        exact_pair = None
        if verified and primary_value is not None and constrained_value is not None:
            exact_pair = (Fraction(primary_value), Fraction(constrained_value))
            exact_values[index] = exact_pair
        else:
            exact_values[index] = None
        decisions = (
            {key: str(value) for key, value in dict(result.decision_values).items()}
            if result.decision_values is not None
            else None
        )
        points.append(
            MultiobjectivePoint(
                epsilon=str(Decimal(str(epsilon))),
                status=result.status,
                public_status=result.public_status,
                verified_plan=verified,
                decisions=decisions,
                primary_objective_id=request.primary_objective_id,
                primary_objective_value=primary_value,
                constrained_objective_id=request.constrained_objective_id,
                constrained_objective_value=constrained_value,
                pareto="UNCOMPARABLE",
                run_id=result.run_id,
                warnings=result.warnings,
            )
        )

    comparable = [(index, pair) for index, pair in exact_values.items() if pair is not None]
    pareto_indexes: list[int] = []
    for index, pair in comparable:
        dominated = False
        for other_index, other in comparable:
            if index == other_index:
                continue
            no_worse_primary = _objective_better(other[0], pair[0], primary_sense)
            no_worse_constrained = _objective_better(other[1], pair[1], constrained_sense)
            strictly_better = (
                (primary_sense == "MAX" and other[0] > pair[0])
                or (primary_sense == "MIN" and other[0] < pair[0])
                or (constrained_sense == "MAX" and other[1] > pair[1])
                or (constrained_sense == "MIN" and other[1] < pair[1])
            )
            if no_worse_primary and no_worse_constrained and strictly_better:
                dominated = True
                break
        if not dominated:
            pareto_indexes.append(index)
            points[index] = points[index].model_copy(update={"pareto": "PARETO"})
        else:
            points[index] = points[index].model_copy(update={"pareto": "DOMINATED"})

    return EpsilonExploreResponse(
        primary_objective_id=request.primary_objective_id,
        constrained_objective_id=request.constrained_objective_id,
        primary_sense=primary_sense,
        constrained_sense=constrained_sense,
        points=tuple(points),
        pareto_points=tuple(pareto_indexes),
    )

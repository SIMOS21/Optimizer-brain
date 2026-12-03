"""OR-Tools CP-SAT adapter for exact integer/binary linear models."""

from fractions import Fraction
from math import gcd
from typing import Any

from ortools.sat.python import cp_model

from .contracts import (
    Option,
    RawSolveResult,
    SolveSettings,
    SolverCapabilities,
    SupportReport,
)
from brain.kernel.ir import OptimizationIR


def _lcm(a: int, b: int) -> int:
    return abs(a * b) // gcd(a, b)


def _scale(values: list[Fraction]) -> tuple[int, list[int]]:
    scale = 1
    for value in values:
        scale = _lcm(scale, value.denominator)
        if scale > 1_000_000_000_000:
            raise ValueError("Échelle rationnelle incompatible avec CP-SAT")
    scaled = [int(value * scale) for value in values]
    if any(abs(value) > 2_000_000_000_000_000_000 for value in scaled):
        raise ValueError("Coefficient ou borne hors limites CP-SAT")
    return scale, scaled


class CpSatAdapter:
    def get_capabilities(self) -> SolverCapabilities:
        return SolverCapabilities(
            name="cp-sat",
            solver_version=getattr(cp_model, "__version__", None),
            interface_name="ortools.sat.python.cp_model",
            interface_version="9",
            domains=("BINARY", "INTEGER"),
            operators=("==", "<=", ">="),
            senses=("MAX", "MIN"),
            multiple_objectives=False,
        )

    def supports(self, model: OptimizationIR) -> SupportReport:
        if any(variable.domain not in ("BINARY", "INTEGER") for variable in model.variables):
            return SupportReport(False, ("CP-SAT ne prend pas en charge les variables continues",))
        if any(
            variable.domain == "INTEGER" and (variable.lb is None or variable.ub is None)
            for variable in model.variables
        ):
            return SupportReport(
                False, ("CP-SAT exige des bornes finies pour les variables entières",)
            )
        if any(
            bound is not None and bound.denominator != 1
            for variable in model.variables
            for bound in (variable.lb, variable.ub)
        ):
            return SupportReport(False, ("CP-SAT exige des bornes entières exactes",))
        if len(model.objectives) != 1:
            return SupportReport(False, ("CP-SAT prend une tranche à un objectif",))
        try:
            values: list[Fraction] = []
            for constraint in model.constraints:
                values.append(constraint.rhs)
                values.extend(term.coefficient for term in constraint.terms)
            for objective in model.objectives:
                values.extend(term.coefficient for term in objective.terms)
            _scale(values)
            return SupportReport(True)
        except (ValueError, OverflowError) as exc:
            return SupportReport(False, (str(exc),))

    def solve(self, model: OptimizationIR, settings: SolveSettings) -> RawSolveResult:
        support = self.supports(model)
        if not support.supported:
            raise ValueError("; ".join(support.issues))
        values: list[Fraction] = []
        for constraint in model.constraints:
            values.append(constraint.rhs)
            values.extend(term.coefficient for term in constraint.terms)
        for objective in model.objectives:
            values.extend(term.coefficient for term in objective.terms)
        scale, _ = _scale(values)

        def integer(value: Fraction) -> int:
            return int(value * scale)

        native = cp_model.CpModel()
        variables: dict[str, Any] = {}
        for variable in model.variables:
            lower = int(variable.lb) if variable.lb is not None else -2_000_000_000
            upper = int(variable.ub) if variable.ub is not None else 2_000_000_000
            if variable.domain == "BINARY":
                lower = max(lower, 0)
                upper = min(upper, 1)
            variables[variable.id] = native.new_int_var(lower, upper, variable.id)

        for constraint in model.constraints:
            terms = [
                integer(term.coefficient) * variables[term.variable] for term in constraint.terms
            ]
            expression = sum(terms, 0)
            rhs = integer(constraint.rhs)
            if constraint.operator == "<=":
                native.add(expression <= rhs)
            elif constraint.operator == ">=":
                native.add(expression >= rhs)
            else:
                native.add(expression == rhs)

        objective = model.objectives[0]
        objective_expression = sum(
            (integer(term.coefficient) * variables[term.variable] for term in objective.terms),
            0,
        )
        if objective.sense == "MAX":
            native.maximize(objective_expression)
        else:
            native.minimize(objective_expression)

        solver = cp_model.CpSolver()
        solver.parameters.max_time_in_seconds = settings.time_limit_seconds
        solver.parameters.num_search_workers = 1
        status_code = solver.solve(native)
        statuses = {
            cp_model.OPTIMAL: ("optimal", "optimal"),
            cp_model.FEASIBLE: ("feasible", "feasible"),
            cp_model.INFEASIBLE: ("infeasible", "infeasible"),
            cp_model.UNKNOWN: ("unknown", "unknown"),
            cp_model.MODEL_INVALID: ("error", "model_invalid"),
        }
        termination, reason = statuses.get(status_code, ("unknown", "unknown"))

        decisions = None
        if status_code in (cp_model.OPTIMAL, cp_model.FEASIBLE):
            decisions = tuple(
                (variable.id, float(solver.value(variables[variable.id])))
                for variable in model.variables
            )

        objective_fraction = None
        if decisions is not None:
            candidate = dict(decisions)
            objective_fraction = sum(
                (
                    term.coefficient * Fraction(str(candidate[term.variable]))
                    for term in objective.terms
                ),
                Fraction(0),
            )

        objective_native = float(objective_fraction) if objective_fraction is not None else None
        bound_native = (
            float(solver.best_objective_bound) / scale
            if status_code
            in (
                cp_model.OPTIMAL,
                cp_model.FEASIBLE,
            )
            else None
        )
        options: tuple[tuple[str, Option], ...] = (
            ("time_limit", settings.time_limit_seconds),
            ("num_search_workers", 1),
            ("scale", scale),
        )
        return RawSolveResult(
            status_code=int(status_code),
            message=solver.response_stats(),
            termination_reason=termination,
            decisions=decisions,
            objective=objective_native,
            best_bound=bound_native,
            relative_gap=None,
            options=options,
        )

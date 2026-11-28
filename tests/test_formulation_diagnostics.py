"""Offline hypotheses, never a reconstruction of the lost hosted selection."""

import ast
from dataclasses import replace
import inspect
import json
from typing import get_args
import pytest
from pydantic import ValidationError
from brain.constraint_assistant import engine
from brain.constraint_assistant.contracts import ProposalCheck
from brain.constraint_assistant.observation import REFUSAL_CODES, RefusalCode, observe
from brain.kernel.compiler import ModelCompilationError
from brain.kernel.ir import CompilationIssue
from brain.organization.composition import canonical_json
from tests.test_constraint_assistant import setup, selection


@pytest.fixture(autouse=True)
def no_external_actions(monkeypatch):
    def forbidden(*a, **kw):
        raise AssertionError("No NVIDIA, network or automatic solve in diagnostics")

    for path in (
        "brain.llm_gateway.provider.NvidiaProvider.complete",
        "socket.create_connection",
        "brain.solvers.highs.milp",
        "brain.optimizer.milp",
    ):
        monkeypatch.setattr(path, forbidden)


def test_exact_factory_catalog_and_selection_are_deterministic():
    c, p = setup()
    assert [(t.alias, t.identifier, t.department_alias, t.unit) for t in p.catalog] == [
        ("v0", "qty_A", "d3", "unit"),
        ("v1", "qty_B", "d3", "unit"),
        ("r0", "finance_resource", "d0", "EUR"),
        ("r1", "logistics_resource", "d1", "unit"),
        ("r2", "production_resource", "d2", "hour"),
    ]
    assert [(n.alias, n.value, n.unit) for n in p.literals] == [("n0", "30", "unit")]
    assert p.operators == ("<=",) and not p.clarifications
    assert setup()[1].outbound_json == p.outbound_json
    before = c.to_dict()
    results = [engine.evaluate(c, p, selection(p), "synthetic") for _ in range(3)]
    assert results[0] == results[1] == results[2]
    assert results[0].status == "PROPOSAL" and not results[0].can_create_draft
    assert results[0].expression == "1 × qty_A <= 30 [unit]"
    assert c.to_dict() == before


CASES = (
    ({"target_alias": "v999"}, "UNKNOWN_REFERENCE"),
    ({"target_alias": "r0"}, "DEPARTMENT_NOT_ALLOWED"),
    ({"target_alias": "r0", "department_alias": "d0"}, "UNKNOWN_REFERENCE"),
    ({"department_alias": "d0"}, "DEPARTMENT_NOT_ALLOWED"),
    ({"missing_information": ("UNIT",)}, "AMBIGUOUS_SELECTION"),
    ({"operator": ">="}, "SENSE_NOT_SUPPORTED_BY_REQUEST"),
    (
        {
            "operation": "ADD_HARD_RESOURCE_LIMIT",
            "target_alias": "r1",
            "department_alias": "d1",
            "number_alias": None,
        },
        "CAPACITY_OVERRIDE_FORBIDDEN",
    ),
)


@pytest.mark.parametrize("change,code", CASES)
def test_hypothetical_factory_selections_refuse_deterministically(change, code):
    c, p = setup()
    s = selection(p).model_copy(update=change)
    a = engine.evaluate(c, p, s, "synthetic")
    b = engine.evaluate(c, p, s, "synthetic")
    assert a == b and a.status == "REJECTED" and a.checks[0].code == code
    observed = observe(p, selection=s, result=a)
    assert observed.refused_checks == (code,)
    assert observed.provider_http is None and observed.provider_duration_ms is None


def test_prompt_example_is_not_a_valid_factory_department_selection():
    # A demonstrated counterexample, NOT the previous NVIDIA response.
    c, p = setup()
    example = engine.SYSTEM_PROMPT.split("exact keys: ", 1)[1].split(". ", 1)[0]
    selected = engine.parse_selection(example)
    assert selected.target_alias == "v0" and selected.department_alias == "d0"
    assert engine.evaluate(c, p, selected, "synthetic").checks[0].code == "DEPARTMENT_NOT_ALLOWED"


def test_owner_and_unit_guards_remain_closed():
    c, p = setup()
    p = p.model_copy(
        update={
            "catalog": tuple(t.model_copy(update={"owner_available": False}) for t in p.catalog)
        }
    )
    assert (
        engine.evaluate(c, p, selection(p), "actor").checks[0].code == "OWNER_AUTHORITY_UNAVAILABLE"
    )
    c, p = setup("qty_A ne doit pas dépasser 30 EUR.")
    assert engine.evaluate(c, p, selection(p), "actor").checks[0].code == "UNIT_MISMATCH"


@pytest.mark.parametrize("change", [{"number_alias": None}, {"number_alias": "n999"}])
def test_numeric_alias_absence_or_unknown_requires_clarification(change):
    c, p = setup()
    r = engine.evaluate(c, p, selection(p).model_copy(update=change), "actor")
    assert r.status == "CLARIFICATION_REQUIRED" and r.proposal is None


def test_ambiguous_clarification_cannot_hide_a_constraint():
    c, p = setup()
    s = selection(p).model_copy(update={"operation": "CLARIFY"})
    assert engine.evaluate(c, p, s, "actor").checks[0].code == "AMBIGUOUS_SELECTION"


@pytest.mark.parametrize(
    "change",
    [{"target_alias": "v0", "department_alias": "d3"}, {"operator": ">="}, {"number_alias": "n0"}],
)
def test_resource_operation_restrictions(change):
    c, p = setup("La ressource logistique ne doit pas dépasser sa capacité disponible.")
    s = selection(p, "logistics_resource", kind="ADD_HARD_RESOURCE_LIMIT").model_copy(update=change)
    assert engine.evaluate(c, p, s, "actor").checks[0].code == "OPERATION_NOT_ALLOWED"


def test_defensive_resource_guards_with_inconsistent_internal_inputs():
    c, p = setup("La ressource logistique ne doit pas dépasser sa capacité disponible.")
    s = selection(p, "logistics_resource", kind="ADD_HARD_RESOURCE_LIMIT")
    # These internal fault injections are unreachable with a valid normal preview/composition.
    bad = p.model_copy(
        update={
            "source": p.source.model_copy(update={"message": "La ressource logistique au plus"})
        }
    )
    assert engine.evaluate(c, bad, s, "actor").checks[0].code == "CAPACITY_NOT_REQUESTED"
    model = c.model.model_dump(mode="json")
    resource = next(r for r in c.source.graph.resources if r.id == "logistics_resource")
    row = next(r for r in model["constraints"] if r["id"] == resource.constraint_id)
    row["rhs"] = "55"
    bad_c = replace(c, dsl_json=canonical_json(model))
    assert engine.evaluate(bad_c, p, s, "actor").checks[0].code == "UNSUPPORTED_RESOURCE"


@pytest.mark.parametrize("kind", ["compiler_error", "approval_bypass"])
def test_defensive_compiler_guards_with_fault_injection(monkeypatch, kind):
    c, p = setup()

    def compiler(model):
        if kind == "compiler_error":
            raise ModelCompilationError(
                CompilationIssue("synthetic", "UNKNOWN_VARIABLE", "synthetic fault")
            )
        return c.ir

    monkeypatch.setattr(engine, "compile_model", compiler)
    code = "KERNEL_VALIDATION_FAILED" if kind == "compiler_error" else "APPROVAL_GATE_INVALID"
    assert engine.evaluate(c, p, selection(p), "actor").checks[0].code == code


def test_observation_covers_exactly_all_engine_refusal_codes():
    nodes = ast.walk(ast.parse(inspect.getsource(engine.evaluate)))
    codes = {
        n.args[0].value
        for n in nodes
        if isinstance(n, ast.Call)
        and isinstance(n.func, ast.Name)
        and n.func.id == "refused"
        and isinstance(n.args[0], ast.Constant)
    }
    assert codes == set(REFUSAL_CODES) == set(get_args(RefusalCode))


def test_observation_does_not_echo_unknown_aliases_codes_messages_or_source():
    c, p = setup()
    good = selection(p)
    bad = good.model_copy(update={"target_alias": "PRIVATE_ALIAS_CANARY"})
    r = engine.evaluate(c, p, bad, "PRIVATE_ACTOR_CANARY")
    r = r.model_copy(
        update={
            "checks": (
                *r.checks,
                ProposalCheck(
                    code="PRIVATE_CODE_CANARY", passed=False, message="PRIVATE_MESSAGE_CANARY"
                ),
            )
        }
    )
    o = observe(
        p, selection=bad, result=r, provider_http=200, api_http=200, provider_duration_ms=12.5
    )
    encoded = o.model_dump_json()
    assert "PRIVATE" not in encoded and p.source.message not in encoded
    assert o.target_alias is None and o.unrecognized_alias_fields == ("target_alias",)
    assert o.refused_checks == ("UNKNOWN_REFERENCE",) and o.unrecognized_check_count == 1
    assert not (
        {"organization_id", "model_version_id", "context_hash", "prompt", "api_key", "raw_response"}
        & set(json.loads(encoded))
    )


def test_observation_retains_department_mismatch_and_does_not_infer_http():
    c, p = setup()
    s = selection(p).model_copy(update={"department_alias": "d0"})
    r = engine.evaluate(c, p, s, "actor")
    o = observe(p, selection=s, result=r)
    assert o.target_alias == "v0" and o.department_alias == "d0" and o.number_alias == "n0"
    assert o.schema_7b1_valid and o.operation == "ADD_HARD_BOUND" and o.operator == "<="
    assert o.refused_checks == ("DEPARTMENT_NOT_ALLOWED",) and o.result_status == "REJECTED"
    assert o.provider_http is None and o.api_http is None


def test_schema_failure_observation_has_no_invented_selection():
    _, p = setup()
    o = observe(
        p, selection=None, result=None, provider_http=200, api_http=502, schema_rejected=True
    )
    assert not o.schema_7b1_valid and o.operation is None and o.result_status is None
    assert o.refused_checks == () and o.provider_duration_ms is None


def test_observation_before_parsing_has_unknown_schema_not_a_fabricated_failure():
    _, p = setup()
    assert observe(p, selection=None, result=None).schema_7b1_valid is None
    with pytest.raises(ValueError, match="Contradictory schema"):
        observe(p, selection=selection(p), result=None, schema_rejected=True)


def test_observation_rejects_cross_context_and_nonfinite_duration():
    c, p = setup()
    s = selection(p)
    r = engine.evaluate(c, p, s, "actor")
    with pytest.raises(ValueError, match="context mismatch"):
        observe(p, selection=s, result=r.model_copy(update={"organization_id": "foreign"}))
    for duration in (float("nan"), float("inf"), -1):
        with pytest.raises(ValidationError):
            observe(p, selection=s, result=r, provider_duration_ms=duration)


@pytest.mark.parametrize("field", ["target_alias", "department_alias", "number_alias"])
def test_all_unknown_alias_fields_are_redacted(field):
    c, p = setup()
    s = selection(p).model_copy(update={field: "PRIVATE_REFERENCE_CANARY"})
    r = engine.evaluate(c, p, s, "actor")
    o = observe(p, selection=s, result=r)
    assert getattr(o, field) is None and o.unrecognized_alias_fields == (field,)
    assert "PRIVATE" not in o.model_dump_json()


@pytest.mark.parametrize(
    "change,expected",
    [
        ({}, "PROPOSAL"),
        ({"number_alias": "n999"}, "CLARIFICATION_REQUIRED"),
        ({"department_alias": "d0"}, "REJECTED"),
    ],
)
def test_observation_preserves_all_three_actual_result_statuses(change, expected):
    c, p = setup()
    s = selection(p).model_copy(update=change)
    r = engine.evaluate(c, p, s, "actor")
    assert observe(p, selection=s, result=r).result_status == expected

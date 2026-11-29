"""Offline ingestion tests; no database, filesystem input, network or solver."""

import base64
from fractions import Fraction
from pathlib import Path

import pytest
from pydantic import ValidationError

from brain.data_catalog.contracts import CsvImport, ImportedParameter, ImportedVariable
from brain.data_catalog.csv_import import CsvImportError, inspect_csv, probe_csv
from brain.organization.project import load_organization_file


@pytest.fixture
def catalog():
    return load_organization_file(Path("examples/organizations/factory/project.json"))


def request(text="id,value\ncustom,0.12345678901234567890123456789\n", **updates):
    raw = dict(
        key="import_test",
        version="1",
        source="synthetic:csv",
        source_graph_id="graph",
        expected_graph_hash="a" * 64,
        content_base64=base64.b64encode(text.encode("utf-8")).decode("ascii"),
        mapping=dict(kind="PARAMETER", columns={"id": "id", "value": "value"}, unit="EUR"),
    )
    raw.update(updates)
    return CsvImport.model_validate(raw)


def inspect(catalog, body):
    return inspect_csv(body, catalog.graph, catalog.shared_parameters)


def test_exact_deterministic_and_unapproved(catalog):
    body = request()
    result = inspect(catalog, body)
    assert result == inspect(catalog, body)
    assert result.valid and result.quality.valid_rows == 1
    entry = result.entries[0]
    assert isinstance(entry, ImportedParameter)
    assert Fraction(entry.parameter.value) == Fraction("0.12345678901234567890123456789")
    assert not entry.parameter.approved
    assert len(result.file_hash) == 64


@pytest.mark.parametrize(
    "value,code",
    [
        ("=SUM(1)", "CSV_TYPE_OR_DOMAIN"),
        ("NaN", "CSV_TYPE_OR_DOMAIN"),
        ("Infinity", "CSV_TYPE_OR_DOMAIN"),
        ("true", "CSV_TYPE_OR_DOMAIN"),
        ("1e101", "CSV_TYPE_OR_DOMAIN"),
        ("", "CSV_REQUIRED"),
    ],
)
def test_invalid_numeric_is_not_executed(catalog, value, code):
    result = inspect(catalog, request(f"id,value\ncustom,{value}\n"))
    assert not result.valid and not result.entries
    assert result.errors[0].code == code
    assert result.errors[0].row == 1 and result.errors[0].source_line == 2


def test_duplicates_missing_row_width_and_error_limit(catalog):
    result = inspect(catalog, request("id,value\na,1\na,2\nb\n"))
    assert [e.code for e in result.errors] == ["CSV_DUPLICATE_ID", "CSV_COLUMN_COUNT"]
    assert result.quality.valid_rows == 1 and result.quality.invalid_rows == 2
    result = inspect(catalog, request("id,value\n" + "a,invalid\n" * 700))
    assert len(result.errors) == 500
    assert result.quality.errors_truncated and result.quality.error_count > 500
    assert len(result.sample) == 50


@pytest.mark.parametrize(
    "text,code",
    [
        ("id,id\na,1\n", "CSV_HEADER_INVALID"),
        (" id,value\na,1\n", "CSV_HEADER_INVALID"),
        ("id,amount\na,1\n", "CSV_COLUMN_UNKNOWN"),
        ('id,value\n"a,1\n', "CSV_SYNTAX_INVALID"),
        ("id,value\na,\x00\n", "CSV_NUL_FORBIDDEN"),
        ("id,value\na," + "9" * 2049, "CSV_CELL_LIMIT"),
        ("id,value\n" + "a,1\n" * 5001, "CSV_ROW_LIMIT"),
    ],
)
def test_file_limits(catalog, text, code):
    with pytest.raises(CsvImportError, match=code):
        inspect(catalog, request(text))


def test_base64_utf8_and_decoded_size(catalog):
    with pytest.raises(CsvImportError, match="CSV_BASE64_INVALID"):
        inspect(catalog, request(content_base64="!bad"))
    with pytest.raises(CsvImportError, match="CSV_UTF8_REQUIRED"):
        inspect(catalog, request(content_base64=base64.b64encode(b"\xff").decode()))
    # Max permitted base64 length can encode two bytes over the decoded limit.
    with pytest.raises(CsvImportError, match="CSV_SIZE_LIMIT"):
        inspect(
            catalog, request(content_base64=base64.b64encode(b"x" * (2 * 1024 * 1024 + 1)).decode())
        )


def test_semicolon_bom_and_multiline_source_line(catalog):
    body = request(
        '\ufeffid;value\n"a\nb";1\n',
        separator=";",
        mapping=dict(kind="PARAMETER", columns={"id": "id", "value": "value"}, unit="1"),
    )
    result = inspect(catalog, body)
    assert result.errors[0].source_line == 3
    assert result.errors[0].code == "CSV_TYPE_OR_DOMAIN"


def test_empty_and_numeric_range(catalog):
    assert inspect(catalog, request("id,value\n")).errors[0].code == "CSV_EMPTY"
    body = request(
        "id,value\na,0.1000000000000000000001\n",
        mapping=dict(
            kind="PARAMETER", columns={"id": "id", "value": "value"}, unit="1", maximum="0.1"
        ),
    )
    assert inspect(catalog, body).errors[0].code == "CSV_RANGE"


def variables(text, unit="1"):
    return request(
        "id,name,department,type,lb,ub\n" + text,
        mapping=dict(
            kind="VARIABLE",
            columns={f: f for f in ("id", "name", "department", "type", "lb", "ub")},
            unit=unit,
        ),
    )


def test_variables_and_metadata(catalog):
    department = catalog.graph.departments[0].id
    result = inspect(catalog, variables(f"custom,Libellé métier,{department},BINARY,0,1\n"))
    assert result.valid
    entry = result.entries[0]
    assert isinstance(entry, ImportedVariable)
    assert entry.name == "Libellé métier" and entry.variable.type == "BINARY"


@pytest.mark.parametrize(
    "department,kind,low,high,unit,code",
    [
        ("unknown", "INTEGER", "0", "2", "1", "CSV_DEPARTMENT_UNKNOWN"),
        (None, "INTEGER", "0.1", "2", "1", "CSV_INTEGER_BOUNDS"),
        (None, "CONTINUOUS", "3", "2", "1", "CSV_BOUNDS"),
        (None, "BINARY", "0", "2", "1", "CSV_BINARY_DOMAIN"),
        (None, "BINARY", "0", "1", "EUR", "CSV_BINARY_DOMAIN"),
    ],
)
def test_variable_domains(catalog, department, kind, low, high, unit, code):
    department = department or catalog.graph.departments[0].id
    result = inspect(catalog, variables(f"custom,Label,{department},{kind},{low},{high}\n", unit))
    assert result.errors[0].code == code


def test_capacity_reference_and_no_silent_unit_change(catalog):
    resource = catalog.graph.resources[0]
    body = request(
        f"id,value\n{resource.id},10\n",
        mapping=dict(
            kind="RESOURCE_CAPACITY", columns={"id": "id", "value": "value"}, unit=resource.unit
        ),
    )
    result = inspect(catalog, body)
    assert result.valid and result.entries[0].resource_id == resource.id
    assert result.entries[0].id == resource.capacity.parameter
    bad = body.model_copy(update={"mapping": body.mapping.model_copy(update={"unit": "EUR"})})
    if resource.unit != "EUR":
        assert inspect(catalog, bad).errors[0].code == "CSV_UNIT_CHANGE_FORBIDDEN"
    assert (
        inspect(catalog, request("id,value\nunknown,10\n", mapping=body.mapping)).errors[0].code
        == "CSV_RESOURCE_UNKNOWN"
    )


def test_mapping_forbids_extra_and_ambiguous_fields():
    for columns in (
        {"id": "id"},
        {"id": "id", "value": "id"},
        {"id": "id", "value": "value", "code": "code"},
    ):
        with pytest.raises(ValidationError):
            request(mapping=dict(kind="PARAMETER", columns=columns, unit="1"))


def test_probe_keeps_cells_as_text_without_guessing_a_mapping():
    body = request('id,value\na,"=IMPORT(https://example.invalid)"\n')
    preview = probe_csv(body)
    assert preview.headers == ["id", "value"] and preview.rows == 1
    assert preview.sample[0][1] == "=IMPORT(https://example.invalid)"


def test_capacity_duplicate_parameter_target_is_detected(catalog):
    resource = catalog.graph.resources[0]
    second = resource.model_copy(update={"id": "another_resource"})
    graph = catalog.graph.model_copy(update={"resources": [resource, second]})
    body = request(
        f"id,value\n{resource.id},10\n{second.id},11\n",
        mapping=dict(
            kind="RESOURCE_CAPACITY", columns={"id": "id", "value": "value"}, unit=resource.unit
        ),
    )
    result = inspect_csv(body, graph, catalog.shared_parameters)
    assert not result.valid and result.errors[0].code == "CSV_DUPLICATE_TARGET"


def test_generic_parameter_cannot_make_a_resource_capacity_negative(catalog):
    resource = catalog.graph.resources[0]
    result = inspect(
        catalog,
        request(
            f"id,value\n{resource.capacity.parameter},-1\n",
            mapping=dict(
                kind="PARAMETER",
                columns={"id": "id", "value": "value"},
                unit=catalog.shared_parameters[resource.capacity.parameter].unit,
            ),
        ),
    )
    assert not result.valid and result.errors[0].code == "CSV_CAPACITY_DOMAIN"


def test_variable_range_rejects_an_unbounded_domain(catalog):
    department = catalog.graph.departments[0].id
    body = variables(f"custom,Label,{department},CONTINUOUS,,4\n")
    body = body.model_copy(update={"mapping": body.mapping.model_copy(update={"minimum": 0})})
    assert inspect(catalog, body).errors[0].code == "CSV_RANGE"

"""Parse bounded UTF-8 CSV in linear time; numbers stay exact, cells are never evaluated."""

import base64
import binascii
import csv
import hashlib
from collections.abc import Iterator
from io import StringIO
from fractions import Fraction

from pydantic import ValidationError

from brain.kernel.numbers import decimal_value
from brain.kernel.schema import Parameter, Variable
from brain.kernel.units import Unit, parse_unit
from brain.organization.schema import OrganizationGraph, ResourceNode
from .contracts import (
    CsvImport,
    CsvFile,
    CsvFilePreview,
    CsvIssue,
    CsvPreview,
    CsvQuality,
    DataEntry,
    ImportedParameter,
    ImportedVariable,
)

MAX_BYTES = 2 * 1024 * 1024
MAX_ROWS = 5000
MAX_COLUMNS = 64
MAX_CELL = 2048
MAX_ERRORS = 500


class CsvImportError(ValueError):
    """Closed failure code; do not expose uploaded cells or parser internals."""


def _decode(body: CsvFile) -> tuple[bytes, str]:
    try:
        raw = base64.b64decode(body.content_base64, validate=True)
    except (ValueError, binascii.Error):
        raise CsvImportError("CSV_BASE64_INVALID") from None
    if len(raw) > MAX_BYTES:
        raise CsvImportError("CSV_SIZE_LIMIT")
    try:
        decoded = raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        raise CsvImportError("CSV_UTF8_REQUIRED") from None
    if "\x00" in decoded:
        raise CsvImportError("CSV_NUL_FORBIDDEN")
    return raw, decoded


def _headers(reader: Iterator[list[str]]) -> list[str]:
    headers = next(reader, [])
    if (
        not headers
        or len(headers) > MAX_COLUMNS
        or any(not h or len(h) > 128 or h != h.strip() for h in headers)
        or len(set(headers)) != len(headers)
    ):
        raise CsvImportError("CSV_HEADER_INVALID")
    return headers


def probe_csv(body: CsvFile) -> CsvFilePreview:
    raw, decoded = _decode(body)
    reader = csv.reader(StringIO(decoded, newline=""), delimiter=body.separator, strict=True)
    try:
        headers = _headers(reader)
        sample: list[list[str]] = []
        rows = 0
        for rows, cells in enumerate(reader, start=1):
            if rows > MAX_ROWS:
                raise CsvImportError("CSV_ROW_LIMIT")
            if len(cells) > MAX_COLUMNS or any(len(c) > MAX_CELL for c in cells):
                raise CsvImportError("CSV_CELL_LIMIT")
            if len(sample) < 50:
                sample.append(cells)
    except csv.Error:
        raise CsvImportError("CSV_SYNTAX_INVALID") from None
    return CsvFilePreview(
        file_hash=hashlib.sha256(raw).hexdigest(), headers=headers, sample=sample, rows=rows
    )


def inspect_csv(
    body: CsvImport, graph: OrganizationGraph, parameters: dict[str, Parameter]
) -> CsvPreview:
    raw, decoded = _decode(body)
    reader = csv.reader(StringIO(decoded, newline=""), delimiter=body.separator, strict=True)
    errors: list[CsvIssue] = []
    count = 0

    def issue(row: int, line: int, field: str, code: str) -> None:
        nonlocal count
        count += 1
        if len(errors) < MAX_ERRORS:
            errors.append(CsvIssue(row=row, source_line=line, field=field, code=code))

    try:
        headers = _headers(reader)
        if not set(body.mapping.columns.values()) <= set(headers):
            raise CsvImportError("CSV_COLUMN_UNKNOWN")
        positions = {field: headers.index(col) for field, col in body.mapping.columns.items()}
        departments = {d.id for d in graph.departments}
        resources = {r.id: r for r in graph.resources}
        capacities = {r.capacity.parameter for r in graph.resources}
        seen: set[str] = set()
        normalized_ids: set[str] = set()
        entries: list[DataEntry] = []
        sample: list[list[str]] = []
        rows = invalid = 0
        for row, cells in enumerate(reader, start=1):
            rows = row
            limit = 1000 if body.mapping.kind == "VARIABLE" else MAX_ROWS
            if row > limit:
                raise CsvImportError("CSV_ROW_LIMIT")
            if len(cells) > MAX_COLUMNS or any(len(c) > MAX_CELL for c in cells):
                raise CsvImportError("CSV_CELL_LIMIT")
            if len(sample) < 50:
                sample.append(cells)
            start_errors = count
            if len(cells) != len(headers):
                issue(row, reader.line_num, "row", "CSV_COLUMN_COUNT")
            else:
                fields: dict[str, str] = {f: cells[p].strip() for f, p in positions.items()}
                required = (
                    {"id", "name", "department", "type"}
                    if body.mapping.kind == "VARIABLE"
                    else {"id", "value"}
                )
                for field in sorted(required):
                    if not fields.get(field):
                        issue(row, reader.line_num, field, "CSV_REQUIRED")
                identity = fields["id"]
                if identity in seen:
                    issue(row, reader.line_num, "id", "CSV_DUPLICATE_ID")
                seen.add(identity)
                if count == start_errors:
                    try:
                        entry = _entry(body, fields, departments, resources, parameters, capacities)
                        identity = (
                            entry.variable.id if isinstance(entry, ImportedVariable) else entry.id
                        )
                        if identity in normalized_ids:
                            raise CsvImportError("CSV_DUPLICATE_TARGET")
                        normalized_ids.add(identity)
                        entries.append(entry)
                    except CsvImportError as exc:
                        issue(row, reader.line_num, "entry", str(exc))
                    except (ValidationError, ValueError):
                        issue(row, reader.line_num, "entry", "CSV_TYPE_OR_DOMAIN")
            if count != start_errors:
                invalid += 1
        if not rows:
            issue(0, reader.line_num, "file", "CSV_EMPTY")
    except csv.Error:
        raise CsvImportError("CSV_SYNTAX_INVALID") from None
    return CsvPreview(
        file_hash=hashlib.sha256(raw).hexdigest(),
        headers=headers,
        sample=sample,
        entries=entries,
        errors=errors,
        quality=CsvQuality(
            rows=rows,
            valid_rows=rows - invalid,
            invalid_rows=invalid,
            error_count=count,
            errors_truncated=count > MAX_ERRORS,
        ),
        valid=count == 0,
    )


def _range(body: CsvImport, value: Fraction) -> None:
    mapping = body.mapping
    if (mapping.minimum is not None and value < Fraction(mapping.minimum)) or (
        mapping.maximum is not None and value > Fraction(mapping.maximum)
    ):
        raise CsvImportError("CSV_RANGE")


def _entry(
    body: CsvImport,
    fields: dict[str, str],
    departments: set[str],
    resources: dict[str, ResourceNode],
    parameters: dict[str, Parameter],
    capacities: set[str],
) -> DataEntry:
    mapping = body.mapping
    if mapping.kind == "VARIABLE":
        lower = decimal_value(fields["lb"]) if fields.get("lb") else None
        upper = decimal_value(fields["ub"]) if fields.get("ub") else None
        variable = Variable.model_validate(
            dict(
                id=fields["id"],
                type=fields["type"],
                department=fields["department"],
                unit=mapping.unit,
                lb=lower,
                ub=upper,
            )
        )
        if variable.department not in departments:
            raise CsvImportError("CSV_DEPARTMENT_UNKNOWN")
        low = Fraction(lower) if lower is not None else None
        high = Fraction(upper) if upper is not None else None
        if low is not None and high is not None and low > high:
            raise CsvImportError("CSV_BOUNDS")
        if (mapping.minimum is not None and low is None) or (
            mapping.maximum is not None and high is None
        ):
            raise CsvImportError("CSV_RANGE")
        for value in (low, high):
            if value is not None:
                _range(body, value)
                if variable.type != "CONTINUOUS" and value.denominator != 1:
                    raise CsvImportError("CSV_INTEGER_BOUNDS")
        if variable.type == "BINARY" and (
            low is None
            or high is None
            or low < 0
            or high > 1
            or parse_unit(variable.unit) != Unit(())
        ):
            raise CsvImportError("CSV_BINARY_DOMAIN")
        return ImportedVariable(name=fields["name"], variable=variable)
    number = decimal_value(fields["value"])
    _range(body, Fraction(number))
    resource = resources.get(fields["id"]) if mapping.kind == "RESOURCE_CAPACITY" else None
    if mapping.kind == "RESOURCE_CAPACITY" and not isinstance(resource, ResourceNode):
        raise CsvImportError("CSV_RESOURCE_UNKNOWN")
    parameter_id = (
        resource.capacity.parameter if isinstance(resource, ResourceNode) else fields["id"]
    )
    original = parameters.get(parameter_id)
    if parameter_id in capacities and number < 0:
        raise CsvImportError("CSV_CAPACITY_DOMAIN")
    if original is not None and original.unit != mapping.unit:
        raise CsvImportError("CSV_UNIT_CHANGE_FORBIDDEN")
    if isinstance(resource, ResourceNode) and (number < 0 or resource.unit != mapping.unit):
        raise CsvImportError("CSV_CAPACITY_DOMAIN")
    parameter = Parameter(
        value=number, unit=mapping.unit, source=body.source, version=body.version, approved=False
    )
    return ImportedParameter(
        kind=mapping.kind,
        id=parameter_id,
        resource_id=resource.id if isinstance(resource, ResourceNode) else None,
        owner_department=resource.owner_department if isinstance(resource, ResourceNode) else None,
        parameter=parameter,
    )

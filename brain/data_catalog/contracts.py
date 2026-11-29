"""Explicit CSV mapping contracts. An import is data, never an approved model."""

from typing import Annotated, Literal

from pydantic import Field, StringConstraints, model_validator
from typing import Self

from brain.kernel.numbers import Number
from brain.kernel.schema import Identifier, Parameter, StrictModel, Text, UnitModel, Variable

Hash = Annotated[str, StringConstraints(pattern=r"^[a-f0-9]{64}$")]
Column = Annotated[str, StringConstraints(min_length=1, max_length=128)]
MappingField = Literal["id", "name", "value", "department", "type", "lb", "ub"]


class CsvMapping(UnitModel):
    kind: Literal["PARAMETER", "VARIABLE", "RESOURCE_CAPACITY"]
    columns: dict[MappingField, Column] = Field(min_length=1, max_length=7)
    minimum: Number | None = None
    maximum: Number | None = None

    @model_validator(mode="after")
    def explicit_fields(self) -> Self:
        allowed = (
            {"id", "name", "department", "type", "lb", "ub"}
            if self.kind == "VARIABLE"
            else {"id", "value"}
        )
        required = {"id", "name", "department", "type"} if self.kind == "VARIABLE" else allowed
        if not required.issubset(self.columns) or not self.columns.keys() <= allowed:
            raise ValueError("Mapping incompatible avec le type d'import")
        if len(set(self.columns.values())) != len(self.columns):
            raise ValueError("Une colonne ne peut pas représenter plusieurs champs")
        if self.minimum is not None and self.maximum is not None and self.minimum > self.maximum:
            raise ValueError("Plage numérique inversée")
        return self


class CsvFile(StrictModel):
    separator: Literal[",", ";", "\t"] = ","
    content_base64: Annotated[str, Field(min_length=1, max_length=2796204)]


class CsvFilePreview(StrictModel):
    file_hash: Hash
    headers: list[str]
    sample: list[list[str]]
    rows: int


class CsvImport(CsvFile):
    schema_version: Literal["UMB3.1"] = "UMB3.1"
    key: Identifier
    version: Text
    source: Text
    source_graph_id: Annotated[str, StringConstraints(min_length=1, max_length=36)]
    expected_graph_hash: Hash
    mapping: CsvMapping


class ImportedParameter(StrictModel):
    kind: Literal["PARAMETER", "RESOURCE_CAPACITY"]
    id: Identifier
    resource_id: Identifier | None = None
    owner_department: Identifier | None = None
    parameter: Parameter


class ImportedVariable(StrictModel):
    kind: Literal["VARIABLE"] = "VARIABLE"
    name: Text
    variable: Variable


DataEntry = Annotated[ImportedParameter | ImportedVariable, Field(discriminator="kind")]


class CsvIssue(StrictModel):
    row: int  # Logical data row, 1-based; zero for header/file errors.
    source_line: int  # Physical CSV line, including quoted multiline records.
    field: str
    code: str


class CsvQuality(StrictModel):
    rows: int
    valid_rows: int
    invalid_rows: int
    error_count: int
    errors_truncated: bool


class CsvPreview(StrictModel):
    schema_version: Literal["UMB3.1"] = "UMB3.1"
    file_hash: Hash
    headers: list[str]
    sample: list[list[str]]
    entries: list[DataEntry]
    errors: list[CsvIssue]
    quality: CsvQuality
    valid: bool

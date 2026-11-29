"""Private incomplete forms, not a second mathematical DSL or an approval record."""

from typing import Annotated, Literal, Self
from pydantic import Field, StringConstraints, model_validator
from brain.kernel.schema import Identifier, StrictModel, Text
from brain.data_catalog.contracts import Hash

PartialText = Annotated[str, StringConstraints(max_length=500)]
Index = Annotated[int, Field(ge=0, lt=1000)]


class VariableForm(StrictModel):
    id: PartialText = ""
    name: PartialText = ""
    department: PartialText = ""
    type: Literal["CONTINUOUS", "INTEGER", "BINARY"] = "CONTINUOUS"
    lb: PartialText = ""
    ub: PartialText = ""
    unit: PartialText = ""


class ResourceForm(StrictModel):
    id: PartialText = ""
    name: PartialText = ""
    owner: PartialText = ""
    shared: list[PartialText] = Field(default_factory=list, max_length=1000)
    capacity: PartialText = ""
    unit: PartialText = ""
    parameter: PartialText = ""
    constraint: PartialText = ""
    version: PartialText = ""
    source: PartialText = ""


class EdgeForm(StrictModel):
    id: PartialText = ""
    source_id: PartialText = ""
    target_id: PartialText = ""
    type: Literal["DEPENDS_ON", "USES_RESOURCE"] = "DEPENDS_ON"


class DepartmentForm(StrictModel):
    key: PartialText = ""
    name: PartialText = ""
    owner: PartialText = ""


class StructureBuffers(StrictModel):
    department: DepartmentForm | None = None
    resource: ResourceForm | None = None
    variable: VariableForm | None = None
    relation: EdgeForm | None = None


class StructureDraft(StrictModel):
    kind: Literal["STRUCTURE_FORM"] = "STRUCTURE_FORM"
    schema_version: Literal["UMB3.1"] = "UMB3.1"
    step: Annotated[int, Field(ge=0, le=6)] = 1
    descriptions: dict[PartialText, PartialText] = Field(default_factory=dict, max_length=1000)
    resources: list[ResourceForm] = Field(default_factory=list, max_length=1000)
    variables: list[VariableForm] = Field(default_factory=list, max_length=1000)
    edges: list[EdgeForm] = Field(default_factory=list, max_length=1000)
    resource_edit: Index | None = None
    variable_edit: Index | None = None
    version: PartialText = ""
    snapshot: PartialText = ""
    source: PartialText = ""
    buffers: StructureBuffers = Field(default_factory=StructureBuffers)


class TermForm(StrictModel):
    variable: PartialText = ""
    coefficient: PartialText = ""
    coefficient_unit: PartialText = ""


class ReferenceForm(StrictModel):
    parameter: PartialText


class RuleForm(StrictModel):
    id: PartialText = ""
    owner_department: PartialText = ""
    unit: PartialText = ""
    source: PartialText = ""
    version: PartialText = ""
    terms: list[TermForm] = Field(default_factory=list, max_length=1000)
    operator: Literal["<=", ">=", "=="] = "<="
    rhs: PartialText | ReferenceForm = ""


class ObjectiveForm(StrictModel):
    id: PartialText = ""
    owner_department: PartialText = ""
    unit: PartialText = ""
    source: PartialText = ""
    version: PartialText = ""
    sense: Literal["MAX", "MIN"] = "MAX"
    terms: list[TermForm] = Field(default_factory=list, max_length=1000)


class UseForm(StrictModel):
    id: PartialText = ""
    department: PartialText = ""
    resource_id: PartialText = ""
    source: PartialText = ""
    version: PartialText = ""
    terms: list[TermForm] = Field(default_factory=list, max_length=1000)


class ImportForm(StrictModel):
    department: PartialText = ""
    kind: Literal["VARIABLE", "PARAMETER"] = "VARIABLE"
    id: PartialText = ""
    owner: PartialText | None = None
    unit: PartialText = ""
    version: PartialText = ""


class ExpressionBuffer(StrictModel):
    id: PartialText = ""
    owner: PartialText = ""
    unit: PartialText = ""
    source: PartialText = ""
    version: PartialText = ""
    terms: list[TermForm] = Field(default_factory=list, max_length=1000)
    operator: Literal["<=", ">=", "=="] = "<="
    rhs_kind: Literal["NUMBER", "PARAMETER"] = "NUMBER"
    rhs: PartialText = ""
    resource: PartialText = ""
    sense: Literal["MAX", "MIN"] = "MAX"


class MathBuffers(StrictModel):
    variable: VariableForm | None = None
    imported: ImportForm | None = None
    resource: ExpressionBuffer | None = None
    constraint: ExpressionBuffer | None = None
    objective: ExpressionBuffer | None = None


class MathForm(StrictModel):
    id: PartialText = ""
    name: PartialText = ""
    version: PartialText = ""
    scenario: PartialText = ""
    source: PartialText = ""
    currency: Literal["", "EUR", "MAD", "USD"] = ""
    variables: list[VariableForm] = Field(default_factory=list, max_length=1000)
    imports: list[ImportForm] = Field(default_factory=list, max_length=1000)
    uses: list[UseForm] = Field(default_factory=list, max_length=1000)
    constraints: list[RuleForm] = Field(default_factory=list, max_length=1000)
    objective: ObjectiveForm | None = None


class EditingForm(StrictModel):
    kind: Literal["variable", "rule", "use", "objective"]
    id: PartialText


class MathDraft(StrictModel):
    kind: Literal["MATH_FORM"] = "MATH_FORM"
    schema_version: Literal["UMB3.1"] = "UMB3.1"
    graph_snapshot_id: Annotated[str, StringConstraints(min_length=1, max_length=36)]
    graph_content_hash: Hash
    step: Annotated[int, Field(ge=0, le=5)] = 0
    draft: MathForm = Field(default_factory=MathForm)
    editing: EditingForm | None = None
    buffers: MathBuffers = Field(default_factory=MathBuffers)


WorkspaceDocument = Annotated[StructureDraft | MathDraft, Field(discriminator="kind")]


class WorkspaceSave(StrictModel):
    key: Identifier
    title: Text
    mutation_id: Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9_-]{16,100}$")]
    expected_revision: Annotated[int, Field(ge=0, le=256)]
    expected_content_hash: Hash | None
    document: WorkspaceDocument

    @model_validator(mode="after")
    def initial_parent(self) -> Self:
        if (self.expected_revision == 0) != (self.expected_content_hash is None):
            raise ValueError("Révision et empreinte parent requises ensemble")
        return self


class WorkspaceResponse(StrictModel):
    id: str
    organization_id: str
    created_by: str
    created_at: int
    key: str
    title: str
    revision: int
    content_hash: str
    parent_content_hash: str | None
    document: WorkspaceDocument

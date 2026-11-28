import type { GraphArtifact, ModelSource, Schemas } from "../../api/types";
import type { VariableDraft } from "../project-builder/draft";

export type TermDraft = {
  variable: string;
  coefficient: string;
  coefficient_unit: string;
};
export type RuleDraft = {
  id: string;
  owner_department: string;
  unit: string;
  source: string;
  version: string;
  terms: TermDraft[];
  operator: "<=" | ">=" | "==";
  rhs: string | { parameter: string };
};
export type UseDraft = {
  id: string;
  department: string;
  resource_id: string;
  source: string;
  version: string;
  terms: TermDraft[];
};
export type ObjectiveDraft = {
  id: string;
  owner_department: string;
  unit: string;
  source: string;
  version: string;
  sense: "MAX" | "MIN";
  terms: TermDraft[];
};
export type ImportDraft = {
  department: string;
  kind: "VARIABLE" | "PARAMETER";
  id: string;
  owner: string | null;
  unit: string;
  version: string;
};
export type MathDraft = {
  id: string;
  name: string;
  version: string;
  scenario: string;
  source: string;
  currency: "" | "EUR" | "MAD" | "USD";
  variables: VariableDraft[];
  imports: ImportDraft[];
  uses: UseDraft[];
  constraints: RuleDraft[];
  objective: ObjectiveDraft | null;
};
export const emptyDraft = (): MathDraft => ({
  id: "",
  name: "",
  version: "",
  scenario: "",
  source: "",
  currency: "",
  variables: [],
  imports: [],
  uses: [],
  constraints: [],
  objective: null,
});

export function visibleVariables(draft: MathDraft, department: string) {
  return draft.variables.filter(
    (v) =>
      v.department === department ||
      draft.imports.some(
        (i) =>
          i.department === department && i.kind === "VARIABLE" && i.id === v.id,
      ),
  );
}

/** Structural assembly only. Values, units, references and equations are compiled by Python. */
export function modelRequest(
  graph: GraphArtifact,
  draft: MathDraft,
  confirmed: boolean,
): Schemas["ModelCreate"] {
  if (graph.state !== "PUBLISHED")
    throw new Error("Publiez le graphe avant de construire son modèle.");
  if (!draft.objective)
    throw new Error("Définissez un objectif explicite avant la compilation.");
  if (!draft.variables.length)
    throw new Error("Ajoutez au moins une variable de décision.");
  const source: ModelSource = {
    schema_version: "1.0",
    model_id: draft.id,
    model_name: draft.name,
    model_version: draft.version,
    scenario_id: draft.scenario,
    currency: draft.currency || null,
    dimensions: {},
    graph: graph.document.graph,
    shared_parameters: graph.document.shared_parameters,
    objective: { ...draft.objective, approved: confirmed, priority: 1 },
    fragments: graph.document.graph.departments.map((dept) => ({
      id: dept.id,
      department_id: dept.id,
      department_version: dept.version,
      organization_id: graph.document.graph.organization.id,
      organization_version: graph.document.graph.organization.version,
      source: draft.source,
      version: draft.version,
      approved: confirmed,
      parameters: {},
      variables: draft.variables
        .filter((v) => v.department === dept.id)
        .map((v) => ({
          id: v.id,
          department: v.department,
          type: v.type,
          lb: v.lb.trim() || null,
          ub: v.ub.trim() || null,
          unit: v.unit,
          indices: {},
        })),
      variable_refs: draft.imports
        .filter((i) => i.department === dept.id && i.kind === "VARIABLE")
        .map((i) => ({
          variable: i.id,
          owner_department: i.owner ?? "",
          declaration_version: i.version,
          unit: i.unit,
        })),
      parameter_refs: draft.imports
        .filter((i) => i.department === dept.id && i.kind === "PARAMETER")
        .map((i) => ({
          parameter: i.id,
          owner_department: i.owner,
          version: i.version,
          unit: i.unit,
        })),
      constraints: draft.constraints
        .filter((c) => c.owner_department === dept.id)
        .map((c) => ({ ...c, kind: "HARD", approved: confirmed })),
      resource_uses: draft.uses
        .filter((u) => u.department === dept.id)
        .map((u) => ({
          id: u.id,
          resource_id: u.resource_id,
          source: u.source,
          version: u.version,
          terms: u.terms,
          approved: confirmed,
        })),
    })),
  };
  return { graph_snapshot_id: graph.id, model: source };
}

export function expression(terms: TermDraft[]) {
  // Literal transcription, no arithmetic, unit conversion, aggregation or substitution.
  return terms
    .map((t) => `${t.coefficient} × ${t.variable} [${t.coefficient_unit}]`)
    .join(" + ");
}

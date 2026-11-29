import type { Schemas } from "../../api/types";
import {
  emptyDraft,
  type MathDraft,
  type TermDraft,
} from "../model-builder/draft";
import type { VariableDraft } from "../project-builder/draft";

export function variableForm(v: Schemas["VariableForm"]): VariableDraft {
  return { ...v };
}
function term(t: Schemas["TermForm"]): TermDraft {
  return { ...t };
}
/** Pydantic emits defaults; also normalize omitted defaults permitted by OpenAPI. */
export function mathForm(v: Schemas["MathForm-Output"] | undefined): MathDraft {
  const d = v ?? emptyDraft();
  return {
    ...emptyDraft(),
    ...d,
    variables: (d.variables ?? []).map(variableForm),
    imports: (d.imports ?? []).map((i) => ({ ...i, owner: i.owner ?? null })),
    uses: (d.uses ?? []).map((u) => ({
      ...u,
      terms: (u.terms ?? []).map(term),
    })),
    constraints: (d.constraints ?? []).map((c) => ({
      ...c,
      terms: (c.terms ?? []).map(term),
    })),
    objective: d.objective
      ? { ...d.objective, terms: (d.objective.terms ?? []).map(term) }
      : null,
  };
}

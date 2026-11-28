import type {
  Department,
  GraphDocument,
  Organization,
  PreparedVariable,
} from "../../api/types";

export type ResourceDraft = {
  id: string;
  name: string;
  owner: string;
  shared: string[];
  capacity: string;
  unit: string;
  parameter: string;
  constraint: string;
  version: string;
  source: string;
};
export type VariableDraft = {
  id: string;
  name: string;
  department: string;
  type: "CONTINUOUS" | "INTEGER" | "BINARY";
  lb: string;
  ub: string;
  unit: string;
};
export type EdgeDraft = GraphDocument["graph"]["edges"][number];
export function buildGraph(
  org: Organization,
  departments: Department[],
  descriptions: Record<string, string>,
  resources: ResourceDraft[],
  edges: EdgeDraft[],
  version: string,
  snapshot: string,
  source: string,
  confirmed: boolean,
): GraphDocument {
  const ids = new Set<string>(),
    params = new Set<string>();
  for (const r of resources) {
    if (ids.has(r.id) || params.has(r.parameter))
      throw new Error(
        "Chaque ressource et paramètre doit avoir un identifiant unique.",
      );
    ids.add(r.id);
    params.add(r.parameter);
  }
  const origin = { source, version, approved: confirmed };
  return {
    graph: {
      schema_version: "1.0",
      organization: {
        ...origin,
        id: org.key,
        name: org.name,
        data_snapshot_id: snapshot,
      },
      departments: departments.map((d) => ({
        ...origin,
        id: d.key,
        name: d.name,
        owner_id: descriptions[d.key]?.trim() || "Non renseigné (descriptif)",
      })),
      resources: resources.map((r) => ({
        id: r.id,
        name: r.name,
        unit: r.unit,
        owner_department: r.owner,
        shared_with: r.shared,
        capacity: { parameter: r.parameter },
        capacity_version: r.version,
        constraint_id: r.constraint,
        source: r.source,
        version: r.version,
        approved: confirmed,
      })),
      edges,
    },
    shared_parameters: Object.fromEntries(
      resources.map((r) => [
        r.parameter,
        {
          value: r.capacity,
          unit: r.unit,
          source: r.source,
          version: r.version,
          approved: confirmed,
        },
      ]),
    ),
  };
}
export function prepareVariables(rows: VariableDraft[]): PreparedVariable[] {
  return rows.map((r) => ({
    name: r.name,
    variable: {
      id: r.id,
      department: r.department,
      type: r.type,
      lb: r.lb.trim() || null,
      ub: r.ub.trim() || null,
      unit: r.unit,
      indices: {},
    },
  }));
}

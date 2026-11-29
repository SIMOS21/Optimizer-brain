import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { ApiClient, ApiError } from "../src/api/client";
import type { Organization, Schemas } from "../src/api/types";
import { decode } from "../src/api/validation";
import { PresentationContext } from "../src/shared/presentation/context";
import { ModelBuilder } from "../src/features/model-builder/ModelBuilder";
import {
  emptyDraft,
  modelRequest,
  visibleVariables,
} from "../src/features/model-builder/draft";
import { OptimizationCenter } from "../src/features/execution/OptimizationCenter";
import factory from "./fixtures/factory.json";
import university from "./fixtures/university.json";

afterEach(() => vi.unstubAllGlobals());
const organization = decode("OrganizationResponse", factory.organization);
const graph = decode("GraphArtifactResponse", factory.graph);
const model = decode("ModelArtifactResponse", factory.model);
const report: Schemas["ModelPreview"] = {
  organization_id: organization.id,
  graph_snapshot_id: graph.id,
  graph_content_hash: graph.content_hash,
  content_hash: model.content_hash,
  validation_scope: "COMPILED_NOT_SOLVED",
  document: model.document,
};
function view(client: ApiClient, org: Organization = organization) {
  return (
    <MemoryRouter
      initialEntries={[
        `/organizations/${org.id}/model-builder?graph=${graph.id}`,
      ]}
    >
      <PresentationContext.Provider
        value={{ mode: "business", setMode: vi.fn() }}
      >
        <ModelBuilder client={client} organization={org} />
      </PresentationContext.Provider>
    </MemoryRouter>
  );
}
function setup(org: Organization = organization) {
  const client = new ApiClient();
  vi.spyOn(client, "workspaces").mockResolvedValue({
    items: [],
    limit: 20,
    offset: 0,
  });
  vi.spyOn(client, "dataForGraph").mockResolvedValue({
    items: [],
    limit: 0,
    offset: 0,
  });
  vi.spyOn(client, "artifacts").mockResolvedValue([graph]);
  vi.spyOn(client, "graph").mockResolvedValue(graph);
  const compile = vi.spyOn(client, "previewModel").mockResolvedValue(report),
    save = vi
      .spyOn(client, "saveBuiltModel")
      .mockResolvedValue({ ...model, state: "DRAFT" });
  vi.spyOn(client, "model").mockResolvedValue({ ...model, state: "DRAFT" });
  const submit = vi.spyOn(client, "submitJob"),
    request = vi.spyOn(client, "request");
  return {
    client,
    compile,
    save,
    submit,
    request,
    ...render(view(client, org)),
  };
}
function input(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label, { exact: true }), {
    target: { value },
  });
}
async function fillMinimum() {
  await screen.findByRole("heading", {
    name: "Identité et provenance du nouveau modèle",
  });
  for (const [label, value] of [
    ["Identifiant du modèle", "custom_math"],
    ["Nom du modèle", "Collectif libre"],
    ["Version du modèle et des fragments", "2"],
    ["Identifiant du contexte de référence", "reference"],
    ["Source déclarée des fragments", "synthetic_manual"],
    ["Identifiant de variable", "amount"],
    ["Libellé métier de variable", "Quantité"],
    ["Borne inférieure", "0"],
    ["Borne supérieure", "4"],
    ["Unité de variable", "unit"],
  ])
    input(label!, value!);
  fireEvent.change(
    screen.getByRole("combobox", { name: "Département de la variable" }),
    { target: { value: "sales" } },
  );
  fireEvent.click(screen.getByRole("button", { name: "Ajouter la variable" }));
  fireEvent.click(screen.getByRole("button", { name: "4. Objectif unique" }));
  input("Identifiant de l’expression", "contribution");
  input("Unité de l’expression", "EUR");
  fireEvent.change(
    screen.getByRole("combobox", { name: "Département propriétaire" }),
    { target: { value: "sales" } },
  );
  fireEvent.change(
    screen.getByRole("combobox", { name: "Variable du terme 1" }),
    { target: { value: "amount" } },
  );
  input("Coefficient du terme 1", "2.000000000000000001");
  input("Unité du coefficient 1", "EUR/unit");
  fireEvent.click(screen.getByRole("button", { name: "Définir cet objectif" }));
  fireEvent.click(screen.getByRole("button", { name: "5. Compilation" }));
  fireEvent.click(
    screen.getByRole("checkbox", { name: /Je confirme les sources/ }),
  );
}
async function compile() {
  fireEvent.click(
    screen.getByRole("button", { name: "Valider et compiler sans résoudre" }),
  );
  await screen.findByText("Modèle compilé — aucune résolution effectuée.");
}
function saveStep() {
  fireEvent.click(
    screen.getByRole("button", { name: "6. DRAFT et publication" }),
  );
  fireEvent.click(
    screen.getByRole("checkbox", { name: /Je confirme l’enregistrement/ }),
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Enregistrer le modèle DRAFT" }),
  );
}

it("assembles exact scalar fragments and explicit imports without inferring graph coefficients", () => {
  const draft = emptyDraft();
  Object.assign(draft, {
    id: "free",
    name: "Libre",
    version: "2",
    source: "manual",
    scenario: "reference",
    variables: [
      {
        id: "amount",
        name: "Local label",
        department: "sales",
        type: "CONTINUOUS",
        lb: "1e-18",
        ub: "4",
        unit: "unit",
      },
    ],
    objective: {
      id: "obj",
      owner_department: "sales",
      unit: "EUR",
      source: "manual",
      version: "2",
      sense: "MIN",
      terms: [
        {
          variable: "amount",
          coefficient: "2.000000000000000001",
          coefficient_unit: "EUR/unit",
        },
      ],
    },
  });
  const request = modelRequest(graph, draft, true);
  expect(request.model.shared_parameters).toEqual(
    graph.document.shared_parameters,
  );
  expect(request.model.graph).toEqual(graph.document.graph);
  expect(request.model.fragments.flatMap((f) => f.resource_uses ?? [])).toEqual(
    [],
  );
  expect(
    request.model.fragments.flatMap((f) => f.variables ?? [])[0],
  ).toMatchObject({ lb: "1e-18", id: "amount" });
  expect(JSON.stringify(request)).not.toContain("Local label");
  expect(visibleVariables(draft, "finance")).toEqual([]);
  draft.imports.push({
    department: "finance",
    kind: "VARIABLE",
    id: "amount",
    owner: "sales",
    version: "2",
    unit: "unit",
  });
  expect(visibleVariables(draft, "finance")).toHaveLength(1);
  expect(
    modelRequest(graph, draft, true).model.fragments.find(
      (f) => f.department_id === "finance",
    )?.variable_refs?.[0],
  ).toEqual({
    variable: "amount",
    owner_department: "sales",
    unit: "unit",
    declaration_version: "2",
  });
  expect(() => modelRequest({ ...graph, state: "DRAFT" }, draft, true)).toThrow(
    /Publiez/,
  );
  expect(() =>
    modelRequest(graph, { ...draft, objective: null }, true),
  ).toThrow(/objectif explicite/);
});

it("compiles, explicitly saves and rereads a DRAFT; no publication or job is implicit", async () => {
  const s = setup();
  await fillMinimum();
  expect(s.compile).not.toHaveBeenCalled();
  await compile();
  expect(
    s.compile.mock.calls[0]?.[1].model.objective.terms[0]?.coefficient,
  ).toBe("2.000000000000000001");
  expect(
    screen.queryByText("IR originale enregistrée"),
  ).not.toBeInTheDocument();
  saveStep();
  await screen.findByText("Modèle enregistré et relu.");
  expect(
    screen.getByRole("button", { name: "Enregistrer mon brouillon privé" }),
  ).toBeEnabled();
  expect(s.save).toHaveBeenCalledTimes(1);
  expect(s.submit).not.toHaveBeenCalled();
  expect(s.request).not.toHaveBeenCalled();
  expect(
    screen.getByRole("button", { name: "Publier le modèle" }),
  ).toBeVisible();
});

it.each(["VIEWER", "APPROVER"] as const)(
  "%s cannot open builder mutations",
  async (role) => {
    const s = setup({ ...organization, role });
    await screen.findByText(/Votre rôle permet de consulter/);
    expect(
      screen.queryByRole("button", { name: "Ajouter la variable" }),
    ).not.toBeInTheDocument();
    expect(s.compile).not.toHaveBeenCalled();
  },
);

it("BUILDER saves without a publication button", async () => {
  const s = setup({ ...organization, role: "BUILDER" });
  await fillMinimum();
  await compile();
  saveStep();
  await screen.findByText("Modèle enregistré et relu.");
  expect(
    screen.queryByRole("button", { name: "Publier le modèle" }),
  ).not.toBeInTheDocument();
  expect(s.submit).not.toHaveBeenCalled();
});

it("requires published graph and never restores UMB-1 variable preparations", async () => {
  const s = setup();
  s.client.graph = vi.fn().mockResolvedValue({ ...graph, state: "DRAFT" });
  s.rerender(view(s.client));
  // Separate mount loads the DRAFT response rather than reusing the previous request.
  s.unmount();
  render(view(s.client));
  await screen.findByText("Publication du graphe nécessaire.");
  expect(
    screen.queryByRole("button", { name: "Ajouter la variable" }),
  ).not.toBeInTheDocument();
  expect(
    screen.getByText(/Aucune variable n’est restaurée automatiquement/),
  ).toBeVisible();
});

it("edits invalidate compilation and require renewed provenance confirmation", async () => {
  const s = setup();
  await fillMinimum();
  await compile();
  fireEvent.click(
    screen.getByRole("button", { name: "1. Variables et imports" }),
  );
  input("Version du modèle et des fragments", "3");
  fireEvent.click(screen.getByRole("button", { name: "5. Compilation" }));
  expect(
    screen.queryByText("Modèle compilé — aucune résolution effectuée."),
  ).not.toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: "Valider et compiler sans résoudre" }),
  ).toBeDisabled();
  expect(s.save).not.toHaveBeenCalled();
});

it("freezes the canonical request after a lost response and gates repeated clicks", async () => {
  const s = setup();
  s.save.mockRejectedValueOnce(new Error("Réponse perdue"));
  await fillMinimum();
  await compile();
  saveStep();
  const retry = await screen.findByRole("button", {
    name: "Réessayer le même enregistrement de modèle",
  });
  await waitFor(() => expect(retry).toBeEnabled());
  fireEvent.click(retry);
  fireEvent.click(retry);
  await screen.findByText("Modèle enregistré et relu.");
  expect(s.save).toHaveBeenCalledTimes(2);
  expect(s.save.mock.calls[0]?.[1]).toEqual(s.save.mock.calls[1]?.[1]);
  expect(s.submit).not.toHaveBeenCalled();
});

it("a definitive version conflict unlocks correction and removes validation", async () => {
  const s = setup();
  s.save.mockRejectedValueOnce(new ApiError(409));
  await fillMinimum();
  await compile();
  saveStep();
  await screen.findByRole("alert");
  expect(
    screen.queryByRole("button", {
      name: "Réessayer le même enregistrement de modèle",
    }),
  ).not.toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: "1. Variables et imports" }),
  ).toBeEnabled();
});

it("ignores late preview after a tenant switch", async () => {
  const s = setup();
  let release!: (r: Schemas["ModelPreview"]) => void;
  s.compile.mockImplementation(
    () =>
      new Promise((resolve) => {
        release = resolve;
      }),
  );
  await fillMinimum();
  fireEvent.click(
    screen.getByRole("button", { name: "Valider et compiler sans résoudre" }),
  );
  const other = decode("OrganizationResponse", university.organization);
  s.client.artifacts = vi.fn().mockResolvedValue([]);
  s.rerender(view(s.client, other));
  await screen.findByText(/Aucun graphe/);
  await act(async () => release(report));
  expect(
    screen.queryByText("Modèle compilé — aucune résolution effectuée."),
  ).not.toBeInTheDocument();
  expect(s.save).not.toHaveBeenCalled();
});

it("accepts exact scientific compiled coefficients/RHS and rejects nonfinite output", () => {
  const doc = structuredClone(model.document);
  doc.dsl.objectives[0]!.terms[0]!.coefficient = "1E-18";
  doc.dsl.constraints[0]!.rhs = "1E+18";
  expect(decode("CompositionDocument", doc)).toEqual(doc);
  doc.dsl.constraints[0]!.rhs = "Infinity";
  expect(() => decode("CompositionDocument", doc)).toThrow();
});

it("matches server Text normalization in preview identity and rejects foreign responses", async () => {
  const client = new ApiClient();
  const fetcher = vi
    .fn()
    .mockResolvedValue(new Response(JSON.stringify(report), { status: 200 }));
  vi.stubGlobal("fetch", fetcher);
  const source = {
    ...model.document.organization_model,
    model_version: `\u0085${model.document.dsl.model_version}\u0085`,
  };
  await expect(
    client.previewModel(organization.id, {
      graph_snapshot_id: graph.id,
      model: source,
    }),
  ).resolves.toMatchObject({ content_hash: model.content_hash });
  fetcher.mockResolvedValueOnce(
    new Response(
      JSON.stringify({
        ...report,
        organization_id: university.organization.id,
      }),
      { status: 200 },
    ),
  );
  await expect(
    client.previewModel(organization.id, {
      graph_snapshot_id: graph.id,
      model: source,
    }),
  ).rejects.toThrow(/incompatible/);
});

it("opens a published model from a deep link without submitting a job", async () => {
  const client = new ApiClient();
  vi.spyOn(client, "model").mockResolvedValue(model);
  vi.spyOn(client, "jobs").mockResolvedValue({
    items: [],
    limit: 20,
    offset: 0,
  });
  const submit = vi.spyOn(client, "submitJob");
  render(
    <MemoryRouter
      initialEntries={[
        `/organizations/${organization.id}/execution?model=${model.id}`,
      ]}
    >
      <PresentationContext.Provider
        value={{ mode: "business", setMode: vi.fn() }}
      >
        <OptimizationCenter
          client={client}
          organization={organization}
          userId={model.created_by}
          models={[model]}
        />
      </PresentationContext.Provider>
    </MemoryRouter>,
  );
  await screen.findByRole("heading", { name: "Configurer la résolution" });
  expect(submit).not.toHaveBeenCalled();
});

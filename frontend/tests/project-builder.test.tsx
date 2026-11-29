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
import type {
  Department,
  GraphArtifact,
  GraphDocument,
  Organization,
  ProjectValidation,
} from "../src/api/types";
import { decode } from "../src/api/validation";
import { PresentationContext } from "../src/shared/presentation/context";
import { ProjectBuilder } from "../src/features/project-builder/ProjectBuilder";
import { ProjectStart } from "../src/features/project-builder/ProjectStart";
import {
  buildGraph,
  prepareVariables,
} from "../src/features/project-builder/draft";
import factory from "./fixtures/factory.json";
import university from "./fixtures/university.json";

vi.mock("../src/features/graph/GraphCanvas", () => ({
  GraphCanvas: () => <div data-testid="builder-canvas" />,
}));
afterEach(() => vi.unstubAllGlobals());
const organization = decode("OrganizationResponse", factory.organization),
  user = factory.model.created_by;
const departments: Department[] = [
  {
    id: "registered",
    key: "custom_team",
    name: "Équipe personnalisée",
    owner_user_id: user,
  },
];
function record(document: GraphDocument): GraphArtifact {
  return {
    ...decode("GraphArtifactResponse", factory.graph),
    state: "DRAFT",
    document,
    version: document.graph.organization.version,
  };
}
function report(document: GraphDocument): ProjectValidation {
  return {
    organization_id: organization.id,
    document_hash: "a".repeat(64),
    document,
    variables: [],
    validation_scope: "STRUCTURE_AND_VARIABLE_PREPARATION",
    variable_persistence: "LOCAL_ONLY",
    resource_status: "UNMODELED",
  };
}
function view(client: ApiClient, org: Organization = organization) {
  return (
    <MemoryRouter>
      <PresentationContext.Provider
        value={{ mode: "business", setMode: vi.fn() }}
      >
        <ProjectBuilder client={client} organization={org} userId={user} />
      </PresentationContext.Provider>
    </MemoryRouter>
  );
}
function setup() {
  const client = new ApiClient();
  vi.spyOn(client, "workspaces").mockResolvedValue({
    items: [],
    limit: 20,
    offset: 0,
  });
  vi.spyOn(client, "departments").mockResolvedValue(departments);
  vi.spyOn(client, "memberships").mockResolvedValue([
    {
      user_id: user,
      organization_id: organization.id,
      role: "ADMIN",
      active: true,
    },
  ]);
  const validate = vi
    .spyOn(client, "validateProject")
    .mockImplementation(async (_org, doc) => report(doc));
  let saved: GraphArtifact;
  const save = vi
    .spyOn(client, "saveProjectGraph")
    .mockImplementation(async (_org, doc) => (saved = record(doc)));
  vi.spyOn(client, "graph").mockImplementation(async () => saved);
  const request = vi.spyOn(client, "request");
  return { client, validate, save, request, ...render(view(client)) };
}
async function finalStep() {
  await screen.findByText("Départements enregistrés · serveur");
  for (let i = 1; i < 6; i++)
    fireEvent.click(screen.getByRole("button", { name: "Étape suivante" }));
  fireEvent.click(
    screen.getByRole("checkbox", { name: /Je confirme les données/ }),
  );
  fireEvent.click(
    screen.getByRole("button", {
      name: "Valider la structure et les variables",
    }),
  );
  await screen.findByText(/Structure et préparation des variables validées/);
}

it("saves and rereads only a graph DRAFT, without solving or automatic publication", async () => {
  const s = setup();
  const solve = vi.spyOn(s.client, "submitJob");
  await finalStep();
  expect(s.save).not.toHaveBeenCalled();
  fireEvent.click(
    screen.getByRole("button", { name: "Enregistrer le graphe DRAFT" }),
  );
  await screen.findByRole("region", { name: "Graphe enregistré" });
  expect(
    screen.getByRole("button", { name: "Enregistrer mon brouillon privé" }),
  ).toBeEnabled();
  expect(s.save).toHaveBeenCalledTimes(1);
  expect(solve).not.toHaveBeenCalled();
  expect(s.request).not.toHaveBeenCalled();
  expect(s.save.mock.calls[0]![1]).not.toHaveProperty("variables");
  fireEvent.click(
    screen.getByRole("button", { name: "Publier cette version" }),
  );
  expect(s.request).not.toHaveBeenCalled();
});
it.each(["VIEWER", "APPROVER"] as const)(
  "%s cannot create in the active tenant",
  async (role) => {
    const s = setup();
    s.rerender(view(s.client, { ...organization, role }));
    await screen.findByText(new RegExp(`Votre rôle ${role}`));
    expect(
      screen.queryByRole("button", { name: "Enregistrer le graphe DRAFT" }),
    ).toBeNull();
    expect(s.save).not.toHaveBeenCalled();
  },
);
it("BUILDER cannot register departments or publish", async () => {
  const s = setup();
  s.rerender(view(s.client, { ...organization, role: "BUILDER" }));
  await screen.findByText(/Seul ADMIN peut enregistrer/);
  expect(
    screen.queryByRole("button", { name: "Enregistrer ce département" }),
  ).toBeNull();
  await finalStep();
  fireEvent.click(
    screen.getByRole("button", { name: "Enregistrer le graphe DRAFT" }),
  );
  await screen.findByRole("region", { name: "Graphe enregistré" });
  expect(
    screen.queryByRole("button", { name: "Publier cette version" }),
  ).toBeNull();
});
it("drops late validation after switching tenant", async () => {
  const s = setup();
  let release!: (r: ProjectValidation) => void;
  s.validate.mockImplementation(
    () =>
      new Promise((r) => {
        release = r;
      }),
  );
  await screen.findByText("Départements enregistrés · serveur");
  for (let i = 1; i < 6; i++)
    fireEvent.click(screen.getByRole("button", { name: "Étape suivante" }));
  fireEvent.click(
    screen.getByRole("checkbox", { name: /Je confirme les données/ }),
  );
  fireEvent.click(
    screen.getByRole("button", {
      name: "Valider la structure et les variables",
    }),
  );
  const doc = s.validate.mock.calls[0]![1];
  s.rerender(
    view(s.client, decode("OrganizationResponse", university.organization)),
  );
  await act(async () => release(report(doc)));
  expect(
    screen.queryByText(/Structure et préparation des variables validées/),
  ).toBeNull();
});
it("editing a version revokes validation and declarative confirmation", async () => {
  const s = setup();
  await finalStep();
  fireEvent.change(screen.getByLabelText("Version du graphe"), {
    target: { value: "new" },
  });
  expect(
    screen.getByRole("button", { name: "Enregistrer le graphe DRAFT" }),
  ).toBeDisabled();
  expect(
    screen.getByRole("checkbox", { name: /Je confirme les données/ }),
  ).not.toBeChecked();
  expect(s.save).not.toHaveBeenCalled();
});
it("retries a lost save identically and suppresses double clicks", async () => {
  const s = setup();
  s.save.mockRejectedValueOnce(new Error("Réponse perdue"));
  await finalStep();
  const b = screen.getByRole("button", { name: "Enregistrer le graphe DRAFT" });
  fireEvent.click(b);
  fireEvent.click(b);
  await screen.findByText("Réponse perdue");
  expect(s.save).toHaveBeenCalledTimes(1);
  expect(
    screen.getByRole("button", { name: "Étape précédente" }),
  ).toBeDisabled();
  fireEvent.click(
    screen.getByRole("button", { name: "Réessayer le même enregistrement" }),
  );
  await screen.findByRole("region", { name: "Graphe enregistré" });
  expect(s.save.mock.calls[0]![1]).toEqual(s.save.mock.calls[1]![1]);
});
it("a definite conflict unlocks correction and requires new validation", async () => {
  const s = setup();
  s.save.mockRejectedValueOnce(new ApiError(409));
  await finalStep();
  fireEvent.click(
    screen.getByRole("button", { name: "Enregistrer le graphe DRAFT" }),
  );
  await waitFor(() =>
    expect(screen.getByLabelText("Version du graphe")).toBeEnabled(),
  );
  expect(
    screen.getByRole("button", { name: "Enregistrer le graphe DRAFT" }),
  ).toBeDisabled();
});
it("choosing an existing tenant never creates an organization", () => {
  const client = new ApiClient(),
    create = vi.spyOn(client, "request"),
    onContinue = vi.fn();
  render(
    <MemoryRouter>
      <ProjectStart
        client={client}
        organizations={[organization]}
        onContinue={onContinue}
        onRefresh={vi.fn()}
      />
    </MemoryRouter>,
  );
  fireEvent.change(screen.getByLabelText("Organisation existante"), {
    target: { value: organization.id },
  });
  fireEvent.click(
    screen.getByRole("button", { name: "Continuer dans cet espace" }),
  );
  expect(onContinue).toHaveBeenCalledWith(organization);
  expect(create).not.toHaveBeenCalled();
});
it("accepts the server's whitespace-normalized department label", async () => {
  const s = setup();
  s.request.mockResolvedValue({
    id: "new",
    key: "new_team",
    name: "Atelier libre",
    owner_user_id: null,
  });
  await screen.findByText("Départements enregistrés · serveur");
  fireEvent.change(screen.getByLabelText("Identifiant du département"), {
    target: { value: "new_team" },
  });
  fireEvent.change(screen.getByLabelText("Nom du département"), {
    target: { value: "  Atelier libre  " },
  });
  fireEvent.click(
    screen.getByRole("button", { name: "Enregistrer ce département" }),
  );
  await waitFor(() =>
    expect(screen.getByLabelText("Nom du département")).toHaveValue(""),
  );
  expect(screen.queryByRole("alert")).toBeNull();
});

it("local resources imply no consumption, coefficient or objective", () => {
  const doc = buildGraph(
    organization,
    departments,
    {},
    [
      {
        id: "pool",
        name: "Capacité partagée",
        owner: "custom_team",
        shared: [],
        capacity: "0.1234567890123456789",
        unit: "hour",
        parameter: "pool_capacity",
        constraint: "future_limit",
        version: "1",
        source: "synthetic",
      },
    ],
    [],
    "1",
    "snapshot",
    "synthetic",
    true,
  );
  expect(doc.shared_parameters.pool_capacity!.value).toBe(
    "0.1234567890123456789",
  );
  expect(doc).not.toHaveProperty("objective");
  expect(doc).not.toHaveProperty("resource_uses");
  expect(
    prepareVariables([
      {
        id: "x",
        name: "Charge",
        type: "CONTINUOUS",
        department: "custom_team",
        unit: "hour",
        lb: "1e-18",
        ub: "",
      },
    ])[0]!.variable.lb,
  ).toBe("1e-18");
});
it("accepts exact scientific OUTPUT decimals and rejects nonfinite text", () => {
  const doc = structuredClone(factory.graph.document);
  doc.shared_parameters.machine_capacity_hours.value = "1E-18";
  expect(
    decode("GraphCreate-Output", doc).shared_parameters.machine_capacity_hours!
      .value,
  ).toBe("1E-18");
  expect(
    decode("PreparedVariable-Output", {
      name: "Fraction",
      variable: {
        id: "x",
        type: "CONTINUOUS",
        lb: "1E-18",
        ub: null,
        unit: "1",
        department: "custom_team",
        indices: {},
      },
    }).variable.lb,
  ).toBe("1E-18");
  for (const invalid of ["NaN", "Infinity", "1e", "x"]) {
    doc.shared_parameters.machine_capacity_hours.value = invalid;
    expect(() => decode("GraphCreate-Output", doc)).toThrow();
  }
});
it("unit errors never echo arbitrary API text", async () => {
  const api = new ApiClient();
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          detail: [
            {
              loc: ["body", "document", "graph", "resources", 0, "unit"],
              msg: "PRIVATE_CANARY",
            },
          ],
        }),
        { status: 422 },
      ),
    ),
  );
  await expect(
    api.validateProject(
      organization.id,
      decode("GraphCreate-Output", factory.graph.document),
      [],
    ),
  ).rejects.toThrow("Unité refusée par le Brain");
});

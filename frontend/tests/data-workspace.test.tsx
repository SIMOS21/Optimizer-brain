import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";
import { useState } from "react";
import { ApiClient, ApiError } from "../src/api/client";
import type { Schemas } from "../src/api/types";
import { decode } from "../src/api/validation";
import { PrivateDraftPanel } from "../src/features/workspace/PrivateDraftPanel";
import {
  FormBufferProvider,
  type FormBuffers,
} from "../src/features/workspace/buffers";
import { DataWorkspace } from "../src/features/workspace/DataWorkspace";
import {
  useBufferedField,
  useBufferedState,
} from "../src/features/workspace/buffer-state";
import factory from "./fixtures/factory.json";
import university from "./fixtures/university.json";
import { ExpressionEditor } from "../src/features/model-builder/Forms";
import { emptyDraft } from "../src/features/model-builder/draft";

const org = decode("OrganizationResponse", factory.organization),
  graph = decode("GraphArtifactResponse", factory.graph);
const document: Schemas["StructureDraft-Input"] = {
  kind: "STRUCTURE_FORM",
  schema_version: "UMB3.1",
  step: 3,
  version: "1",
  snapshot: "incomplete",
  source: "synthetic:workspace",
  buffers: {
    resource: {
      id: "",
      name: "Ressource inachevée",
      owner: "",
      capacity: "-",
      unit: "",
      parameter: "",
      constraint: "",
      version: "1",
      source: "synthetic",
    },
  },
};
function saved(
  body: Schemas["WorkspaceSave"],
  revision = 1,
): Schemas["WorkspaceResponse"] {
  return {
    id: `revision-${revision}`,
    organization_id: org.id,
    created_by: factory.model.created_by,
    created_at: 1,
    key: body.key,
    title: body.title,
    revision,
    content_hash: "a".repeat(64),
    parent_content_hash: body.expected_content_hash,
    document: body.document,
  };
}
function bar(client: ApiClient, resume = vi.fn(), doc = document) {
  return {
    resume,
    ...render(
      <PrivateDraftPanel
        client={client}
        organization={org}
        document={doc}
        resume={resume}
      />,
    ),
  };
}
it("saves an incomplete form once on double click and never validates or publishes it", async () => {
  const client = new ApiClient();
  vi.spyOn(client, "workspaces").mockResolvedValue({
    items: [],
    limit: 20,
    offset: 0,
  });
  let resolve!: (v: Schemas["WorkspaceResponse"]) => void;
  const request = vi.spyOn(client, "request").mockImplementation(
    () =>
      new Promise((r) => {
        resolve = r;
      }),
  );
  const validate = vi.spyOn(client, "validateProject"),
    solve = vi.spyOn(client, "submitJob");
  bar(client);
  const button = screen.getByRole("button", {
    name: "Enregistrer mon brouillon privé",
  });
  fireEvent.click(button);
  fireEvent.click(button);
  expect(request).toHaveBeenCalledTimes(1);
  const body = request.mock.calls[0]![3] as Schemas["WorkspaceSave"];
  expect(body.document).toEqual(document);
  expect(body.expected_revision).toBe(0);
  expect(body.mutation_id).toBeTruthy();
  await act(async () => resolve(saved(body)));
  await screen.findByText(/Révision 1 enregistrée/);
  expect(validate).not.toHaveBeenCalled();
  expect(solve).not.toHaveBeenCalled();
  expect(JSON.stringify(body)).not.toContain('"confirmed"');
});
it("retries exactly the same mutation and frozen document after a lost response", async () => {
  const client = new ApiClient();
  vi.spyOn(client, "workspaces").mockResolvedValue({
    items: [],
    limit: 20,
    offset: 0,
  });
  const request = vi
    .spyOn(client, "request")
    .mockRejectedValueOnce(new Error("Réponse perdue"));
  const resume = vi.fn();
  const s = bar(client, resume);
  fireEvent.click(
    screen.getByRole("button", { name: "Enregistrer mon brouillon privé" }),
  );
  await screen.findByText("Réponse perdue");
  const first = request.mock.calls[0]![3] as Schemas["WorkspaceSave"];
  s.rerender(
    <PrivateDraftPanel
      client={client}
      organization={org}
      document={{ ...document, source: "new typing" }}
      resume={resume}
    />,
  );
  request.mockResolvedValueOnce(saved(first));
  fireEvent.click(
    screen.getByRole("button", { name: "Réessayer le même enregistrement" }),
  );
  await screen.findByText(/Révision 1 enregistrée/);
  expect(request.mock.calls[1]![3]).toEqual(first);
});
it("reports a concurrent revision conflict without overwriting the form", async () => {
  const client = new ApiClient();
  vi.spyOn(client, "workspaces").mockResolvedValue({
    items: [],
    limit: 20,
    offset: 0,
  });
  const request = vi
    .spyOn(client, "request")
    .mockRejectedValue(new ApiError(409, "WORKSPACE_STALE_REVISION"));
  const { resume } = bar(client);
  fireEvent.click(
    screen.getByRole("button", { name: "Enregistrer mon brouillon privé" }),
  );
  await screen.findByText(/a une nouvelle révision/);
  expect(resume).not.toHaveBeenCalled();
  expect(request).toHaveBeenCalledTimes(1);
  expect(screen.queryByText(/Révision 1 enregistrée/)).not.toBeInTheDocument();
});
it("resumes only a matching form and keeps consent outside the payload", async () => {
  const client = new ApiClient();
  const body: Schemas["WorkspaceSave"] = {
    key: "private",
    title: "Travail conservé",
    mutation_id: "synthetic_mutation",
    expected_revision: 0,
    expected_content_hash: null,
    document,
  };
  const record = saved(body);
  vi.spyOn(client, "workspaces").mockResolvedValue({
    items: [record],
    limit: 20,
    offset: 0,
  });
  const { resume } = bar(client);
  fireEvent.click(
    await screen.findByRole("button", {
      name: "Reprendre Travail conservé (révision 1)",
    }),
  );
  expect(resume).toHaveBeenCalledWith(document);
  expect(screen.getByText(/Formulaire repris/)).toBeInTheDocument();
  expect(record.document).not.toHaveProperty("confirmed");
});
it("ignores a workspace list arriving after its tenant component was unmounted", async () => {
  const client = new ApiClient();
  let resolve!: (value: Schemas["Page_WorkspaceResponse_"]) => void;
  vi.spyOn(client, "workspaces").mockImplementation(
    () =>
      new Promise((r) => {
        resolve = r;
      }),
  );
  const s = bar(client);
  s.unmount();
  await act(async () =>
    resolve({
      items: [
        saved({
          key: "private",
          title: "Ancien tenant",
          mutation_id: "synthetic_mutation",
          expected_revision: 0,
          expected_content_hash: null,
          document,
        }),
      ],
      limit: 20,
      offset: 0,
    }),
  );
  expect(screen.queryByText("Ancien tenant")).not.toBeInTheDocument();
});

function BufferFields() {
  const [name, setName] = useBufferedField("department", "name", ""),
    [owner, setOwner] = useBufferedField("department", "owner", "");
  const [variable, setVariable] = useBufferedState("variable", {
    name: "",
    lb: "",
  });
  return (
    <>
      <button
        onClick={() => {
          setName("Libellé");
          setOwner("owner");
        }}
      >
        Deux champs
      </button>
      <label>
        Borne inachevée
        <input
          value={variable.lb}
          onChange={(e) => setVariable((v) => ({ ...v, lb: e.target.value }))}
        />
      </label>
      <span>
        {name} · {owner}
      </span>
    </>
  );
}
function Buffers() {
  const [buffers, setBuffers] = useState<FormBuffers>({}),
    [mounted, setMounted] = useState(true);
  return (
    <FormBufferProvider values={buffers} change={setBuffers}>
      <button onClick={() => setMounted((v) => !v)}>Changer d’étape</button>
      {mounted && <BufferFields />}
      <output aria-label="Buffers">{JSON.stringify(buffers)}</output>
    </FormBufferProvider>
  );
}
function PrefilledExpression() {
  const [values, setValues] = useState<FormBuffers>({}),
    [mounted, setMounted] = useState(true);
  return (
    <FormBufferProvider values={values} change={setValues}>
      <button onClick={() => setMounted((x) => !x)}>
        Remonter l’expression
      </button>
      {mounted && (
        <ExpressionEditor
          kind="CONSTRAINT"
          graph={graph}
          draft={{
            ...emptyDraft(),
            source: "synthetic:prefilled",
            version: "7",
          }}
          accept={vi.fn()}
          cancel={vi.fn()}
        />
      )}
      <output aria-label="Provenance conservée">
        {JSON.stringify(values)}
      </output>
    </FormBufferProvider>
  );
}
it("retains untouched prefilled provenance and terms when saving a partially typed expression", () => {
  render(<PrefilledExpression />);
  fireEvent.change(screen.getByLabelText("Identifiant de l’expression"), {
    target: { value: "partial_rule" },
  });
  expect(screen.getByLabelText("Provenance conservée")).toHaveTextContent(
    '"source":"synthetic:prefilled"',
  );
  expect(screen.getByLabelText("Provenance conservée")).toHaveTextContent(
    '"version":"7"',
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Remonter l’expression" }),
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Remonter l’expression" }),
  );
  expect(screen.getByLabelText("Source de l’expression")).toHaveValue(
    "synthetic:prefilled",
  );
  expect(screen.getByLabelText("Version de l’expression")).toHaveValue("7");
  expect(screen.getByLabelText("Coefficient du terme 1")).toHaveValue("");
});
it("preserves simultaneous field updates and partial literals across step unmounts", () => {
  render(<Buffers />);
  fireEvent.click(screen.getByRole("button", { name: "Deux champs" }));
  fireEvent.change(screen.getByLabelText("Borne inachevée"), {
    target: { value: "-" },
  });
  expect(screen.getByLabelText("Buffers")).toHaveTextContent(
    '"name":"Libellé","owner":"owner"',
  );
  fireEvent.click(screen.getByRole("button", { name: "Changer d’étape" }));
  fireEvent.click(screen.getByRole("button", { name: "Changer d’étape" }));
  expect(screen.getByLabelText("Borne inachevée")).toHaveValue("-");
});
it("keeps imported cell text inert and requires confirmation before persistence", async () => {
  const client = new ApiClient();
  vi.spyOn(client, "artifacts").mockResolvedValue([graph]);
  vi.spyOn(client, "graph").mockResolvedValue(graph);
  const request = vi
    .spyOn(client, "request")
    .mockImplementation(async (_path, schema) => {
      if (schema === "Page_DataSummary_")
        return { items: [], limit: 20, offset: 0 };
      if (schema === "CsvFilePreview")
        return {
          headers: ["id", "value"],
          sample: [["custom", "<img src=x onerror=alert(1)>"]],
          rows: 1,
          file_hash: "b".repeat(64),
        };
      if (schema === "DataImportPreview")
        return {
          organization_id: org.id,
          source_graph_id: graph.id,
          source_graph_hash: graph.content_hash,
          preview_hash: "c".repeat(64),
          report: {
            valid: true,
            entries: [],
            errors: [],
            quality: {
              rows: 1,
              valid_rows: 1,
              invalid_rows: 0,
              error_count: 0,
              errors_truncated: false,
            },
            file_hash: "b".repeat(64),
            headers: ["id", "value"],
            sample: [],
          },
        };
      throw new Error(`Unexpected schema ${schema}`);
    });
  render(
    <MemoryRouter>
      <DataWorkspace client={client} organization={org} />
    </MemoryRouter>,
  );
  fireEvent.change(
    await screen.findByLabelText("Structure source de l’import"),
    { target: { value: graph.id } },
  );
  const file = new File(["id,value\ncustom,3\n"], "synthetic.csv", {
    type: "text/csv",
  });
  Object.defineProperty(file, "arrayBuffer", {
    value: async () => new TextEncoder().encode("id,value\ncustom,3\n").buffer,
  });
  fireEvent.change(await screen.findByLabelText("Fichier CSV"), {
    target: { files: [file] },
  });
  await waitFor(() =>
    expect(
      screen.getByRole("button", { name: "Lire les colonnes CSV" }),
    ).toBeEnabled(),
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Lire les colonnes CSV" }),
  );
  await screen.findByText("<img src=x onerror=alert(1)>");
  expect(screen.queryByRole("img")).not.toBeInTheDocument();
  for (const [label, value] of [
    ["Identifiant du snapshot", "custom_data"],
    ["Version des données", "1"],
    ["Source des données", "synthetic"],
    ["Unité explicite", "1"],
  ])
    fireEvent.change(screen.getByLabelText(label!), { target: { value } });
  fireEvent.change(screen.getByLabelText("Colonne · Identifiant"), {
    target: { value: "id" },
  });
  fireEvent.change(screen.getByLabelText("Colonne · Valeur"), {
    target: { value: "value" },
  });
  fireEvent.click(
    screen.getByRole("button", { name: "Valider les lignes et le mapping" }),
  );
  const save = await screen.findByRole("button", {
    name: "Créer le snapshot immuable",
  });
  expect(save).toBeDisabled();
  expect(
    request.mock.calls.filter((c) => c[1] === "DataResponse"),
  ).toHaveLength(0);
});
it("hides the import form from a viewer and resets data on tenant changes", async () => {
  const client = new ApiClient();
  vi.spyOn(client, "artifacts").mockResolvedValue([]);
  let resolve!: (v: unknown) => void;
  vi.spyOn(client, "request").mockImplementation((_path, schema) =>
    schema === "Page_DataSummary_"
      ? new Promise((r) => {
          resolve = r;
        })
      : Promise.reject(new Error("Unexpected")),
  );
  const s = render(
    <MemoryRouter>
      <DataWorkspace
        client={client}
        organization={{ ...org, role: "VIEWER" }}
      />
    </MemoryRouter>,
  );
  expect(
    screen.queryByLabelText("Structure source de l’import"),
  ).not.toBeInTheDocument();
  const oldResolve = resolve;
  s.rerender(
    <MemoryRouter>
      <DataWorkspace
        client={client}
        organization={decode("OrganizationResponse", university.organization)}
      />
    </MemoryRouter>,
  );
  await act(async () =>
    oldResolve({
      items: [{ ...factory.model, key: "PRIVATE_OLD_TENANT" }],
      limit: 20,
      offset: 0,
    }),
  );
  expect(screen.queryByText(/PRIVATE_OLD_TENANT/)).not.toBeInTheDocument();
});

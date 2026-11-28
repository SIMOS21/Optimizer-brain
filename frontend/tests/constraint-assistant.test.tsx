import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { ApiClient } from "../src/api/client";
import { decode } from "../src/api/validation";
import { ConstraintAssistant } from "../src/features/assistant/ConstraintAssistant";
import { PresentationContext } from "../src/shared/presentation/context";
import type { FormulationResult, Organization } from "../src/api/types";
import factory from "./fixtures/factory.json";
import university from "./fixtures/university.json";
import data from "./fixtures/formulation-factory.json";
import uni from "./fixtures/formulation-university.json";

afterEach(() => vi.unstubAllGlobals());
const preview = () =>
  decode("FormulationPreview", structuredClone(data.preview));
const result = () => decode("FormulationResult", structuredClone(data.result));
function view(
  api: ApiClient,
  organization: Organization = factory.organization as Organization,
) {
  return (
    <MemoryRouter>
      <PresentationContext.Provider
        value={{ mode: "business", setMode: vi.fn() }}
      >
        <ConstraintAssistant client={api} organization={organization} />
      </PresentationContext.Provider>
    </MemoryRouter>
  );
}
function setup() {
  const api = new ApiClient();
  vi.spyOn(api, "artifacts").mockResolvedValue([
    decode("ArtifactResponse", factory.model),
  ]);
  const prepare = vi
    .spyOn(api, "formulationPreview")
    .mockResolvedValue(preview());
  const send = vi.spyOn(api, "formulate").mockResolvedValue(result());
  return { api, prepare, send, ...render(view(api)) };
}
async function select() {
  await screen.findByRole("option", { name: new RegExp(factory.model.key) });
  fireEvent.change(screen.getByLabelText("Modèle publié de référence"), {
    target: { value: factory.model.id },
  });
}
async function prepare() {
  await select();
  fireEvent.change(screen.getByLabelText("Votre demande en français"), {
    target: { value: data.preview.source.message },
  });
  fireEvent.click(
    screen.getByRole("button", { name: "Prévisualiser la demande" }),
  );
  await screen.findByRole("checkbox");
}
async function send() {
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(
    screen.getByRole("button", { name: "Envoyer cette demande à NVIDIA" }),
  );
}

it("requires exact outbound preview and fresh consent, never writes or solves", async () => {
  const s = setup();
  const solve = vi.spyOn(s.api, "submitJob");
  await prepare();
  expect(
    screen.getByRole("button", { name: "Envoyer cette demande à NVIDIA" }),
  ).toBeDisabled();
  expect(s.send).not.toHaveBeenCalled();
  await send();
  await screen.findByTestId("proposal-expression");
  expect(screen.getByText(/Impact inconnu/)).toBeVisible();
  expect(solve).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Corriger" }));
  expect(screen.getByLabelText("Votre demande en français")).toHaveValue(
    data.preview.source.message,
  );
  expect(screen.queryByRole("checkbox")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Rejeter" }));
  expect(screen.getByText("Proposition rejetée localement")).toBeVisible();
});
it.each(["DISABLED", "MISSING_API_KEY", "NOT_AUTHORIZED"] as const)(
  "%s permits local preview only",
  async (availability) => {
    const s = setup();
    s.prepare.mockResolvedValue({ ...preview(), enabled: false, availability });
    await prepare();
    expect(screen.getByRole("checkbox")).toBeDisabled();
    expect(s.send).not.toHaveBeenCalled();
  },
);
it("local clarification has no outbound call and includes only the active intent in follow-up", async () => {
  const s = setup();
  s.prepare.mockResolvedValueOnce({
    ...preview(),
    clarifications: ["Quelle borne exacte ?"],
  });
  await select();
  fireEvent.change(screen.getByLabelText("Votre demande en français"), {
    target: { value: "qty_A au plus" },
  });
  fireEvent.click(
    screen.getByRole("button", { name: "Prévisualiser la demande" }),
  );
  await screen.findAllByText("Quelle borne exacte ?");
  expect(s.send).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText("Votre demande en français"), {
    target: { value: "30 unités" },
  });
  fireEvent.click(
    screen.getByRole("button", { name: "Prévisualiser la demande" }),
  );
  await screen.findByRole("checkbox");
  expect(s.prepare.mock.calls[1]![1].message).toBe(
    "qty_A au plus\nPrécision : 30 unités",
  );
});
it("drops late responses and consent on tenant switch", async () => {
  const s = setup();
  let release!: (r: FormulationResult) => void;
  s.send.mockImplementation(
    () =>
      new Promise((r) => {
        release = r;
      }),
  );
  await prepare();
  await send();
  s.rerender(view(s.api, university.organization as Organization));
  expect(screen.queryByRole("checkbox")).toBeNull();
  await act(async () => release(result()));
  expect(screen.queryByTestId("proposal-expression")).toBeNull();
});
it("drops late responses on source model switch and suppresses repeated sends", async () => {
  const s = setup();
  let release!: (r: FormulationResult) => void;
  s.send.mockImplementation(
    () =>
      new Promise((r) => {
        release = r;
      }),
  );
  await prepare();
  fireEvent.click(screen.getByRole("checkbox"));
  const button = screen.getByRole("button", {
    name: "Envoyer cette demande à NVIDIA",
  });
  fireEvent.click(button);
  fireEvent.click(button);
  expect(s.send).toHaveBeenCalledTimes(1);
  fireEvent.change(screen.getByLabelText("Modèle publié de référence"), {
    target: { value: "" },
  });
  await act(async () => release(result()));
  expect(screen.queryByTestId("proposal-expression")).toBeNull();
});
it("displays controlled errors without automatic retry", async () => {
  const s = setup();
  s.send.mockRejectedValue(new Error("NVIDIA indisponible"));
  await prepare();
  await send();
  await screen.findByText("NVIDIA indisponible");
  expect(s.send).toHaveBeenCalledTimes(1);
});
it.each([
  ["factory", data],
  ["university", uni],
] as const)("validates the %s server proposal schema", (_sector, f) => {
  expect(
    decode("FormulationResult", f.result).proposal?.constraint.approved,
  ).toBe(false);
});
it.each(["organization_id", "context_hash"] as const)(
  "client rejects mismatched %s",
  async (field) => {
    const api = new ApiClient();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ ...data.result, [field]: "wrong" }), {
          status: 200,
        }),
      ),
    );
    await expect(
      api.formulate(data.preview.organization_id, preview()),
    ).rejects.toThrow();
  },
);

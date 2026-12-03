import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";
import { ApiClient } from "../src/api/client";
import type { ChangePolicy, SensitivityStudy } from "../src/api/types";
import { decode } from "../src/api/validation";
import { SensitivityLab } from "../src/features/sensitivity/SensitivityLab";
import factory from "./fixtures/factory.json";

const organization = decode("OrganizationResponse", factory.organization);
const model = decode("ArtifactResponse", { ...factory.model, document: null });
const run = decode("ArtifactResponse", { ...factory.run, document: null });

function policy(): ChangePolicy {
  return {
    id: "approved-policy",
    organization_id: organization.id,
    key: "capacity",
    version: "1",
    created_by: "owner",
    created_at: 10,
    content_hash: "a".repeat(64),
    state: "PUBLISHED",
    published_by: "owner",
    published_at: 11,
    usable: true,
    unavailability_reasons: [],
    approvals: [],
    document: {
      schema_version: "5B.2",
      id: "approved-policy",
      organization_id: organization.id,
      author_id: "owner",
      key: "capacity",
      version: "1",
      name: "Approved capacity",
      reason: "Synthetic approved range",
      source_model_version_id: model.id,
      source_content_hash: model.content_hash,
      rules: [
        {
          id: "delivery",
          target: {
            kind: "RESOURCE_CAPACITY",
            parameter_id: "delivery_capacity_units",
            resource_id: "logistics_resource",
            fragment_id: null,
            path: "shared_parameters.delivery_capacity_units.value",
          },
          operation: "SET",
          domain: "INTEGER",
          unit: "unit",
          minimum: "40",
          maximum: "70",
          owner_department: "logistics",
          owner_user_id: "owner",
          allowed_user_ids: ["builder"],
          approval: "OWNER_ACK_AND_PUBLICATION",
        },
      ],
    },
  };
}

function study(): SensitivityStudy {
  return {
    id: "study-id",
    organization_id: organization.id,
    key: "sensitivity_test",
    name: "Capacity sensitivity",
    reason: "Test approved values",
    created_by: "builder",
    created_at: 20,
    content_hash: "b".repeat(64),
    source_model_version_id: model.id,
    baseline_run_id: run.id,
    policy_version_id: "approved-policy",
    rule_id: "delivery",
    unit: "unit",
    points: ["45", "60"].map((value, index) => ({
      index,
      value,
      unit: "unit",
      scenario_id: `scenario-${index}`,
      model_version_id: `derived-${index}`,
      graph_snapshot_id: `graph-${index}`,
      graph_state: "DRAFT",
      model_state: "DRAFT",
      job_id: null,
      job_state: null,
      job_error: null,
      solver_status: null,
      run_id: null,
      comparison: null,
      diagnostics: null,
    })),
  };
}

it("submits exact user-entered variations and never invents results", async () => {
  const client = new ApiClient();
  const randomUuid = vi
    .spyOn(crypto, "randomUUID")
    .mockReturnValueOnce("01234567-89ab-cdef-0123-456789abcdef")
    .mockReturnValueOnce("fedcba98-7654-3210-fedc-ba9876543210");
  let studies: SensitivityStudy[] = [];
  vi.spyOn(client, "artifacts").mockImplementation(async (_org, kind) =>
    kind === "model-versions" ? [model] : [run],
  );
  vi.spyOn(client, "changePolicies").mockResolvedValue({
    items: [policy()],
    limit: 50,
    offset: 0,
  });
  vi.spyOn(client, "sensitivityStudies").mockImplementation(async () => ({
    items: studies,
    limit: 50,
    offset: 0,
  }));
  const create = vi
    .spyOn(client, "createSensitivityStudy")
    .mockImplementation(async () => {
      const created = study();
      studies = [created];
      return created;
    });

  render(
    <MemoryRouter>
      <SensitivityLab
        client={client}
        organization={{ ...organization, role: "BUILDER" }}
        userId="builder"
      />
    </MemoryRouter>,
  );

  await screen.findByText("Aucune étude de sensibilité enregistrée.");
  fireEvent.change(screen.getByLabelText("Modèle publié"), {
    target: { value: model.id },
  });
  fireEvent.change(screen.getByLabelText("Run de référence vérifié"), {
    target: { value: run.id },
  });
  fireEvent.change(screen.getByLabelText("Politique de variation approuvée"), {
    target: { value: "approved-policy" },
  });
  fireEvent.change(screen.getByLabelText("Paramètre autorisé"), {
    target: { value: "delivery" },
  });
  fireEvent.change(
    screen.getByPlaceholderText("45, 50, 55, 60"),
    { target: { value: "45, 50, 60" } },
  );
  fireEvent.click(screen.getByRole("button", { name: "Créer les scénarios dérivés" }));

  await waitFor(() => expect(create).toHaveBeenCalledOnce());
  expect(create).toHaveBeenCalledWith(
    organization.id,
    expect.objectContaining({
      source_model_version_id: model.id,
      baseline_run_id: run.id,
      policy_version_id: "approved-policy",
      rule_id: "delivery",
      key: "sensitivity_0123456789abcdef0123456789abcdef",
      values: ["45", "50", "60"],
    }),
  );
  await waitFor(() => expect(randomUuid).toHaveBeenCalledTimes(2));
  expect(await screen.findAllByText("Capacity sensitivity")).toHaveLength(2);
  expect(
    screen.getByText(
      "La courbe apparaîtra uniquement pour les variations ayant un résultat vérifié et comparable.",
    ),
  ).toBeInTheDocument();
  expect(screen.queryByText("Objectif observé :")).not.toBeInTheDocument();
});

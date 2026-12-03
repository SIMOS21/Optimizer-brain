import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";
import { ApiClient } from "../src/api/client";
import type { Organization } from "../src/api/types";
import { NvidiaGovernance } from "../src/features/organizations/NvidiaGovernance";

const organization: Organization = {
  id: "org-nvidia",
  key: "nvidia_org",
  name: "Organisation NVIDIA",
  role: "ADMIN",
};

it("renders explicit NVIDIA activation and export controls", async () => {
  const client = new ApiClient();
  vi.spyOn(client, "nvidiaPolicy").mockResolvedValue({
    organization_id: organization.id,
    enabled: false,
    model: "nvidia/nemotron-3.5-lightning-30b-a3b",
    calls_per_hour: 20,
    max_tokens: 512,
    consent_version: "1",
    revision: 0,
    updated_by: "",
    updated_at: 0,
    configured: false,
    has_api_key: true,
  });
  vi.spyOn(client, "nvidiaExports").mockResolvedValue({
    items: [],
    limit: 50,
    offset: 0,
  });

  render(
    <MemoryRouter>
      <NvidiaGovernance client={client} organization={organization} />
    </MemoryRouter>,
  );

  await waitFor(() =>
    expect(screen.getByText("Exporter explicitement un artefact")).toBeInTheDocument(),
  );
  expect(screen.getByText("Aucun artefact autorisé.")).toBeInTheDocument();
  expect(screen.getByRole("checkbox")).not.toBeChecked();
});

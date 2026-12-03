import { expect, test, type Page } from "@playwright/test";
import { factory, university } from "./support/fixtures";
import { navigateOrganization, selectOrganization } from "./support/navigation";

async function login(page: Page, role = "admin") {
  await page.goto("/");
  await page.getByLabel("Identifiant", { exact: true }).fill(`studio_demo_${role}`);
  await page
    .getByLabel("Mot de passe", { exact: true })
    .fill(process.env.BRAIN_DEMO_PASSWORD!);
  await page.getByRole("button", { name: "Accéder au workspace" }).click();
  await expect(
    page.getByRole("heading", { name: "Votre espace de décision" }),
  ).toBeVisible();
}

async function setEnabled(page: Page, organizationId: string, enabled: boolean) {
  const activation = page.getByRole("checkbox", {
    name: "Autoriser les assistants NVIDIA pour cette organisation",
  });
  const response = page.waitForResponse(
    (candidate) =>
      candidate.url().endsWith(
        `/api/v1/organizations/${organizationId}/nvidia/policy`,
      ) && candidate.request().method() === "PUT",
  );
  await activation.click();
  expect((await response).status()).toBe(200);
  if (enabled) await expect(activation).toBeChecked();
  else await expect(activation).not.toBeChecked();
}

test("NVIDIA tenant policy, explicit export, revocation, permissions and isolation", async ({
  page,
}) => {
  await login(page);
  await selectOrganization(page, factory.organization.id);
  await navigateOrganization(page, "Administration NVIDIA");

  const model = factory.model;
  const adminLogin = await page.request.post("/api/v1/auth/login", {
    data: {
      username: "studio_demo_admin",
      password: process.env.BRAIN_DEMO_PASSWORD!,
    },
  });
  expect(adminLogin.status()).toBe(200);
  const adminToken = (await adminLogin.json()).access_token as string;
  const viewerLogin = await page.request.post("/api/v1/auth/login", {
    data: {
      username: "studio_demo_viewer",
      password: process.env.BRAIN_DEMO_PASSWORD!,
    },
  });
  expect(viewerLogin.status()).toBe(200);
  const viewerToken = (await viewerLogin.json()).access_token as string;

  await setEnabled(page, factory.organization.id, false);
  await setEnabled(page, factory.organization.id, true);

  const policyUrl = `/api/v1/organizations/${factory.organization.id}/nvidia/policy`;
  const policyResponse = await page.request.get(policyUrl, {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  expect(policyResponse.status()).toBe(200);
  const policy = await policyResponse.json();
  const auditItems: { action: string; created_at: number }[] = [];
  let auditOffset = 0;
  while (true) {
    const auditResponse = await page.request.get(
      `/api/v1/organizations/${factory.organization.id}/audit-events?limit=100&offset=${auditOffset}`,
      { headers: { Authorization: `Bearer ${adminToken}` } },
    );
    expect(auditResponse.status()).toBe(200);
    const pageData = (await auditResponse.json()) as {
      items: { action: string; created_at: number }[];
    };
    auditItems.push(...pageData.items);
    auditOffset += pageData.items.length;
    if (pageData.items.length < 100) break;
  }
  const recentReservations = auditItems.filter(
    (item) =>
      item.action === "llm.request.reserved" &&
      item.created_at >= Math.floor(Date.now() / 1000) - 3600,
  ).length;
  const quota = recentReservations + 1;
  expect(quota).toBeLessThanOrEqual(100);
  const quotaUpdate = await page.request.put(policyUrl, {
    headers: { Authorization: `Bearer ${adminToken}` },
    data: {
      enabled: true,
      model: policy.model,
      calls_per_hour: quota,
      max_tokens: policy.max_tokens,
      consent_version: policy.consent_version,
    },
  });
  expect(quotaUpdate.status()).toBe(200);
  expect((await quotaUpdate.json()).calls_per_hour).toBe(quota);

  await page.getByRole("combobox", { name: "Type", exact: true }).selectOption("MODEL");
  await page
    .getByLabel("Identifiant exact", { exact: true })
    .fill(model.id);
  await page
    .getByLabel("Empreinte exacte", { exact: true })
    .fill(model.content_hash);
  await page.getByRole("combobox", { name: "Assistant autorisé" }).selectOption("BOTH");

  const exportList = await page.request.get(
    `/api/v1/organizations/${factory.organization.id}/nvidia/exports`,
    { headers: { Authorization: `Bearer ${adminToken}` } },
  );
  expect(exportList.status()).toBe(200);
  const items = (await exportList.json()).items as {
    id: string;
    artifact_type: string;
    artifact_id: string;
    content_hash: string;
    active: boolean;
  }[];
  const seededExport = items.find(
    (item) =>
      item.artifact_type === "MODEL" &&
      item.artifact_id === model.id &&
      item.content_hash === model.content_hash &&
      item.active,
  );
  if (!seededExport) throw new Error("Synthetic model export is missing");
  const seededRow = page
    .getByRole("row")
    .filter({ hasText: model.id })
    .filter({ hasText: "Actif" });
  const seededRevoke = page.waitForResponse(
    (candidate) =>
      candidate.url().endsWith(
        `/nvidia/exports/${seededExport.id}/revoke`,
      ) && candidate.request().method() === "POST",
  );
  await seededRow.getByRole("button", { name: "Révoquer" }).click();
  expect((await seededRevoke).status()).toBe(200);
  await expect(
    page.getByRole("row").filter({ hasText: model.id }).filter({ hasText: "Révoqué" }).first(),
  ).toBeVisible();

  const previewUrl = `/api/v1/organizations/${factory.organization.id}/assistant/preview`;
  const explanationUrl = `/api/v1/organizations/${factory.organization.id}/assistant/explain`;
  const deniedPreview = await page.request.post(previewUrl, {
    headers: { Authorization: `Bearer ${viewerToken}` },
    data: { run_id: factory.run.id },
  });
  expect(deniedPreview.status()).toBe(200);
  const deniedContext = (await deniedPreview.json()) as { context_hash: string };
  const deniedExplanation = await page.request.post(explanationUrl, {
    headers: { Authorization: `Bearer ${viewerToken}` },
    data: {
      run_id: factory.run.id,
      context_hash: deniedContext.context_hash,
      consent_to_external_processing: true,
    },
  });
  expect(deniedExplanation.status()).toBe(403);

  await page.getByRole("button", { name: "Autoriser l’export" }).click();

  const modelRows = page.getByRole("row").filter({ hasText: model.id });
  const activeRow = modelRows.filter({ hasText: "Actif" });
  await expect(activeRow).toContainText("MODEL");
  await expect(activeRow).toContainText("BOTH");
  await expect(activeRow).toContainText("Actif");
  const viewerGrant = await page.request.post(
    `/api/v1/organizations/${factory.organization.id}/nvidia/exports`,
    {
      headers: { Authorization: `Bearer ${viewerToken}` },
      data: {
        artifact_type: "MODEL",
        artifact_id: model.id,
        content_hash: model.content_hash,
        purpose: "BOTH",
      },
    },
  );
  expect(viewerGrant.status()).toBe(403);

  const authorizedPreview = await page.request.post(previewUrl, {
    headers: { Authorization: `Bearer ${viewerToken}` },
    data: { run_id: factory.run.id },
  });
  expect(authorizedPreview.status()).toBe(200);
  const authorizedContext = (await authorizedPreview.json()) as {
    context_hash: string;
    enabled: boolean;
  };
  expect(authorizedContext.enabled).toBe(true);
  const authorizedExplanation = await page.request.post(explanationUrl, {
    headers: { Authorization: `Bearer ${viewerToken}` },
    data: {
      run_id: factory.run.id,
      context_hash: authorizedContext.context_hash,
      consent_to_external_processing: true,
    },
  });
  expect(authorizedExplanation.status()).toBe(200);
  const quotaExceeded = await page.request.post(explanationUrl, {
    headers: { Authorization: `Bearer ${viewerToken}` },
    data: {
      run_id: factory.run.id,
      context_hash: authorizedContext.context_hash,
      consent_to_external_processing: true,
    },
  });
  expect(quotaExceeded.status()).toBe(429);

  const viewerWrite = await page.request.put(
    policyUrl,
    {
      headers: { Authorization: `Bearer ${viewerToken}` },
      data: {
        enabled: false,
        model: "nvidia/nemotron-3.5-lightning-30b-a3b",
        calls_per_hour: 20,
        max_tokens: 512,
        consent_version: "1",
      },
    },
  );
  expect(viewerWrite.status()).toBe(403);

  const currentExports = await page.request.get(
    `/api/v1/organizations/${factory.organization.id}/nvidia/exports`,
    { headers: { Authorization: `Bearer ${adminToken}` } },
  );
  const authorizedExports = (await currentExports.json()).items as {
    id: string;
    artifact_id: string;
    active: boolean;
  }[];
  const matching = authorizedExports.find(
    (item) => item.artifact_id === model.id && item.active,
  );
  if (!matching) throw new Error("Explicit model export was not persisted");
  const crossTenantRevoke = await page.request.post(
    `/api/v1/organizations/${university.organization.id}/nvidia/exports/${matching.id}/revoke`,
    { headers: { Authorization: `Bearer ${adminToken}` } },
  );
  expect(crossTenantRevoke.status()).toBe(404);

  const revokeResponse = page.waitForResponse(
    (candidate) =>
      candidate.url().endsWith(
        `/nvidia/exports/${matching.id}/revoke`,
      ) && candidate.request().method() === "POST",
  );
  await activeRow.getByRole("button", { name: "Révoquer" }).click();
  expect((await revokeResponse).status()).toBe(200);
  await expect(modelRows.filter({ hasText: "Révoqué" }).first()).toBeVisible();
  await setEnabled(page, factory.organization.id, false);
});

test("late NVIDIA policy response cannot leak across organization switch", async ({
  page,
}) => {
  await login(page);
  await selectOrganization(page, factory.organization.id);
  let releasePolicy!: () => void;
  let entered!: () => void;
  const policyEntered = new Promise<void>((resolve) => {
    entered = resolve;
  });
  const policyGate = new Promise<void>((resolve) => {
    releasePolicy = resolve;
  });
  await page.route(
    `**/api/v1/organizations/${factory.organization.id}/nvidia/policy`,
    async (route) => {
      if (route.request().method() === "GET") {
        entered();
        await policyGate;
      }
      await route.continue();
    },
  );
  try {
    await navigateOrganization(page, "Administration NVIDIA");
    await policyEntered;
    await selectOrganization(page, university.organization.id);
    await navigateOrganization(page, "Administration NVIDIA");
    await expect(
      page.getByRole("heading", { name: "Assistant externe de cette organisation" }),
    ).toBeVisible();
    releasePolicy();
    await expect(
      page.getByRole("heading", { name: "Assistant externe de cette organisation" }),
    ).toBeVisible();
    await expect(page.getByText(factory.organization.name, { exact: true })).toHaveCount(0);
  } finally {
    releasePolicy();
  }
});

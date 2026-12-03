import { expect, test } from "@playwright/test";
import { factory } from "./support/fixtures";
import { navigateOrganization, selectOrganization } from "./support/navigation";
import { startWorker, stopWorker } from "./support/worker";
import type { ChangePolicy, SensitivityStudy } from "../../src/api/types";

test("factory sensitivity variations are published, solved and independently verified", async ({
  page,
}) => {
  test.setTimeout(90000);
  if (!process.env.BRAIN_DEMO_PASSWORD)
    throw new Error("Synthetic password required");
  let authorizationHeader: string | undefined;
  page.on("request", (request) => {
    const authorization = request.headers().authorization;
    if (authorization?.startsWith("Bearer ")) authorizationHeader = authorization;
  });
  await page.goto("/");
  await page.getByLabel("Identifiant", { exact: true }).fill("studio_demo_admin");
  await page
    .getByLabel("Mot de passe", { exact: true })
    .fill(process.env.BRAIN_DEMO_PASSWORD);
  const me = page.waitForResponse((response) =>
    new URL(response.url()).pathname.endsWith("/auth/me"),
  );
  await page.getByRole("button", { name: "Accéder au workspace" }).click();
  const user = (await (await me).json()) as { id: string };
  await selectOrganization(page, factory.organization.id);

  await navigateOrganization(page, "Scénarios");
  await page
    .getByText("Nouvelle politique de changement", { exact: true })
    .click();
  await page
    .getByLabel("Référence de la politique")
    .selectOption(factory.model.id);
  const editor = page.getByTestId("policy-editor");
  const parameter = "delivery_capacity_units";
  const resource = factory.graph.document.graph.resources.find(
    (item) => item.capacity.parameter === parameter,
  );
  if (!resource) throw new Error("Factory capacity fixture is missing");
  await editor.getByLabel("Cible autorisée").selectOption({
    label: `RESOURCE_CAPACITY · ${resource.id} · unit`,
  });
  const suffix = `sensitivity_${Date.now()}`;
  for (const [label, value] of [
    ["Clé de politique", `policy_${suffix}`],
    ["Version de politique", "1"],
    ["Nom de politique", `Sensitivity ${suffix}`],
    ["Justification de politique", "Synthetic sensitivity acceptance range"],
    ["Valeur minimale autorisée", "40"],
    ["Valeur maximale autorisée", "70"],
  ] as const)
    await editor.getByLabel(label).fill(value);
  await editor.getByLabel("Domaine autorisé").selectOption("INTEGER");
  await expect(editor.getByLabel("Responsable nommé")).toHaveValue(user.id);
  await editor
    .getByRole("checkbox", { name: `${user.id} · ADMIN`, exact: true })
    .check();
  const policyResponse = page.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      new URL(response.url()).pathname.endsWith("/scenario-change-policies"),
  );
  await editor
    .getByRole("button", { name: "Créer la politique en brouillon" })
    .click();
  const createdPolicy = await policyResponse;
  expect(createdPolicy.status()).toBe(201);
  const policy = (await createdPolicy.json()) as ChangePolicy;
  const rule = policy.document.rules[0];
  if (!rule) throw new Error("Sensitivity policy rule is missing");
  const policyCard = page.locator("article").filter({
    has: page.getByRole("heading", {
      name: `Sensitivity ${suffix} · policy_${suffix} / 1`,
      exact: true,
    }),
  });
  await policyCard
    .getByRole("button", { name: "Donner mon accord de responsable" })
    .click();
  await expect(policyCard).toContainText(`Accords enregistrés : ${user.id}`);
  await policyCard.getByRole("button", { name: "Publier la politique" }).click();
  await expect(policyCard).toContainText("utilisable");

  await navigateOrganization(page, "Sensitivity Lab");
  await page.getByLabel("Modèle publié").selectOption(factory.model.id);
  await page
    .getByLabel("Run de référence vérifié")
    .selectOption(factory.run.id);
  await page
    .getByLabel("Politique de variation approuvée")
    .selectOption(policy.id);
  await page.getByLabel("Paramètre autorisé").selectOption(rule.id);
  await page
    .getByLabel("Valeurs à tester (séparées par des virgules)")
    .fill("45, 60");
  const studyResponse = page.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      new URL(response.url()).pathname.endsWith("/sensitivity-studies"),
  );
  await page.getByRole("button", { name: "Créer les scénarios dérivés" }).click();
  const createdStudyResponse = await studyResponse;
  expect(createdStudyResponse.status()).toBe(201);
  const createdStudy = (await createdStudyResponse.json()) as SensitivityStudy;
  expect(createdStudy.points.map((point) => point.model_state)).toEqual([
    "DRAFT",
    "DRAFT",
  ]);
  const results = page.getByRole("region", { name: "Résultats de l’étude" });
  const pointCards = results.locator(".sensitivity-point");
  await expect(pointCards).toHaveCount(2);
  for (let index = 0; index < 2; index += 1) {
    const point = pointCards.nth(index);
    const graphPublication = page.waitForResponse(
      (response) =>
        response.request().method() === "POST" &&
        new URL(response.url()).pathname.includes("/publish"),
    );
    await point
      .getByRole("button", { name: "Publier explicitement ce graphe" })
      .click();
    expect((await graphPublication).status()).toBe(200);
    await expect(point).toContainText("Graphe : PUBLISHED");
    const modelPublication = page.waitForResponse(
      (response) =>
        response.request().method() === "POST" &&
        new URL(response.url()).pathname.includes("/model-versions/") &&
        new URL(response.url()).pathname.endsWith("/publish"),
    );
    await point
      .getByRole("button", { name: "Publier explicitement ce modèle" })
      .click();
    expect((await modelPublication).status()).toBe(200);
    await expect(point).toContainText("Modèle : PUBLISHED", { timeout: 20000 });
  }

  const worker = startWorker();
  try {
    const queued = page.waitForResponse(
      (response) =>
        response.request().method() === "POST" &&
        new URL(response.url()).pathname.endsWith(
          `/sensitivity-studies/${createdStudy.id}/execute`,
        ),
    );
    await page
      .getByRole("button", { name: "Lancer les variations avec le worker" })
      .click();
    expect((await queued).status()).toBe(202);
    const apiTarget = process.env.STUDIO_API_TARGET;
    if (!apiTarget) throw new Error("E2E API target is required");
    let verifiedStudy: SensitivityStudy | undefined;
    await expect
      .poll(
        async () => {
          if (!authorizationHeader)
            throw new Error("Authenticated API request was not observed");
          const response = await page.request.get(
            `${apiTarget}/api/v1/organizations/${factory.organization.id}/sensitivity-studies/${createdStudy.id}`,
            { headers: { Authorization: authorizationHeader } },
          );
          if (!response.ok())
            throw new Error(`Sensitivity study fetch failed: ${response.status()}`);
          verifiedStudy = (await response.json()) as SensitivityStudy;
          return verifiedStudy.points.map((point) => point.job_state);
        },
        { timeout: 30000 },
      )
      .toEqual(["SUCCEEDED", "SUCCEEDED"]);
    await expect(results).toContainText("SUCCEEDED");
    await expect(results).toContainText("3500 EUR", { timeout: 20000 });
    await expect(results).toContainText("4400 EUR", { timeout: 20000 });
    await expect(
      results.getByRole("img", {
        name: "Courbe des objectifs réellement observés et vérifiés",
      }),
    ).toBeVisible();
    await expect(
      results.getByRole("row").filter({ hasText: "logistics_resource" }),
    ).toHaveCount(2);

    expect(verifiedStudy?.id).toBe(createdStudy.id);
    expect(
      verifiedStudy!.points.map(
        (point) => point.comparison?.baseline?.objective_value,
      ),
    ).toEqual(["4100", "4100"]);
    expect(
      verifiedStudy!.points.map(
        (point) => point.comparison?.candidate?.objective_value,
      ),
    ).toEqual(["3500", "4400"]);
    expect(
      verifiedStudy!.points.every(
        (point) => point.diagnostics?.plan_valid === true,
      ),
    ).toBe(true);
    await page.screenshot({
      path: `${process.env.STUDIO_SCREENSHOT_DIR || "test-results/screenshots"}/sensitivity-factory.png`,
      fullPage: true,
    });
  } finally {
    await stopWorker(worker);
  }
});

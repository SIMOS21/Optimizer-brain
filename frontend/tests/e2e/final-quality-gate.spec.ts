import { expect, test, type Page } from "@playwright/test";
import { factory } from "./support/fixtures";

async function login(page: Page, path: string, role = "admin") {
  await page.goto(path);
  await page.getByLabel("Identifiant", { exact: true }).fill(`studio_demo_${role}`);
  await page
    .getByLabel("Mot de passe", { exact: true })
    .fill(process.env.BRAIN_DEMO_PASSWORD!);
  await page.getByRole("button", { name: "Accéder au workspace" }).click();
}

test("template catalog duplicates a verified source into an unpublished DRAFT", async ({
  page,
}) => {
  const path = `/organizations/${factory.organization.id}/templates`;
  await login(page, path);
  await expect(page.getByRole("heading", { name: "Catalogue de templates" })).toBeVisible();
  for (const template of ["Usine", "Université", "Hôpital", "Projet"]) {
    await expect(page.getByRole("heading", { name: new RegExp(template) })).toBeVisible();
  }
  const suffix = `e2e_${Date.now()}`;
  await page.getByLabel("Suffixe de la copie").fill(suffix);
  const industry = page.locator(".template-grid article").filter({ hasText: "Usine" });
  await industry.getByRole("button", { name: "Dupliquer en DRAFT" }).click();
  await expect(page.getByText("DRAFT", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: /Allocation synthétique/ })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Publier cette version", exact: true }),
  ).toBeVisible();
});

test("template duplication is disabled for VIEWER", async ({ page }) => {
  await login(
    page,
    `/organizations/${factory.organization.id}/templates`,
    "viewer",
  );
  await page.getByLabel("Suffixe de la copie").fill(`viewer_${Date.now()}`);
  const buttons = page.getByRole("button", { name: "Dupliquer en DRAFT" });
  await expect(buttons).toHaveCount(4);
  for (const button of await buttons.all()) await expect(button).toBeDisabled();
});

test("Pareto points are resolved by the API and rendered only when verified", async ({
  page,
}) => {
  const modelPath = `/organizations/${factory.organization.id}/models/${factory.model.id}`;
  await page.route(
    `**/organizations/${factory.organization.id}/model-versions/${factory.model.id}`,
    async (route) => {
      const response = await route.fetch();
      const document = await response.json();
      document.document.dsl.objectives.push({
        ...document.document.dsl.objectives[0],
        id: "maximize_B",
        sense: "MAX",
        priority: 2,
        unit: "unit",
        terms: [
          {
            variable: "qty_B",
            coefficient: "1",
            coefficient_unit: "1",
          },
        ],
      });
      await route.fulfill({ response, json: document });
    },
  );
  await login(page, modelPath);
  const explorer = page.getByRole("region", {
    name: "Exploration epsilon-constraint",
  });
  await expect(explorer).toBeVisible();
  await explorer.getByLabel("Objectif principal").selectOption("maximize_contribution");
  await explorer.getByLabel("Objectif contraint").selectOption("maximize_B");
  await explorer
    .getByLabel("Valeurs epsilon séparées par des virgules")
    .fill("10, 15, 20, 40");
  await explorer.getByRole("button", { name: "Explorer les compromis" }).click();
  await expect(
    explorer.getByRole("img", { name: "Frontière Pareto vérifiée" }),
  ).toBeVisible();
  const rows = explorer.getByRole("region", { name: "Résultats Pareto" }).getByRole("row");
  await expect(rows).toHaveCount(5);
  await expect(explorer.getByText("INFEASIBLE")).toBeVisible();
  await expect(explorer.getByText("PARETO").first()).toBeVisible();
});

import { expect, test, type Page } from "@playwright/test";
import { factory, university } from "./support/fixtures";
import { selectOrganization } from "./support/navigation";

const screenshots =
  process.env.STUDIO_SCREENSHOT_DIR || "test-results/screenshots";
async function login(page: Page, path: string, role = "admin") {
  await page.goto(path);
  await page
    .getByLabel("Identifiant", { exact: true })
    .fill(`studio_demo_${role}`);
  await page
    .getByLabel("Mot de passe", { exact: true })
    .fill(process.env.BRAIN_DEMO_PASSWORD!);
  await page.getByRole("button", { name: "Accéder au workspace" }).click();
}
async function next(page: Page) {
  await page
    .getByRole("button", { name: "Étape suivante", exact: true })
    .click();
}
async function step7(page: Page) {
  for (let i = 1; i < 6; i++) await next(page);
}
async function validate(page: Page) {
  await page.getByRole("checkbox", { name: /Je confirme les données/ }).check();
  await page
    .getByRole("button", { name: "Valider la structure et les variables" })
    .click();
  await expect(
    page.getByText(/Structure et préparation des variables validées/),
  ).toBeVisible();
}
function recordWrites(page: Page) {
  const writes: string[] = [];
  page.on("request", (r) => {
    if (
      r.method() === "POST" &&
      /model-versions|optimization-jobs|scenarios|assistant|publish/.test(
        r.url(),
      )
    )
      writes.push(r.url());
  });
  return writes;
}

for (const width of [1440, 1280, 768, 390]) {
  test(`custom organization without JSON at ${width}: departments, shared capacity, variables, DRAFT and explicit publication`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 1100 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    const writes = recordWrites(page);
    const graphBodies: unknown[] = [];
    page.on("request", (r) => {
      if (r.method() === "POST" && r.url().endsWith("/graphs"))
        graphBodies.push(r.postDataJSON());
    });
    const suffix = `${width}_${Date.now()}`;
    await login(page, "/projects/new");
    await page
      .getByLabel("Identifiant de l’organisation", { exact: true })
      .fill(`umb_collective_${suffix}`);
    await page
      .getByLabel("Nom de l’organisation", { exact: true })
      .fill(`Collectif des Rives ${width}`);
    await page
      .getByRole("button", { name: "Enregistrer l’organisation et continuer" })
      .click();
    await expect(
      page.getByText("Départements enregistrés · serveur"),
    ).toBeVisible();
    for (const [key, name] of [
      ["coordination", "Coordination des Rives"],
      ["atelier", "Atelier partagé"],
      ["mobilite", "Mobilité douce"],
    ] as const) {
      await page
        .getByLabel("Identifiant du département", { exact: true })
        .fill(key);
      await page
        .getByLabel("Nom du département", { exact: true })
        .fill(`  ${name}  `);
      await page
        .getByLabel("Responsable authentifié disponible")
        .selectOption({ label: "Vous · ADMIN" });
      await page
        .getByRole("button", { name: "Enregistrer ce département" })
        .click();
      await expect(page.getByText(name, { exact: true })).toBeVisible();
    }
    await next(page);
    await page
      .getByLabel("Identifiant de ressource", { exact: true })
      .fill("shared_hours");
    await page
      .getByLabel("Nom de ressource", { exact: true })
      .fill("Temps partagé");
    await page
      .getByRole("combobox", { name: "Département propriétaire", exact: true })
      .selectOption("coordination");
    await page
      .getByLabel("Capacité disponible", { exact: true })
      .fill("12.000000000000000001");
    await page.getByLabel("Unité de capacité", { exact: true }).fill("hour");
    await page
      .getByRole("checkbox", { name: "Atelier partagé", exact: true })
      .check();
    await page
      .getByRole("checkbox", { name: "Mobilité douce", exact: true })
      .check();
    await page
      .getByRole("button", { name: "Ajouter la ressource au brouillon" })
      .click();
    await expect(
      page.getByText("NON MODÉLISÉE", { exact: true }),
    ).toBeVisible();
    await next(page);
    await page
      .getByRole("combobox", { name: "Département source", exact: true })
      .selectOption("atelier");
    await page
      .getByRole("combobox", { name: "Cible de la relation", exact: true })
      .selectOption("shared_hours");
    await page
      .getByRole("button", { name: "Ajouter la relation", exact: true })
      .click();
    await page
      .getByRole("combobox", { name: "Type de relation", exact: true })
      .selectOption("DEPENDS_ON");
    await page
      .getByRole("combobox", { name: "Département source", exact: true })
      .selectOption("mobilite");
    await page
      .getByRole("combobox", { name: "Cible de la relation", exact: true })
      .selectOption("coordination");
    await page
      .getByRole("button", { name: "Ajouter la relation", exact: true })
      .click();
    await next(page);
    await page
      .getByLabel("Identifiant de variable", { exact: true })
      .fill("planned_hours");
    await page
      .getByLabel("Nom explicatif de variable", { exact: true })
      .fill("Heures préparées");
    await page
      .getByRole("combobox", {
        name: "Département de la variable",
        exact: true,
      })
      .selectOption("atelier");
    await page
      .getByLabel("Borne inférieure", { exact: true })
      .fill("0.000000000000000001");
    await page
      .getByLabel("Borne supérieure", { exact: true })
      .fill("12.000000000000000001");
    await page.getByLabel("Unité de variable", { exact: true }).fill("hour");
    await page
      .getByRole("button", { name: "Ajouter la variable locale" })
      .click();
    await expect(page.getByText(/NON ENREGISTRÉE/)).toBeVisible();
    await next(page);
    await expect(
      page.getByRole("heading", {
        name: "Prévisualisation locale · non validée",
      }),
    ).toBeVisible();
    await expect(page.locator(".react-flow")).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      ),
    ).toBe(false);
    await page.evaluate(()=>window.scrollTo(0,0));
    await expect.poll(()=>page.evaluate(()=>window.scrollY)).toBe(0);
    await page.screenshot({
      path: `${screenshots}/umb-preview-${width}.png`,
      fullPage: true,
    });
    await next(page);
    await validate(page);
    const save = page.getByRole("button", {
      name: "Enregistrer le graphe DRAFT",
    });
    await save.focus();
    await page.keyboard.press("Enter");
    const result = page.getByRole("region", { name: "Graphe enregistré" });
    await expect(result).toContainText("DRAFT");
    await expect(result).toContainText("1 variable préparée reste locale");
    expect(graphBodies).toHaveLength(1);
    expect(graphBodies[0]).not.toHaveProperty("variables");
    expect(graphBodies[0]).not.toHaveProperty("objective");
    expect(writes).toEqual([]);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      ),
    ).toBe(false);
    await page.evaluate(()=>window.scrollTo(0,0));
    await expect.poll(()=>page.evaluate(()=>window.scrollY)).toBe(0);
    await page.screenshot({
      path: `${screenshots}/umb-draft-${width}.png`,
      fullPage: true,
    });
    if (width === 1440) {
      await page
        .getByRole("button", { name: "Publier cette version", exact: true })
        .click();
      expect(writes).toEqual([]);
      await page
        .getByRole("button", { name: "Confirmer la publication", exact: true })
        .click();
      await expect(result).toContainText("PUBLISHED");
      expect(writes).toHaveLength(1);
    }
    await result
      .getByRole("link", { name: /Consulter le graphe enregistré/ })
      .click();
    await expect(
      page.getByRole("heading", { name: /Collectif des Rives/ }),
    ).toBeVisible();
  });
}

test("reuse existing organization never creates another tenant; BUILDER saves without publishing", async ({
  page,
}) => {
  let creates = 0;
  page.on("request", (r) => {
    if (r.method() === "POST" && r.url().endsWith("/organizations")) creates++;
  });
  await login(page, "/projects/new", "builder");
  await page
    .getByRole("combobox", { name: "Organisation existante", exact: true })
    .selectOption(factory.organization.id);
  await page.getByRole("button", { name: "Continuer dans cet espace" }).click();
  await expect(page.getByText(/Seul ADMIN peut enregistrer/)).toBeVisible();
  await step7(page);
  await page
    .getByLabel("Version du graphe", { exact: true })
    .fill(`umb_builder_${Date.now()}`);
  await validate(page);
  await page
    .getByRole("button", { name: "Enregistrer le graphe DRAFT" })
    .click();
  await expect(
    page.getByRole("region", { name: "Graphe enregistré" }),
  ).toContainText("DRAFT");
  await expect(
    page.getByRole("button", { name: "Publier cette version" }),
  ).toHaveCount(0);
  expect(creates).toBe(0);
});

test("VIEWER cannot create or publish in the active tenant", async ({
  page,
}) => {
  const writes = recordWrites(page);
  await login(
    page,
    `/organizations/${factory.organization.id}/project-builder`,
    "viewer",
  );
  await expect(page.getByText(/Votre rôle VIEWER/)).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Enregistrer le graphe DRAFT" }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Publier cette version" }),
  ).toHaveCount(0);
  expect(writes).toEqual([]);
});

test("invalid unit is rejected server-side without saving a graph", async ({
  page,
}) => {
  let graphs = 0;
  page.on("request", (r) => {
    if (r.method() === "POST" && r.url().endsWith("/graphs")) graphs++;
  });
  await login(
    page,
    `/organizations/${factory.organization.id}/project-builder`,
  );
  await expect(
    page.getByText("Départements enregistrés · serveur"),
  ).toBeVisible();
  await next(page);
  await page
    .getByLabel("Identifiant de ressource", { exact: true })
    .fill("invalid_resource");
  await page
    .getByLabel("Nom de ressource", { exact: true })
    .fill("Capacité à corriger");
  await page
    .getByRole("combobox", { name: "Département propriétaire", exact: true })
    .selectOption("sales");
  await page.getByLabel("Capacité disponible", { exact: true }).fill("2");
  await page
    .getByLabel("Unité de capacité", { exact: true })
    .fill("not_a_unit");
  await page
    .getByRole("button", { name: "Ajouter la ressource au brouillon" })
    .click();
  for (let i = 2; i < 6; i++) await next(page);
  await page.getByRole("checkbox", { name: /Je confirme les données/ }).check();
  await page
    .getByRole("button", { name: "Valider la structure et les variables" })
    .click();
  await expect(page.getByRole("alert")).toContainText(
    "Unité refusée par le Brain",
  );
  expect(graphs).toBe(0);
});

test("late validation cannot cross a tenant switch", async ({ page }) => {
  let release!: () => void, arrive!: () => void;
  const held = new Promise<void>((r) => {
      release = r;
    }),
    received = new Promise<void>((r) => {
      arrive = r;
    });
  await page.route("**/project-builder/validate", async (route) => {
    const response = await route.fetch();
    arrive();
    await held;
    await route.fulfill({ response }).catch(() => undefined);
  });
  await login(
    page,
    `/organizations/${factory.organization.id}/project-builder`,
  );
  await expect(
    page.getByText("Départements enregistrés · serveur"),
  ).toBeVisible();
  await step7(page);
  await page.getByRole("checkbox", { name: /Je confirme les données/ }).check();
  await page
    .getByRole("button", { name: "Valider la structure et les variables" })
    .click();
  await received;
  await selectOrganization(page, university.organization.id);
  release();
  await expect(page).toHaveURL(
    new RegExp(`/organizations/${university.organization.id}$`),
  );
  await expect(
    page.getByText(/Structure et préparation des variables validées/),
  ).toHaveCount(0);
});

test("lost save response retries the identical immutable graph", async ({
  page,
}) => {
  const bodies: string[] = [];
  await page.route("**/graphs", async (route) => {
    if (route.request().method() !== "POST") {
      await route.continue();
      return;
    }
    bodies.push(route.request().postData()!);
    if (bodies.length === 1) {
      await route.fetch();
      await route.abort("failed");
    } else await route.continue();
  });
  await login(
    page,
    `/organizations/${factory.organization.id}/project-builder`,
  );
  await expect(
    page.getByText("Départements enregistrés · serveur"),
  ).toBeVisible();
  await step7(page);
  await page
    .getByLabel("Version du graphe", { exact: true })
    .fill(`umb_retry_${Date.now()}`);
  await validate(page);
  await page
    .getByRole("button", { name: "Enregistrer le graphe DRAFT" })
    .click();
  await expect(page.getByRole("alert")).toBeVisible();
  await page
    .getByRole("button", { name: "Réessayer le même enregistrement" })
    .click();
  await expect(
    page.getByRole("region", { name: "Graphe enregistré" }),
  ).toContainText("DRAFT");
  expect(bodies).toHaveLength(2);
  expect(bodies[0]).toBe(bodies[1]);
});

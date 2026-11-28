import { expect, test, type Page } from "@playwright/test";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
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
async function input(page: Page, label: string, value: string) {
  await page.getByLabel(label, { exact: true }).fill(value);
}
async function choose(page: Page, label: string, value: string) {
  await page
    .getByRole("combobox", { name: label, exact: true })
    .selectOption(value);
}
async function step(page: Page, name: string) {
  await page.getByRole("button", { name, exact: true }).click();
}
async function metadata(page: Page, name: string) {
  const suffix = `${Date.now()}_${Math.random().toString(16).slice(2, 7)}`;
  for (const [label, value] of [
    ["Identifiant du modèle", `${name}_${suffix}`],
    ["Nom du modèle", `${name} visuel synthétique`],
    ["Version du modèle et des fragments", suffix],
    ["Identifiant du contexte de référence", "reference"],
    ["Source déclarée des fragments", "saisie_synthetique_autorisee"],
  ])
    await input(page, label!, value!);
}
async function variable(
  page: Page,
  id: string,
  department: string,
  type: string,
  unit: string,
  upper: string,
) {
  await input(page, "Identifiant de variable", id);
  await input(page, "Libellé métier de variable", `Libellé ${id}`);
  await choose(page, "Département de la variable", department);
  await choose(page, "Domaine de variable", type);
  await input(page, "Borne inférieure", "0");
  await input(page, "Borne supérieure", upper);
  await input(page, "Unité de variable", unit);
  await step(page, "Ajouter la variable");
  await expect(
    page.getByRole("button", {
      name: `Modifier la variable ${id}`,
      exact: true,
    }),
  ).toBeVisible();
}
async function addImport(
  page: Page,
  department: string,
  id: string,
  kind = "VARIABLE",
) {
  await choose(page, "Département importateur", department);
  await choose(page, "Type de référence", kind);
  await choose(page, "Référence à importer", id);
  await step(page, "Ajouter cet import explicite");
  await expect(
    page.getByRole("button", {
      name: `Retirer l’import ${department}/${id}`,
      exact: true,
    }),
  ).toBeVisible();
}
async function terms(page: Page, rows: [string, string, string][]) {
  for (let i = 0; i < rows.length; i++) {
    if (i) await step(page, "Ajouter un terme");
    const [v, c, u] = rows[i]!;
    await choose(page, `Variable du terme ${i + 1}`, v);
    await input(page, `Coefficient du terme ${i + 1}`, c);
    await input(page, `Unité du coefficient ${i + 1}`, u);
  }
}
async function expressionHeader(
  page: Page,
  id: string,
  owner: string,
  unit?: string,
) {
  await input(page, "Identifiant de l’expression", id);
  await choose(page, "Département propriétaire", owner);
  if (unit) await input(page, "Unité de l’expression", unit);
}
async function addConsumption(
  page: Page,
  department: string,
  resource: string,
  v: string,
  c: string,
  unit: string,
) {
  const id = `${resource}_use`;
  await expressionHeader(page, id, department);
  await choose(page, "Ressource autorisée", resource);
  await terms(page, [[v, c, unit]]);
  await step(page, "Ajouter cette consommation");
  await expect(
    page.getByRole("button", {
      name: `Modifier la consommation ${department}/${id}`,
      exact: true,
    }),
  ).toBeVisible();
}
async function compile(page: Page) {
  await step(page, "5. Compilation");
  await page.getByRole("checkbox", { name: /Je confirme les sources/ }).check();
  const response = page.waitForResponse(
    (r) =>
      r.url().endsWith("/model-builder/preview") &&
      r.request().method() === "POST",
  );
  await step(page, "Valider et compiler sans résoudre");
  const r = await response;
  expect(r.status(), await r.text()).toBe(200);
  await expect(
    page.getByText("Modèle compilé — aucune résolution effectuée."),
  ).toBeVisible();
  return r.json();
}
async function save(page: Page) {
  await step(page, "6. DRAFT et publication");
  await page
    .getByRole("checkbox", { name: /Je confirme l’enregistrement/ })
    .check();
  const response = page.waitForResponse(
    (r) =>
      r.request().method() === "POST" && r.url().endsWith("/model-versions"),
  );
  await page
    .getByRole("button", { name: "Enregistrer le modèle DRAFT", exact: true })
    .focus();
  await page.keyboard.press("Enter");
  const r = await response;
  expect(r.status(), await r.text()).toBe(201);
  await expect(page.getByText("Modèle enregistré et relu.")).toBeVisible();
  return r.json();
}
async function publish(page: Page) {
  await step(page, "Publier le modèle");
  const response = page.waitForResponse(
    (r) => r.request().method() === "POST" && r.url().endsWith("/publish"),
  );
  await step(page, "Confirmer la publication du modèle");
  const r = await response;
  expect(r.status()).toBe(200);
  return r.json();
}
function forbiddenCalls(page: Page) {
  const calls: string[] = [];
  page.on("request", (r) => {
    if (
      r.method() === "POST" &&
      /optimization-jobs|assistant|constraint-assistant/.test(r.url())
    )
      calls.push(r.url());
  });
  return calls;
}
async function universityModel(page: Page) {
  await metadata(page, "visual_university");
  for (const dept of ["mathematics", "languages", "science"])
    await variable(page, `course_${dept}`, dept, "BINARY", "1", "1");
  for (const dept of ["mathematics", "languages", "science"])
    await addImport(page, "facilities", `course_${dept}`);
  // Explicit parameter import also exercises the published registry contract.
  await addImport(page, "facilities", "room_slots", "PARAMETER");
  await step(page, "2. Consommations");
  for (const [dept, cost] of [
    ["mathematics", "6"],
    ["languages", "4"],
    ["science", "3"],
  ]) {
    await addConsumption(page, dept!, "budget", `course_${dept}`, cost!, "EUR");
    await addConsumption(page, dept!, "rooms", `course_${dept}`, "1", "unit");
  }
  await step(page, "3. Contraintes HARD");
  await expressionHeader(page, "at_least_one_course", "facilities", "1");
  await terms(page, [
    ["course_mathematics", "1", "1"],
    ["course_languages", "1", "1"],
    ["course_science", "1", "1"],
  ]);
  await choose(page, "Opérateur", ">=");
  await input(page, "Borne de contrainte", "1");
  await step(page, "Ajouter cette contrainte HARD");
  await step(page, "4. Objectif unique");
  await expressionHeader(page, "coverage_score", "facilities", "unit");
  await terms(page, [
    ["course_mathematics", "10", "unit"],
    ["course_languages", "8", "unit"],
    ["course_science", "7", "unit"],
  ]);
  await step(page, "Définir cet objectif");
}
async function snapshot(page: Page, name: string) {
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    )
    .toBe(true);
  await page.screenshot({ path: `${screenshots}/${name}.png`, fullPage: true });
}

async function solveSeparately(page: Page, modelId: string) {
  await page
    .getByRole("link", {
      name: "Ouvrir ce modèle dans l’Optimization Center",
      exact: true,
    })
    .click();
  await expect(
    page.getByRole("combobox", {
      name: "Modèle publié à exécuter",
      exact: true,
    }),
  ).toHaveValue(modelId);
  await expect(
    page.getByRole("heading", { name: "Configurer la résolution" }),
  ).toBeVisible();
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) =>
      [
        "PATH",
        "Path",
        "SYSTEMROOT",
        "SystemRoot",
        "WINDIR",
        "TEMP",
        "TMP",
        "HOME",
        "LANG",
        "APPDATA",
        "LOCALAPPDATA",
        "USERPROFILE",
        "PYTHONPATH",
        "VIRTUAL_ENV",
        "BRAIN_DATABASE_URL",
      ].includes(key),
    ),
  );
  const worker = spawn(
    process.env.STUDIO_PYTHON || "python",
    ["-m", "brain.platform.worker"],
    {
      cwd: fileURLToPath(new URL("../../../", import.meta.url)),
      env,
      stdio: "ignore",
      windowsHide: true,
    },
  );
  try {
    const recorded = page.waitForResponse(
      (r) =>
        r.request().method() === "GET" &&
        /\/optimization-runs\/[^/?]+$/.test(new URL(r.url()).pathname) &&
        r.status() === 200,
    );
    await step(page, "Lancer l’optimisation");
    const queued = page.waitForResponse(
      (r) =>
        r.request().method() === "POST" &&
        r.url().endsWith("/optimization-jobs"),
    );
    await page
      .getByRole("dialog", { name: "Confirmer le lancement", exact: true })
      .getByRole("button", { name: "Confirmer le lancement", exact: true })
      .click();
    expect((await queued).status()).toBe(202);
    await expect(
      page.getByText(/Vérification indépendante réussie —/),
    ).toBeVisible({ timeout: 20000 });
    return (await recorded).json();
  } finally {
    if (worker.exitCode === null && worker.signalCode === null) {
      const exited = once(worker, "exit");
      worker.kill("SIGTERM");
      await exited;
    }
  }
}

for (const width of [1440, 1280, 768, 390])
  test(`visual university at ${width}: exact compiled equations, DRAFT and separate publication`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 1100 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    const calls = forbiddenCalls(page);
    await login(
      page,
      `/organizations/${university.organization.id}/model-builder?graph=${university.graph.id}`,
    );
    await universityModel(page);
    const preview = await compile(page);
    const rows = preview.document.dsl.constraints;
    expect(
      rows.find((c: { id: string }) => c.id === "budget_capacity"),
    ).toMatchObject({
      operator: "<=",
      rhs: { parameter: "teaching_budget" },
      unit: "EUR",
    });
    expect(
      rows.find((c: { id: string }) => c.id === "rooms_capacity").terms,
    ).toHaveLength(3);
    expect(
      preview.document.organization_model.fragments.flatMap(
        (f: { resource_uses: unknown[] }) => f.resource_uses,
      ),
    ).toHaveLength(6);
    expect(
      preview.document.ir.constraints.find(
        (c: { id: string }) => c.id === "budget_capacity",
      ),
    ).toMatchObject({
      rhs: "9",
      terms: [
        { variable: "course_languages", coefficient: "4" },
        { variable: "course_mathematics", coefficient: "6" },
        { variable: "course_science", coefficient: "3" },
      ],
    });
    if (width === 390) {
      const table = page.getByRole("region", {
        name: "Tableau des contraintes compilées",
        exact: true,
      });
      await table.focus();
      await page.keyboard.press("ArrowRight");
      await expect
        .poll(() => table.evaluate((el) => el.scrollLeft))
        .toBeGreaterThan(0);
      await table.evaluate((el) => {
        el.scrollLeft = 0;
      });
    }
    await snapshot(page, `umb2-university-preview-${width}`);
    const saved = await save(page);
    expect(saved.content_hash).toBe(preview.content_hash);
    expect(saved.state).toBe("DRAFT");
    expect(saved.document).toEqual(preview.document);
    expect(calls).toEqual([]);
    await snapshot(page, `umb2-university-draft-${width}`);
    if (width === 1440) {
      const record = await publish(page);
      expect(record.content_hash).toBe(saved.content_hash);
      expect(calls).toEqual([]);
      const run = await solveSeparately(page, saved.id);
      expect(run.document.solve.decision_values).toEqual({
        course_mathematics: 1,
        course_languages: 0,
        course_science: 1,
      });
      expect(run.document.report.has_verified_plan).toBe(true);
      expect(
        run.document.report.resources.find(
          (r: { id: string }) => r.id === "budget",
        ),
      ).toMatchObject({ capacity: "9", consumption: "9", remaining: "0" });
      expect(
        run.document.report.resources.find(
          (r: { id: string }) => r.id === "rooms",
        ),
      ).toMatchObject({ capacity: "2", consumption: "2", remaining: "0" });
      await expect(page.getByText("17", { exact: true }).first()).toBeVisible();
      await expect(
        page.getByText("course_mathematics", { exact: true }).first(),
      ).toBeVisible();
    }
  });

test("factory reconstructed visually retains A=40 B=15 objective 4100", async ({
  page,
}) => {
  await login(
    page,
    `/organizations/${factory.organization.id}/model-builder?graph=${factory.graph.id}`,
  );
  await metadata(page, "visual_factory");
  for (const [id, ub] of [
    ["qty_A", "40"],
    ["qty_B", "35"],
  ])
    await variable(page, id!, "sales", "INTEGER", "unit", ub!);
  for (const dept of ["production", "finance", "logistics"]) {
    for (const id of ["qty_A", "qty_B"]) await addImport(page, dept, id);
  }
  await step(page, "2. Consommations");
  const resources = factory.graph.document.graph.resources;
  for (const [owner, coefficients, unit] of [
    ["production", ["2", "1"], "hour/unit"],
    ["finance", ["100", "200"], "EUR/unit"],
    ["logistics", ["1", "1"], "unit/unit"],
  ] as const) {
    const resource = resources.find((r) => r.owner_department === owner)!;
    await expressionHeader(page, `use_${owner}`, owner);
    await choose(page, "Ressource autorisée", resource.id);
    await terms(page, [
      ["qty_A", coefficients[0], unit],
      ["qty_B", coefficients[1], unit],
    ]);
    await step(page, "Ajouter cette consommation");
  }
  await step(page, "4. Objectif unique");
  await expressionHeader(page, "contribution", "sales", "EUR");
  await terms(page, [
    ["qty_A", "80", "EUR/unit"],
    ["qty_B", "60", "EUR/unit"],
  ]);
  await step(page, "Définir cet objectif");
  await compile(page);
  const saved = await save(page);
  await publish(page);
  const run = await solveSeparately(page, saved.id);
  expect(run.document.solve.decision_values).toEqual({ qty_A: 40, qty_B: 15 });
  await expect(page.getByTestId("recorded-objective")).toHaveText("4100");
});

test("VIEWER cannot create through visual controls", async ({ page }) => {
  await login(
    page,
    `/organizations/${university.organization.id}/model-builder?graph=${university.graph.id}`,
    "viewer",
  );
  await expect(
    page.getByRole("heading", {
      name: "Organisation inaccessible",
      exact: true,
    }),
  ).toBeVisible();
  await selectOrganization(page, factory.organization.id);
  await page
    .getByRole("link", {
      name: "Construire mon modèle mathématique",
      exact: true,
    })
    .click();
  await expect(page.getByText(/Votre rôle permet de consulter/)).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Ajouter la variable", exact: true }),
  ).toHaveCount(0);
});

test("custom collective builds a continuous MIN model with equality and parameter RHS", async ({
  page,
}) => {
  const auth = await page.request.post("/api/v1/auth/login", {
    data: {
      username: "studio_demo_admin",
      password: process.env.BRAIN_DEMO_PASSWORD,
    },
  });
  expect(auth.status()).toBe(200);
  const headers = {
    Authorization: `Bearer ${(await auth.json()).access_token}`,
  };
  let orgId: string, graphId: string;
  try {
    const key = `collective_${Date.now()}`;
    const org = await page.request.post("/api/v1/organizations", {
      headers,
      data: { key, name: "Collectif Azur synthétique" },
    });
    expect(org.status()).toBe(201);
    orgId = (await org.json()).id;
    const base = `/api/v1/organizations/${orgId}`;
    expect(
      (
        await page.request.post(`${base}/departments`, {
          headers,
          data: { key: "atelier", name: "Atelier collectif" },
        })
      ).status(),
    ).toBe(201);
    const origin = {
      source: "custom_synthetic_input",
      approved: true,
      version: "1",
    };
    const created = await page.request.post(`${base}/graphs`, {
      headers,
      data: {
        graph: {
          schema_version: "1.0",
          organization: {
            ...origin,
            id: key,
            name: "Collectif Azur synthétique",
            data_snapshot_id: `snapshot_${key}`,
          },
          departments: [
            {
              ...origin,
              id: "atelier",
              name: "Atelier collectif",
              owner_id: "synthetic_collective_owner",
            },
          ],
          resources: [
            {
              ...origin,
              id: "shared_time",
              name: "Temps commun",
              unit: "hour",
              capacity: { parameter: "time_capacity" },
              capacity_version: "1",
              owner_department: "atelier",
              shared_with: [],
              constraint_id: "shared_time_limit",
            },
          ],
          edges: [],
        },
        shared_parameters: {
          time_capacity: { ...origin, value: "5", unit: "hour" },
        },
      },
    });
    expect(created.status()).toBe(201);
    graphId = (await created.json()).id;
    expect(
      (
        await page.request.post(`${base}/graphs/${graphId}/publish`, {
          headers,
        })
      ).status(),
    ).toBe(200);
  } finally {
    await page.request.post("/api/v1/auth/logout", { headers });
  }
  await login(page, `/organizations/${orgId}/model-builder?graph=${graphId}`);
  const calls = forbiddenCalls(page);
  await metadata(page, "visual_collective");
  await variable(page, "allocation", "atelier", "CONTINUOUS", "unit", "10");
  await addImport(page, "atelier", "time_capacity", "PARAMETER");
  await step(page, "2. Consommations");
  await addConsumption(
    page,
    "atelier",
    "shared_time",
    "allocation",
    "1",
    "hour/unit",
  );
  await step(page, "3. Contraintes HARD");
  await expressionHeader(page, "required_allocation", "atelier", "unit");
  await terms(page, [["allocation", "1", "unit/unit"]]);
  await choose(page, "Opérateur", "==");
  await input(page, "Borne de contrainte", "3");
  await step(page, "Ajouter cette contrainte HARD");
  await expressionHeader(
    page,
    "explicit_capacity_reference",
    "atelier",
    "hour",
  );
  await terms(page, [["allocation", "1", "hour/unit"]]);
  await choose(page, "Type de borne", "PARAMETER");
  await choose(page, "Paramètre de borne", "time_capacity");
  await step(page, "Ajouter cette contrainte HARD");
  await step(page, "4. Objectif unique");
  await expressionHeader(page, "minimize_declared_cost", "atelier", "EUR");
  await choose(page, "Sens de l’objectif", "MIN");
  await terms(page, [["allocation", "2", "EUR/unit"]]);
  await step(page, "Définir cet objectif");
  const preview = await compile(page);
  expect(
    preview.document.ir.constraints.find(
      (c: { id: string }) => c.id === "required_allocation",
    ),
  ).toMatchObject({ operator: "==", rhs: "3" });
  const saved = await save(page);
  expect(calls).toEqual([]);
  await publish(page);
  expect(calls).toEqual([]);
  const run = await solveSeparately(page, saved.id);
  expect(run.document.solve.decision_values).toEqual({ allocation: 3 });
  expect(run.document.report.has_verified_plan).toBe(true);
  await expect(page.getByTestId("recorded-objective")).toHaveText("6");
});

test("invalid coefficient unit is refused by the real compiler without saving", async ({
  page,
}) => {
  await login(
    page,
    `/organizations/${factory.organization.id}/model-builder?graph=${factory.graph.id}`,
  );
  await metadata(page, "invalid_dimension");
  await variable(page, "amount", "sales", "INTEGER", "unit", "4");
  await step(page, "4. Objectif unique");
  await expressionHeader(page, "invalid_objective", "sales", "EUR");
  await terms(page, [["amount", "2", "hour/unit"]]);
  await step(page, "Définir cet objectif");
  const calls = forbiddenCalls(page);
  await step(page, "5. Compilation");
  await page.getByRole("checkbox", { name: /Je confirme les sources/ }).check();
  const response = page.waitForResponse((r) =>
    r.url().endsWith("/model-builder/preview"),
  );
  await step(page, "Valider et compiler sans résoudre");
  expect((await response).status()).toBe(422);
  await expect(page.getByRole("alert")).toContainText("dimensions");
  await expect(
    page.getByText("Modèle compilé — aucune résolution effectuée."),
  ).toHaveCount(0);
  expect(calls).toEqual([]);
});

test("late compilation is ignored after organization switch", async ({
  page,
}) => {
  await login(
    page,
    `/organizations/${university.organization.id}/model-builder?graph=${university.graph.id}`,
  );
  await universityModel(page);
  let release!: () => void;
  let reached!: () => void;
  const started = new Promise<void>((r) => {
    reached = r;
  });
  await page.route("**/model-builder/preview", async (route) => {
    const response = await route.fetch();
    reached();
    await new Promise<void>((r) => {
      release = r;
    });
    await route.fulfill({ response }).catch(() => undefined);
  });
  await step(page, "5. Compilation");
  await page.getByRole("checkbox", { name: /Je confirme les sources/ }).check();
  await step(page, "Valider et compiler sans résoudre");
  await started;
  await selectOrganization(page, factory.organization.id);
  release();
  await expect(
    page.getByText("Modèle compilé — aucune résolution effectuée."),
  ).toHaveCount(0);
  await expect(page).not.toHaveURL(/synthetic_university/);
});

test("lost model creation response repeats identical payload once without implicit solve", async ({
  page,
}) => {
  await login(
    page,
    `/organizations/${university.organization.id}/model-builder?graph=${university.graph.id}`,
  );
  await universityModel(page);
  await compile(page);
  let first = true;
  const bodies: unknown[] = [];
  const calls = forbiddenCalls(page);
  await page.route("**/model-versions", async (route) => {
    if (route.request().method() !== "POST") {
      await route.continue();
      return;
    }
    bodies.push(route.request().postDataJSON());
    if (first) {
      first = false;
      await route.fetch();
      await route.abort("failed");
    } else await route.continue();
  });
  await step(page, "6. DRAFT et publication");
  await page
    .getByRole("checkbox", { name: /Je confirme l’enregistrement/ })
    .check();
  await step(page, "Enregistrer le modèle DRAFT");
  const retry = page.getByRole("button", {
    name: "Réessayer le même enregistrement de modèle",
  });
  await expect(retry).toBeEnabled();
  await retry.dblclick();
  await expect(page.getByText("Modèle enregistré et relu.")).toBeVisible();
  expect(bodies).toHaveLength(2);
  expect(bodies[0]).toEqual(bodies[1]);
  expect(calls).toEqual([]);
});

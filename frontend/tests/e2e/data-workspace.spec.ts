import { expect, test, type Page } from "@playwright/test";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import { factory, university } from "./support/fixtures";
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
async function click(page: Page, name: string) {
  await page.getByRole("button", { name, exact: true }).click();
}
async function fill(page: Page, label: string, value: string) {
  await page.getByLabel(label, { exact: true }).fill(value);
}
async function choose(page: Page, label: string, value: string) {
  await page
    .getByRole("combobox", { name: label, exact: true })
    .selectOption(value);
}

test("custom organization: CSV snapshots, private resume, exact model and separate verified worker run", async ({
  page,
}) => {
  test.setTimeout(120000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  const suffix = `${Date.now()}_${Math.random().toString(16).slice(2, 7)}`;
  const forbidden: string[] = [];
  let jobs = 0;
  page.on("request", (r) => {
    if (r.method() === "POST" && /assistant/.test(r.url()))
      forbidden.push(r.url());
    if (r.method() === "POST" && r.url().endsWith("/optimization-jobs")) jobs++;
  });
  await login(page, "/projects/new");
  await fill(
    page,
    "Identifiant de l’organisation",
    `data_collective_${suffix}`,
  );
  await fill(page, "Nom de l’organisation", `Collectif Données ${suffix}`);
  await click(page, "Enregistrer l’organisation et continuer");
  await expect(
    page.getByText("Départements enregistrés · serveur"),
  ).toBeVisible();
  const orgId = /organizations\/([^/]+)/.exec(page.url())![1]!;
  const base = `/organizations/${orgId}`;
  await fill(page, "Identifiant du département", "atelier");
  await fill(page, "Nom du département", "Atelier synthétique");
  await click(page, "Enregistrer ce département");
  await expect(
    page.getByRole("button", { name: "Étape suivante", exact: true }),
  ).toBeEnabled();
  for (let i = 1; i < 6; i++) await click(page, "Étape suivante");
  await page.getByRole("checkbox", { name: /Je confirme les données/ }).check();
  await click(page, "Valider la structure et les variables");
  await expect(
    page.getByText(/Structure et préparation des variables validées/),
  ).toBeVisible();
  const response = page.waitForResponse(
    (r) =>
      r.request().method() === "POST" &&
      new URL(r.url()).pathname.endsWith("/graphs"),
  );
  await click(page, "Enregistrer le graphe DRAFT");
  const graphResponse = await response;
  expect(graphResponse.status()).toBe(201);
  const original = await graphResponse.json();
  await click(page, "Publier cette version");
  await click(page, "Confirmer la publication");
  await expect(
    page.getByRole("region", { name: "Graphe enregistré" }),
  ).toContainText("PUBLISHED");

  let imports = 0;
  async function importFile(
    kind: string,
    key: string,
    contents: string,
    mapping: [string, string][],
  ) {
    if (imports++ === 0) {
      await login(page, base + "/data");
      await choose(page, "Structure source de l’import", original.id);
    } else await click(page, "Importer un autre CSV");
    await page.getByLabel("Fichier CSV", { exact: true }).setInputFiles({
      name: "synthetic.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(contents, "utf8"),
    });
    await click(page, "Lire les colonnes CSV");
    await choose(page, "Destination des données", kind);
    for (const [label, column] of mapping)
      await choose(page, `Colonne · ${label}`, column);
    await fill(page, "Identifiant du snapshot", key);
    await fill(page, "Version des données", "1");
    await fill(page, "Source des données", "synthetic:e2e_csv");
    await fill(page, "Unité explicite", "unit");
    await click(page, "Valider les lignes et le mapping");
    const save = page.getByRole("button", {
      name: "Créer le snapshot immuable",
      exact: true,
    });
    await expect(save).toBeDisabled();
    await page
      .getByRole("checkbox", { name: /Je confirme le mapping/ })
      .check();
    const received = page.waitForResponse(
      (r) =>
        r.request().method() === "POST" && r.url().endsWith("/data/snapshots"),
    );
    await save.click();
    const result = await received;
    expect(result.status(), await result.text()).toBe(201);
    return result.json();
  }
  const variables = await importFile(
    "VARIABLE",
    "prepared_allocation",
    "code,label,team,domain,low,high\nallocation,Allocation synthétique,atelier,CONTINUOUS,0,4\n",
    [
      ["Identifiant", "code"],
      ["Libellé métier", "label"],
      ["Département", "team"],
      ["Domaine", "domain"],
      ["Borne inférieure", "low"],
      ["Borne supérieure", "high"],
    ],
  );
  const demand = await importFile(
    "PARAMETER",
    "minimum_activity",
    "code,amount\ndemand,3\n",
    [
      ["Identifiant", "code"],
      ["Valeur", "amount"],
    ],
  );
  const graphForm = page.locator(".data-graph");
  await graphForm
    .getByRole("checkbox", { name: /prepared_allocation/ })
    .check();
  await graphForm.getByRole("checkbox", { name: /minimum_activity/ }).check();
  await fill(page, "Nouvelle version du graphe", "with_data");
  await fill(page, "Libellé du snapshot de données", `csv_${suffix}`);
  await fill(page, "Source de la préparation", "synthetic:e2e_data_binding");
  await click(page, "Prévisualiser la préparation du graphe");
  await expect(
    page.getByText(/snapshot\(s\), 1 variable\(s\) préparée/),
  ).toBeVisible();
  for (const width of [1440, 1280, 768, 390]) {
    await page.setViewportSize({ width, height: 1100 });
    await expect
      .poll(() =>
        page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      )
      .toBe(true);
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
    await page.screenshot({
      path: `${screenshots}/umb3-data-${width}.png`,
      fullPage: true,
    });
  }
  await page.setViewportSize({ width: 1440, height: 1100 });
  await graphForm
    .getByRole("checkbox", { name: /Je confirme cette nouvelle version/ })
    .check();
  const derivedResponse = page.waitForResponse(
    (r) => r.request().method() === "POST" && r.url().endsWith("/data/graphs"),
  );
  await click(page, "Créer le graphe DRAFT avec ces données");
  const derived = await (await derivedResponse).json();
  expect(derived.state).toBe("DRAFT");
  expect(derived.document.shared_parameters.demand.value).toBe("3");
  await page
    .getByRole("link", { name: "Consulter et publier ce graphe", exact: true })
    .click();
  await click(page, "Publier cette version");
  await click(page, "Confirmer la publication");
  await expect(
    page.getByRole("button", { name: "Publier cette version", exact: true }),
  ).toHaveCount(0);
  await login(page, base + `/model-builder?graph=${derived.id}`);
  await page
    .getByText("Reprendre des variables préparées", { exact: true })
    .click();
  await choose(page, "Source de variables préparées", variables.id);
  await click(page, "Copier ces variables dans le formulaire");
  await expect(
    page.getByRole("button", {
      name: "Modifier la variable allocation",
      exact: true,
    }),
  ).toBeVisible();
  for (const [label, value] of [
    ["Identifiant du modèle", `data_model_${suffix}`],
    ["Nom du modèle", "Allocation CSV synthétique"],
    ["Version du modèle et des fragments", "1"],
    ["Identifiant du contexte de référence", "reference"],
    ["Source déclarée des fragments", "synthetic:e2e_csv"],
  ])
    await fill(page, label!, value!);
  await choose(page, "Département importateur", "atelier");
  await choose(page, "Type de référence", "PARAMETER");
  await choose(page, "Référence à importer", "demand");
  await click(page, "Ajouter cet import explicite");
  await click(page, "3. Contraintes HARD");
  await fill(page, "Identifiant de l’expression", "minimum_allocation");
  await fill(page, "Borne de contrainte", "-");
  const draftTitle = `Allocation conservée ${suffix}`;
  await fill(page, "Nom du brouillon", draftTitle);
  const draftResponse = page.waitForResponse(
    (r) => r.request().method() === "POST" && r.url().endsWith("/workspaces"),
  );
  await click(page, "Enregistrer mon brouillon privé");
  expect((await draftResponse).status()).toBe(201);
  await expect(page.getByText(/Révision 1 enregistrée/)).toBeVisible();
  expect(jobs).toBe(0);
  await login(page, base + `/model-builder?graph=${derived.id}`);
  await click(page, `Reprendre ${draftTitle} (révision 1)`);
  await expect(
    page.getByLabel("Borne de contrainte", { exact: true }),
  ).toHaveValue("-");
  await expect(
    page.getByLabel("Identifiant de l’expression", { exact: true }),
  ).toHaveValue("minimum_allocation");
  // Untouched prefilled provenance must survive restoration too.
  await expect(
    page.getByLabel("Source de l’expression", { exact: true }),
  ).toHaveValue("synthetic:e2e_csv");
  await choose(page, "Département propriétaire", "atelier");
  await fill(page, "Unité de l’expression", "unit");
  await choose(page, "Variable du terme 1", "allocation");
  await fill(page, "Coefficient du terme 1", "1");
  await fill(page, "Unité du coefficient 1", "1");
  await choose(page, "Opérateur", ">=");
  await choose(page, "Type de borne", "PARAMETER");
  await choose(page, "Paramètre de borne", "demand");
  await click(page, "Ajouter cette contrainte HARD");
  await click(page, "4. Objectif unique");
  await fill(page, "Identifiant de l’expression", "cost");
  await choose(page, "Département propriétaire", "atelier");
  await fill(page, "Unité de l’expression", "EUR");
  await choose(page, "Sens de l’objectif", "MIN");
  await choose(page, "Variable du terme 1", "allocation");
  await fill(page, "Coefficient du terme 1", "2");
  await fill(page, "Unité du coefficient 1", "EUR/unit");
  await click(page, "Définir cet objectif");
  await click(page, "5. Compilation");
  await page.getByRole("checkbox", { name: /Je confirme les sources/ }).check();
  await click(page, "Valider et compiler sans résoudre");
  await expect(
    page.getByText("Modèle compilé — aucune résolution effectuée."),
  ).toBeVisible();
  await click(page, "6. DRAFT et publication");
  await page
    .getByRole("checkbox", { name: /Je confirme l’enregistrement/ })
    .check();
  const modelResponse = page.waitForResponse(
    (r) =>
      r.request().method() === "POST" && r.url().endsWith("/model-versions"),
  );
  await click(page, "Enregistrer le modèle DRAFT");
  const model = await (await modelResponse).json();
  await expect(page.getByText("Modèle enregistré et relu.")).toBeVisible();
  expect(jobs).toBe(0);
  await click(page, "Publier le modèle");
  await click(page, "Confirmer la publication du modèle");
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
  ).toHaveValue(model.id);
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
    const runResponse = page.waitForResponse(
      (r) =>
        r.request().method() === "GET" &&
        /\/optimization-runs\/[^/?]+$/.test(new URL(r.url()).pathname) &&
        r.status() === 200,
    );
    await click(page, "Lancer l’optimisation");
    await page
      .getByRole("dialog", { name: "Confirmer le lancement", exact: true })
      .getByRole("button", { name: "Confirmer le lancement", exact: true })
      .click();
    await expect(
      page.getByText(/Vérification indépendante réussie —/),
    ).toBeVisible({ timeout: 20000 });
    const run = await (await runResponse).json();
    expect(run.document.solve.objective_value).toBe("6");
    expect(run.document.solve.decision_values.allocation).toBe(3);
    expect(run.document.report.has_verified_plan).toBe(true);
    expect(run.document.solve.validation_report.valid).toBe(true);
    expect(jobs).toBe(1);
  } finally {
    if (worker.exitCode === null && worker.signalCode === null) {
      const exited = once(worker, "exit");
      worker.kill("SIGTERM");
      await exited;
    }
  }
  expect(forbidden).toEqual([]);
  expect(demand.document.classification).toBe("PRIVATE");
});

test("private structure draft survives re-login on mobile and cannot bleed into another tenant", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 1100 });
  const title = `Private structure ${Date.now()}`;
  await login(
    page,
    `/organizations/${factory.organization.id}/project-builder`,
  );
  await click(page, "Étape suivante");
  await fill(page, "Nom du brouillon", title);
  await fill(page, "Nom de ressource", "Saisie partielle privée");
  await fill(page, "Capacité disponible", "-");
  await click(page, "Enregistrer mon brouillon privé");
  await expect(page.getByText(/Révision 1 enregistrée/)).toBeVisible();
  await login(
    page,
    `/organizations/${factory.organization.id}/project-builder`,
  );
  await click(page, `Reprendre ${title} (révision 1)`);
  await expect(
    page.getByLabel("Nom de ressource", { exact: true }),
  ).toHaveValue("Saisie partielle privée");
  await expect(
    page.getByLabel("Capacité disponible", { exact: true }),
  ).toHaveValue("-");
  await login(
    page,
    `/organizations/${university.organization.id}/project-builder`,
  );
  await expect(
    page.getByRole("button", {
      name: `Reprendre ${title} (révision 1)`,
      exact: true,
    }),
  ).toHaveCount(0);
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    )
    .toBe(true);
});

test("viewer reads the catalog without importing; malformed CSV never creates a snapshot", async ({
  page,
}) => {
  await login(page, `/organizations/${factory.organization.id}/data`, "viewer");
  await expect(
    page.getByText(/Votre rôle permet la consultation/),
  ).toBeVisible();
  await expect(page.getByLabel("Fichier CSV", { exact: true })).toHaveCount(0);
  await login(page, `/organizations/${factory.organization.id}/data`);
  await choose(page, "Structure source de l’import", factory.graph.id);
  let creates = 0;
  page.on("request", (r) => {
    if (r.method() === "POST" && r.url().endsWith("/data/snapshots")) creates++;
  });
  await page.getByLabel("Fichier CSV", { exact: true }).setInputFiles({
    name: "malformed.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("id,id\na,1\n"),
  });
  await click(page, "Lire les colonnes CSV");
  await expect(page.getByRole("alert")).toContainText(/en-têtes/);
  expect(creates).toBe(0);
  await expect(
    page.getByRole("button", {
      name: "Créer le snapshot immuable",
      exact: true,
    }),
  ).toHaveCount(0);
});

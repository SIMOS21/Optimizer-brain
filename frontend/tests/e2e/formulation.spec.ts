import { expect, test, type Page } from "@playwright/test";
import { factory, university } from "./support/fixtures";
import { selectOrganization } from "./support/navigation";

test.skip(
  process.env.STUDIO_ASSISTANT_FIXTURE !== "1",
  "Explicit isolated fake-provider launcher required",
);
async function login(
  page: Page,
  fixture: { organization: { id: string }; model: { id: string } } = factory,
  role = "admin",
) {
  await page.goto(`/organizations/${fixture.organization.id}/assistant`);
  await page
    .getByLabel("Identifiant", { exact: true })
    .fill(`studio_demo_${role}`);
  await page
    .getByLabel("Mot de passe", { exact: true })
    .fill(process.env.BRAIN_DEMO_PASSWORD!);
  await page.getByRole("button", { name: "Accéder au workspace" }).click();
  await page
    .getByLabel("Modèle publié de référence")
    .selectOption(fixture.model.id);
}
async function prepare(
  page: Page,
  text = "qty_A ne doit pas dépasser 30 unités.",
) {
  await page.getByLabel("Votre demande en français").fill(text);
  await page.getByRole("button", { name: "Prévisualiser la demande" }).click();
  await expect(
    page.getByRole("checkbox", { name: /Je confirme que ce texte/ }),
  ).toBeVisible();
}
async function send(page: Page) {
  await page
    .getByRole("checkbox", { name: /Je confirme que ce texte/ })
    .check();
  await page
    .getByRole("button", { name: "Envoyer cette demande à NVIDIA" })
    .click();
}
for (const [sector, fixture, text, value] of [
  ["factory", factory, "qty_A ne doit pas dépasser 30 unités.", "30 [unit]"],
  [
    "university",
    university,
    "course_mathematics doit être au plus 1.",
    "1 [1]",
  ],
] as const) {
  for (const width of [1440, 1280, 768, 390]) {
    test(`${sector} formulation ${width}: consent, keyboard, read-only proposal`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 1040 });
      await page.emulateMedia({ reducedMotion: "reduce" });
      const writes: string[] = [];
      page.on("request", (r) => {
        if (
          r.method() === "POST" &&
          /optimization-jobs|scenarios|publish/.test(r.url())
        )
          writes.push(r.url());
      });
      await login(page, fixture, sector === "factory" ? "viewer" : "admin");
      await prepare(page, text);
      const button = page.getByRole("button", {
        name: "Envoyer cette demande à NVIDIA",
      });
      await expect(button).toBeDisabled();
      await page
        .getByRole("checkbox", { name: /Je confirme que ce texte/ })
        .check();
      await button.focus();
      await page.keyboard.press("Enter");
      await expect(page.getByTestId("proposal-expression")).toContainText(
        value,
      );
      await expect(page.getByText(/Impact inconnu/)).toBeVisible();
      expect(writes).toEqual([]);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth > window.innerWidth,
        ),
      ).toBe(false);
      await page.getByTestId("proposal-expression").scrollIntoViewIfNeeded();
      await page.screenshot({
        path: `${process.env.STUDIO_SCREENSHOT_DIR || "test-results/screenshots"}/formulation-${sector}-${width}.png`,
      });
      await page.getByRole("button", { name: "Corriger", exact: true }).click();
      await expect(page.getByLabel("Votre demande en français")).toHaveValue(
        text,
      );
      await page.getByRole("button", { name: "Rejeter", exact: true }).click();
      await expect(
        page.getByText("Proposition rejetée localement"),
      ).toBeVisible();
    });
  }
}
test("clarification is local and only active intent is previewed", async ({
  page,
}) => {
  let calls = 0;
  page.on("request", (r) => {
    if (r.url().endsWith("/constraint-assistant/generate")) calls++;
  });
  await login(page);
  await page.getByLabel("Votre demande en français").fill("qty_A au plus");
  await page.getByRole("button", { name: "Prévisualiser la demande" }).click();
  await expect(
    page
      .getByText(
        "Quelle borne exacte souhaitez-vous imposer ? Aucun montant n’est supposé.",
      )
      .first(),
  ).toBeVisible();
  expect(calls).toBe(0);
  await prepare(page, "30 unités");
  await send(page);
  await expect(page.getByTestId("proposal-expression")).toContainText(
    "30 [unit]",
  );
  expect(calls).toBe(1);
});
test("a late formulation is discarded after changing organization", async ({
  page,
}) => {
  let release!: () => void, arrive!: () => void;
  const held = new Promise<void>((r) => {
      release = r;
    }),
    received = new Promise<void>((r) => {
      arrive = r;
    });
  await page.route("**/constraint-assistant/generate", async (route) => {
    const response = await route.fetch();
    arrive();
    await held;
    await route.fulfill({ response }).catch(() => undefined);
  });
  await login(page);
  await prepare(page);
  await send(page);
  await received;
  await selectOrganization(page, university.organization.id);
  release();
  await expect(page.getByTestId("proposal-expression")).toHaveCount(0);
});
test("provider timeout is explicit without retry or solve", async ({
  page,
}) => {
  let calls = 0;
  await page.route("**/constraint-assistant/generate", async (route) => {
    calls++;
    await route.fulfill({
      status: 504,
      contentType: "application/json",
      body: JSON.stringify({ detail: { code: "LLM_TIMEOUT" } }),
    });
  });
  await login(page);
  await prepare(page);
  await send(page);
  await expect(page.getByRole("alert")).toBeVisible();
  expect(calls).toBe(1);
  await expect(page.getByTestId("proposal-expression")).toHaveCount(0);
});

test("owner approval persists before a separate APPROVER creates only a DRAFT", async ({
  page,
}) => {
  await login(page, factory, "admin");
  const bound = 20 + (Date.now() % 9);
  await prepare(page, `qty_A ne doit pas dépasser ${bound} unités.`);
  const generated = page.waitForResponse(
    (response) =>
      response.url().endsWith("/constraint-assistant/generate") &&
      response.request().method() === "POST",
  );
  await send(page);
  const result = await (await generated).json();
  expect(result.status).toBe("PROPOSAL");
  expect(result.proposal.proposal_hash).toMatch(/^[a-f0-9]{64}$/);

  const api = process.env.STUDIO_API_TARGET!;
  const password = process.env.BRAIN_DEMO_PASSWORD!;
  async function token(username: string) {
    const response = await page.request.post(`${api}/api/v1/auth/login`, {
      data: { username, password },
    });
    expect(response.status()).toBe(200);
    return (await response.json()).access_token as string;
  }
  const ownerToken = await token("studio_demo_admin");
  const approverToken = await token("studio_demo_approver");
  const endpoint = `${api}/api/v1/organizations/${factory.organization.id}/constraint-assistant/proposals`;
  const proposal = { proposal: result.proposal };
  const approval = await page.request.post(`${endpoint}/approve`, {
    headers: { Authorization: `Bearer ${ownerToken}` },
    data: proposal,
  });
  expect(approval.status()).toBe(200);
  const created = await page.request.post(`${endpoint}/create-draft`, {
    headers: { Authorization: `Bearer ${approverToken}` },
    data: proposal,
  });
  const draft = await created.json();
  expect(created.status(), JSON.stringify(draft)).toBe(201);
  expect(draft.model_state).toBe("DRAFT");
  expect(draft.published).toBe(false);
  const model = await page.request.get(
    `${api}/api/v1/organizations/${factory.organization.id}/model-versions/${draft.model_version_id}`,
    { headers: { Authorization: `Bearer ${approverToken}` } },
  );
  expect(model.status()).toBe(200);
  expect((await model.json()).state).toBe("DRAFT");
  const replay = await page.request.post(`${endpoint}/create-draft`, {
    headers: { Authorization: `Bearer ${approverToken}` },
    data: proposal,
  });
  expect(replay.status()).toBe(409);
});

import path from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const ARTIFACT_DIR =
  "C:/Users/rafael.amendes/.gemini/antigravity/brain/f70439ad-65e4-47b4-8799-f85f508dcdc6";

test.describe("VITA Finance Ciclo D — Gate C+ | VITA Copilot | Release Candidate 1.0 E2E", () => {
  test.beforeEach(async ({ request }) => {
    const res = await request.post("/api/onboarding", {
      data: { action: "reset_empty", confirmDestructiveReset: true },
    });
    expect(res.ok()).toBeTruthy();
  });

  test.afterAll(async ({ request }) => {
    await request.post("/api/onboarding", {
      data: { action: "reset_empty", confirmDestructiveReset: true },
    });
  });

  test("Copiloto destaca somente a consulta atual e permite consultar o histórico", async ({ page }) => {
    await page.goto("/inteligencia?tab=copilot");
    const input = page.getByLabel("Pergunta ao Stravix Copilot");
    const ask = page.getByRole("button", { name: "Perguntar ao Copiloto" });
    const first = "Como está meu saldo disponível?";
    const second = "Qual o custo de vida mínimo?";
    await input.fill(first);
    await ask.click();
    await expect(page.getByTestId("copilot-current").getByText(first, { exact: true })).toBeVisible();
    await input.fill(second);
    await ask.click();
    await expect(page.getByTestId("copilot-current").getByText(second, { exact: true })).toBeVisible();
    await expect(page.getByTestId("copilot-current").getByText(first, { exact: true })).toHaveCount(0);
    const history = page.getByRole("button", { name: /Histórico de consultas/ });
    await expect(history).toHaveAttribute("aria-expanded", "false");
    await history.click();
    await page.getByRole("button", { name: new RegExp(first.replace("?", "")) }).click();
    await expect(page.locator("#copilot-history-list").getByText(first, { exact: true }).last()).toBeVisible();
    await page.reload();
    await expect(page.getByTestId("copilot-current").getByText(second, { exact: true })).toBeVisible();
    await expect(history).toHaveAttribute("aria-expanded", "false");
  });

  test("Copilot + DraftAction, Resumo/Notificacoes, Importacao OFX, Backup Dry-Run, Isolamento & PWA/A11y (Desktop + Mobile)", async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => {
      consoleErrors.push(err.message);
    });

    // 1. Verificar manifesto PWA
    const manifestRes = await page.request.get("/manifest.webmanifest");
    expect(manifestRes.status()).toBe(200);
    const manifestJson = (await manifestRes.json()) as { name?: string };
    expect(manifestJson.name).toContain("Stravix Finance");

    // 2. Popular base demo e simular desktop 1440x900
    await page.setViewportSize({ width: 1440, height: 900 });
    const demoRes = await page.request.post("/api/onboarding", {
      data: { action: "load_demo" },
    });
    expect(demoRes.ok()).toBeTruthy();

    await page.goto("/inteligencia?tab=copilot");
    await expect(page.getByTestId("copilot-panel")).toBeVisible();
    await expect(page.getByText(/Modo Determinístico Local/)).toBeVisible();

    // Perguntar e validar fatos + proposta pendente (nunca autoaplicada)
    await page
      .getByLabel("Pergunta ao Stravix Copilot")
      .fill("Monte um planejamento de orçamento para economizar");
    await page.getByRole("button", { name: "Perguntar ao Copiloto" }).click();

    await expect(page.getByText(/Análise determinística/)).toBeVisible({ timeout: 10000 });
    await expect(page.getByTestId("draft-card-pending").first()).toBeVisible();

    // Aplicar proposta explicitamente
    await page.getByRole("button", { name: "Aplicar proposta" }).first().click();
    await expect(
      page.getByText(/Proposta assistida aplicada ao planejamento com segurança/),
    ).toBeVisible({ timeout: 10000 });
    await expect(page.getByTestId("draft-card-applied").first()).toBeVisible();

    // Accessibility + Screenshot Desktop
    const overflowDesktop = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1,
    );
    expect(overflowDesktop).toBe(false);

    await expect(page).toHaveTitle(/Stravix Finance/);
    const axeDesktop = await new AxeBuilder({ page }).analyze();
    const seriousDesktop = axeDesktop.violations.filter(
      (v) => v.impact === "critical" || v.impact === "serious",
    );
    expect(seriousDesktop).toEqual([]);

    await page.screenshot({
      path: path.join(ARTIFACT_DIR, "e2e-copilot-desktop-1440x900.png"),
      fullPage: true,
    });

    // 3. Aba Resumo & Notificacoes
    await page.getByRole("tab", { name: "Resumo & Notificações" }).click();
    await expect(page.getByTestId("reports-notifications-panel")).toBeVisible();
    await expect(page.getByText(/Resumo Financeiro Semanal/)).toBeVisible({ timeout: 10000 });
    await expect(page.getByText(/Central de Notificações/)).toBeVisible();
    await expect(page.getByText(/Relatório Mensal Inteligente/)).toBeVisible();

    await page.getByRole("button", { name: /Tela bloqueada:/ }).click();
    await expect(page.getByRole("button", { name: /Tela bloqueada: Valores visíveis/ })).toBeVisible();

    // 4. Importacao OFX em /importacao
    await page.goto("/importacao");
    await page.locator("#imp-format").selectOption("ofx");
    await page
      .locator("#imp-text")
      .fill(
        "<OFX><STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261206000000<TRNAMT>-79.50<FITID>E2E-OFX-1<NAME>Padaria RC</STMTTRN></OFX>",
      );
    await page.getByRole("button", { name: "Gerar prévia e checar duplicidades" }).click();
    await expect(page.getByText(/Padaria RC/)).toBeVisible({ timeout: 10000 });
    await page.getByRole("button", { name: "Confirmar importação" }).click();
    await expect(page.getByText(/Importação concluída/)).toBeVisible({ timeout: 10000 });

    // 5. Exportacao SHA-256 & Restauracao Dry-Run em /configuracoes
    const exportRes = await page.request.get("/api/privacy?format=json");
    expect(exportRes.ok()).toBeTruthy();
    const backupJsonText = await exportRes.text();
    expect(backupJsonText).toContain("checksumSha256");

    await page.goto("/configuracoes");
    await page.getByLabel("JSON de backup para validação isolada").fill(backupJsonText);
    await page.getByRole("button", { name: "Validar restauração isolada (Dry-Run)" }).click();
    await expect(page.getByTestId("backup-dryrun-result")).toContainText("Backup íntegro");

    // 6. D14 & D15 — Privacidade estrita de membro Parceiro
    const partnerRes = await page.request.post("/api/household", {
      data: { displayName: "Parceira RC", role: "partner" },
    });
    expect(partnerRes.ok()).toBeTruthy();
    const { memberId } = (await partnerRes.json()) as { memberId: string };
    expect(memberId).toBeTruthy();

    await page.goto("/login");
    const partnerOption = await page
      .locator("#auth-member option", { hasText: "Parceira RC" })
      .getAttribute("value");
    expect(partnerOption).toBeTruthy();
    await page.locator("#auth-member").selectOption(partnerOption!);
    await page.getByRole("button", { name: "Entrar no painel" }).click();
    await expect(page).toHaveURL(/\/$/);

    const partnerPrivAcc = await page.request.post("/api/accounts", {
      data: {
        name: "Cofre Parceira RC",
        accountKind: "reserve",
        initialBalanceInput: "8888,00",
        visibility: "private",
      },
    });
    expect(partnerPrivAcc.ok()).toBeTruthy();
    const { accountId: partnerAccId } = (await partnerPrivAcc.json()) as { accountId: string };
    await page.request.post("/api/transactions", {
      data: {
        kind: "expense",
        status: "planned",
        description: "SegredoParceiroE2E",
        amountInput: "8888,00",
        purchaseDate: "2026-12-06",
        dueDate: "2026-12-06",
        accountId: partnerAccId,
        visibility: "private",
      },
    });

    await page.goto("/login");
    const ownerOption = await page
      .locator("#auth-member option", { hasText: "Titular" })
      .getAttribute("value");
    await page.locator("#auth-member").selectOption(ownerOption!);
    await page.getByRole("button", { name: "Entrar no painel" }).click();
    await expect(page).toHaveURL(/\/$/);

    const ownerCopRes = await page.request.post("/api/copilot", {
      data: { action: "ask", scope: "shared", question: "Quanto devo e quanto posso gastar?" },
    });
    const ownerCopText = await ownerCopRes.text();
    expect(ownerCopText).not.toContain("SegredoParceiroE2E");
    expect(ownerCopText).not.toContain("8888");

    // 7. Mobile 390x844
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/inteligencia?tab=copilot");
    await expect(page.getByTestId("copilot-panel")).toBeVisible();

    const overflowMobile = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1,
    );
    expect(overflowMobile).toBe(false);

    await expect(page).toHaveTitle(/Stravix Finance/);
    const axeMobile = await new AxeBuilder({ page }).analyze();
    const seriousMobile = axeMobile.violations.filter(
      (v) => v.impact === "critical" || v.impact === "serious",
    );
    expect(seriousMobile).toEqual([]);

    await page.screenshot({
      path: path.join(ARTIFACT_DIR, "e2e-copilot-mobile-390x844.png"),
      fullPage: true,
    });

    expect(consoleErrors).toEqual([]);
  });
});

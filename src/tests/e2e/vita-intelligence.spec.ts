import path from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const ARTIFACT_DIR =
  "C:/Users/rafael.amendes/.gemini/antigravity/brain/f70439ad-65e4-47b4-8799-f85f508dcdc6";

test.describe("VITA Finance Ciclo C (VITA INTELLIGENCE) E2E", () => {
  test.beforeEach(async ({ request }) => {
    const res = await request.post("/api/onboarding", {
      data: { action: "reset_empty" },
    });
    expect(res.ok()).toBeTruthy();
  });

  test.afterAll(async ({ request }) => {
    await request.post("/api/onboarding", {
      data: { action: "reset_empty" },
    });
  });

  test("empty state (C01), 6 intelligence tabs, missions (C14), memory control, privacy (C12/C20) & dashboard", async ({
    page,
  }, testInfo) => {
    const consoleErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => {
      consoleErrors.push(err.message);
    });

    // 1. C01 — Base vazia em /inteligencia não inventa padrões nem economia
    await page.goto("/inteligencia");
    await expect(page.getByRole("heading", { name: "Central Stravix Intelligence" })).toBeVisible();
    await expect(page.getByText(/Base sem histórico suficiente/)).toBeVisible();
    await expect(page.getByText("Indisponível").first()).toBeVisible();

    // 2. Popular cenário realista com múltiplos meses + conta privada do Titular + Partner + Viewer
    await page.request.post("/api/onboarding", { data: { action: "load_demo" } });
    const dashRes = await page.request.get("/api/dashboard");
    const dash = (await dashRes.json()) as {
      accounts: Array<{ id: string; visibility: string }>;
    };
    const sharedAccId = dash.accounts.find((a) => a.visibility === "shared")!.id;

    // Inserir recorrência e evolução ao longo de meses passados para alimentar FIE/SIE/FHE/Backtesting
    const months = ["2026-07", "2026-08", "2026-09", "2026-10", "2026-11"];
    for (const ym of months) {
      await page.request.post("/api/transactions", {
        data: {
          kind: "income",
          status: "posted",
          description: "Salário Mensal",
          amountInput: "7500,00",
          purchaseDate: `${ym}-05`,
          accountId: sharedAccId,
          categoryId: "cat-salario",
          visibility: "shared",
        },
      });
      await page.request.post("/api/transactions", {
        data: {
          kind: "expense",
          status: "posted",
          description: "Streaming Familiar",
          amountInput: ym >= "2026-10" ? "69,90" : "45,00",
          purchaseDate: `${ym}-10`,
          accountId: sharedAccId,
          categoryId: "cat-assinaturas",
          visibility: "shared",
        },
      });
      await page.request.post("/api/transactions", {
        data: {
          kind: "expense",
          status: "posted",
          description: "Delivery Fim de Semana",
          amountInput: "140,00",
          purchaseDate: `${ym}-18`,
          accountId: sharedAccId,
          categoryId: "cat-restaurantes",
          visibility: "shared",
        },
      });
    }

    // Despesa privada e preferência privada do Titular (não podem vazar ao Partner)
    const privAccRes = await page.request.post("/api/accounts", {
      data: {
        name: "Cofre Privado Titular",
        accountKind: "checking",
        initialBalanceInput: "2500,00",
        visibility: "private",
      },
    });
    expect(privAccRes.ok()).toBeTruthy();

    await page.request.post("/api/intelligence", {
      data: {
        action: "save_preference",
        preferenceKey: "segredo_privado_titular",
        preferenceValue: "Reserva secreta 9876",
        visibility: "private",
      },
    });

    // Convidar Partner e Viewer
    await page.request.post("/api/household", {
      data: { displayName: "Parceiro C", role: "partner" },
    });
    await page.request.post("/api/household", {
      data: { displayName: "Viewer C", role: "viewer" },
    });

    // 3. Visitar /inteligencia carregada, validar A11y + Screenshot
    await page.goto("/inteligencia");
    await expect(page.getByText(/Saúde Financeira \(FHS\)/)).toBeVisible();
    await expect(page.getByText(/Jornada de Estabilização/)).toBeVisible();

    const axeIntel = await new AxeBuilder({ page }).analyze();
    expect(
      axeIntel.violations.filter((v) => v.impact === "critical" || v.impact === "serious"),
    ).toEqual([]);

    const overflowIntel = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(overflowIntel).toBe(false);

    await page.screenshot({
      path: path.join(ARTIFACT_DIR, `e2e-intelligence-${testInfo.project.name}.png`),
      fullPage: true,
    });

    // 4. Navegar por todas as 6 abas e testar interações reais
    await page.getByRole("tab", { name: "Oportunidades" }).click();
    await expect(page.getByRole("heading", { name: /Central Unificada de Recomendações/ })).toBeVisible();
    const activateBtn = page.getByRole("button", { name: "Ativar missão" }).first();
    if (await activateBtn.isVisible()) {
      await activateBtn.click();
      await expect(page.getByText(/Missão financeira ativada/)).toBeVisible();
    }

    await page.getByRole("tab", { name: "Padrões de consumo" }).click();
    await expect(page.getByRole("heading", { name: /Recorrências Inteligentes/ })).toBeVisible();
    const confirmRecBtn = page.getByRole("button", { name: "Confirmar" }).first();
    if (await confirmRecBtn.isVisible()) {
      await confirmRecBtn.click();
      await expect(page.getByText(/Recorrência confirmada/)).toBeVisible();
    }

    await page.getByRole("tab", { name: "Plano de ação" }).click();
    await expect(page.getByRole("heading", { name: /Missões Financeiras Executáveis/ })).toBeVisible();
    const completeMissionBtn = page.getByRole("button", { name: "Concluir missão" }).first();
    if (await completeMissionBtn.isVisible()) {
      await completeMissionBtn.click();
      await expect(page.getByText(/pendente de verificação real/)).toBeVisible();
    }

    await page.getByRole("tab", { name: "Evolução financeira" }).click();
    await expect(page.getByRole("heading", { name: /Histórico Versionado/ })).toBeVisible();
    await expect(page.getByRole("heading", { name: /Avaliação Walk-Forward/ })).toBeVisible();

    await page.getByRole("tab", { name: "O que o Stravix aprendeu" }).click();
    await expect(page.getByRole("heading", { name: /Qualidade dos Dados/ })).toBeVisible();
    await page.getByLabel("Chave da preferência").fill("limite_lazer_casal");
    await page.getByLabel("Valor / Diretriz").fill("R$ 600,00");
    await page.getByRole("button", { name: "Salvar preferência explícita" }).click();
    await expect(page.getByText("limite_lazer_casal")).toBeVisible();

    // 5. Trocar para Partner e confirmar isolamento total do segredo privado do Titular (C12 & C20)
    await page.goto("/login");
    const partnerOption = await page
      .locator("#auth-member option", { hasText: "Parceiro C" })
      .getAttribute("value");
    await page.locator("#auth-member").selectOption(partnerOption!);
    await page.getByRole("button", { name: "Entrar no painel" }).click();
    await expect(page).toHaveURL(/\/$/);

    // Dashboard evoluído preserva SafeToSpend e exibe Pulso Stravix Intelligence
    await expect(page.getByText("Pulso Stravix Intelligence")).toBeVisible();
    const overflowHome = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(overflowHome).toBe(false);

    await page.goto("/inteligencia");
    await page.getByRole("button", { name: "Meu Espaço Pessoal" }).click();
    await page.getByRole("tab", { name: "O que o Stravix aprendeu" }).click();
    await expect(page.getByText("segredo_privado_titular")).toHaveCount(0);

    // 6. Trocar para Viewer e confirmar 403 em escrita
    await page.goto("/login");
    const viewerOption = await page
      .locator("#auth-member option", { hasText: "Viewer C" })
      .getAttribute("value");
    await page.locator("#auth-member").selectOption(viewerOption!);
    await page.getByRole("button", { name: "Entrar no painel" }).click();
    await expect(page).toHaveURL(/\/$/);

    const viewerIntelPost = await page.request.post("/api/intelligence", {
      data: {
        action: "save_preference",
        preferenceKey: "hack",
        preferenceValue: "1",
      },
    });
    expect(viewerIntelPost.status()).toBe(403);

    expect(consoleErrors).toEqual([]);
  });
});

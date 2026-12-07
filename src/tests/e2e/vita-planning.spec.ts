import path from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const ARTIFACT_DIR =
  "C:/Users/rafael.amendes/.gemini/antigravity/brain/f70439ad-65e4-47b4-8799-f85f508dcdc6";

test.describe("VITA Finance Ciclo B (VITA PLANNING) & Auth/Privacy E2E", () => {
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

  test("auth session lifecycle, private isolation, viewer 403, and full Cycle B planning workflows", async ({
    page,
  }, testInfo) => {
    const consoleErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => {
      consoleErrors.push(err.message);
    });

    // 1. Setup: criar conta compartilhada, conta privada do Titular, e membros Partner + Viewer
    await page.goto("/contas");
    await page.getByLabel("Nome da conta").fill("Conta Compartilhada");
    await page.getByLabel("Saldo inicial (R$)").fill("5000,00");
    await page.getByRole("button", { name: "Criar conta" }).click();
    await expect(page.getByRole("heading", { name: "Conta Compartilhada" })).toBeVisible();

    await page.getByLabel("Nome da conta").fill("Carteira Pessoal Titular");
    await page.getByLabel("Saldo inicial (R$)").fill("3000,00");
    await page.getByLabel("Visibilidade familiar").selectOption("private");
    await page.getByRole("button", { name: "Criar conta" }).click();
    await expect(page.getByRole("heading", { name: "Carteira Pessoal Titular" })).toBeVisible();

    await page.goto("/familia");
    await page.getByLabel("Nome").fill("Parceiro Teste");
    await page.getByLabel("Papel no espaço familiar").selectOption("partner");
    await page.getByRole("button", { name: "Convidar / Adicionar" }).click();
    await expect(page.getByText("Parceiro Teste")).toBeVisible();

    await page.getByLabel("Nome").fill("Observador Teste");
    await page.getByLabel("Papel no espaço familiar").selectOption("viewer");
    await page.getByRole("button", { name: "Convidar / Adicionar" }).click();
    await expect(page.getByText("Observador Teste")).toBeVisible();

    // 2. Testar Logout -> Redirect para /login & Bloqueio 401 na API
    await page.goto("/login");
    await page.getByRole("button", { name: "Encerrar sessão (Logout)" }).click();
    await expect(page.getByText("Sessão encerrada")).toBeVisible();

    const unauthDash = await page.request.get("/api/dashboard");
    expect(unauthDash.status()).toBe(401);

    await page.goto("/");
    await expect(page).toHaveURL(/\/login/);

    // 3. Login como Partner -> NÃO pode ver conta private do Titular!
    const partnerOption = await page
      .locator("#auth-member option", { hasText: "Parceiro Teste" })
      .getAttribute("value");
    expect(partnerOption).toBeTruthy();
    await page.locator("#auth-member").selectOption(partnerOption!);
    await page.getByRole("button", { name: "Entrar no painel" }).click();
    await expect(page).toHaveURL(/\/$/);

    await page.goto("/contas");
    await expect(page.getByRole("heading", { name: "Conta Compartilhada" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Carteira Pessoal Titular" })).toHaveCount(0);

    // 4. Login como Viewer -> Bloqueio 403 ao tentar gravar transação
    await page.goto("/login");
    const viewerOption = await page
      .locator("#auth-member option", { hasText: "Observador Teste" })
      .getAttribute("value");
    await page.locator("#auth-member").selectOption(viewerOption!);
    await page.getByRole("button", { name: "Entrar no painel" }).click();
    await expect(page).toHaveURL(/\/$/);

    const viewerWrite = await page.request.post("/api/budgets", {
      data: {
        action: "create_budget",
        name: "Hack Viewer",
        plannedIncomeInput: "1000,00",
        envelopes: [],
      },
    });
    expect(viewerWrite.status()).toBe(403);

    // 5. Voltar para Titular (Owner) e executar fluxo completo do Ciclo B
    await page.goto("/login");
    const ownerOption = await page
      .locator("#auth-member option", { hasText: "Titular" })
      .getAttribute("value");
    await page.locator("#auth-member").selectOption(ownerOption!);
    await page.getByRole("button", { name: "Entrar no painel" }).click();
    await expect(page).toHaveURL(/\/$/);

    // 5.1 Planejamento -> Orçamento aprovado -> impacta SafeToSpend
    await page.goto("/planejamento");
    await expect(page.getByRole("heading", { name: "Central de Planejamento" })).toBeVisible();
    await page.getByRole("button", { name: "Aprovar orçamento" }).click();
    await expect(page.getByText(/Orçamento versão v1 salvo/)).toBeVisible();
    await page.reload();
    await expect(page.getByText("R$ 1.200,00").first()).toBeVisible();

    const axePlan = await new AxeBuilder({ page }).analyze();
    expect(
      axePlan.violations.filter((v) => v.impact === "critical" || v.impact === "serious"),
    ).toEqual([]);

    await page.screenshot({
      path: path.join(ARTIFACT_DIR, `e2e-planning-${testInfo.project.name}.png`),
      fullPage: true,
    });

    // 5.2 Fluxo Futuro, Dívidas, Custo de Vida, Simulador & Podemos Comprar, Fechamento
    await page.getByRole("tab", { name: "Fluxo Futuro" }).click();
    await expect(page.getByRole("heading", { name: "Fluxo de Caixa Preditivo" })).toBeVisible();

    await page.getByRole("tab", { name: "Dívidas" }).click();
    await page.getByPlaceholder("Credor (ex: Banco X)").fill("Banco Alfa");
    await page.getByPlaceholder("Saldo devedor (R$)").fill("2000,00");
    await page.getByPlaceholder("Parcela (R$)").fill("250,00");
    await page.getByRole("button", { name: "Adicionar dívida" }).click();
    await expect(page.getByText("R$ 2.000,00").first()).toBeVisible();

    await page.getByRole("tab", { name: "Custo de Vida" }).click();
    await expect(page.getByRole("heading", { name: "Custo de Vida (CLE)" })).toBeVisible();

    await page.getByRole("tab", { name: "Simulador & Compra" }).click();
    await page.getByRole("button", { name: "Simular e salvar" }).click();
    await expect(page.getByText(/SafeToSpend após cenário/)).toBeVisible();
    await page.getByRole("button", { name: "Avaliar compra" }).click();
    await expect(page.getByText(/Compatível|Risco financeiro|Adiamento/).first()).toBeVisible();

    await page.getByRole("tab", { name: "Fechamento" }).click();
    await page.getByRole("button", { name: "Gerar fechamento do mês" }).click();
    await expect(page.getByText(/Fechamento mensal v1 gerado/)).toBeVisible();

    // 5.3 Objetivos, Reservas, RFPE & Patrimônio (WEE)
    await page.goto("/objetivos");
    await page.getByPlaceholder("Nome da reserva").fill("Emergência");
    await page.getByPlaceholder("Saldo (R$)").fill("1000,00");
    await page.getByRole("button", { name: "Criar reserva" }).click();
    await expect(page.getByText("Emergência")).toBeVisible();

    await page.getByPlaceholder("Nome do projeto").fill("Viagem");
    await page.getByPlaceholder("Meta (R$)").fill("5000,00");
    await page.getByRole("button", { name: "Criar meta" }).click();
    await expect(page.getByText(/Viagem \(0%\)/)).toBeVisible();

    await page.getByRole("button", { name: "Calcular plano reverso" }).click();
    await expect(page.getByText(/Economia mensal necessária/)).toBeVisible();

    await page.getByPlaceholder("Bem (ex: Veículo)").fill("Sedan 2022");
    await page.getByPlaceholder("Valor estimado (R$)").fill("65000,00");
    await page.getByRole("button", { name: "Registrar bem patrimonial" }).click();
    await expect(page.getByText(/Sedan 2022/)).toBeVisible();

    // 5.4 Importação CSV
    await page.goto("/importacao");
    await page.getByRole("button", { name: "Gerar prévia e checar duplicidades" }).click();
    await expect(page.getByRole("button", { name: "Confirmar importação" })).toBeVisible();
    await page.getByRole("button", { name: "Confirmar importação" }).click();
    await expect(page.getByText(/Importação concluída: 2 lançamento/)).toBeVisible();

    // 5.5 Verificar zero overflow horizontal e Home com orçamento integrado
    await page.goto("/");
    await expect(page.getByText("Integrado ao orçamento")).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(overflow).toBe(false);

    expect(consoleErrors).toEqual([]);
  });
});

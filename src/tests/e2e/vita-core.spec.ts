import path from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const ARTIFACT_DIR =
  "C:/Users/rafael.amendes/.gemini/antigravity/brain/f70439ad-65e4-47b4-8799-f85f508dcdc6";

test.describe("VITA Finance Ciclo A — E2E, Responsividade & Acessibilidade", () => {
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

  test("complete user flow, accounting invariants, zero horizontal overflow, and axe-core accessibility", async ({
    page,
  }, testInfo) => {
    const consoleErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => {
      consoleErrors.push(err.message);
    });

    // 1. Início em estado vazio didático
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Central Financeira" })).toBeVisible();
    await expect(page.getByText("Comece seu controle financeiro sem complicação")).toBeVisible();

    // Verifica zero overflow horizontal e acessibilidade na home vazia
    const overflowHome = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(overflowHome).toBe(false);

    const axeHome = await new AxeBuilder({ page }).analyze();
    const seriousHome = axeHome.violations.filter(
      (v) => v.impact === "critical" || v.impact === "serious",
    );
    expect(seriousHome).toEqual([]);

    // 2. Criar duas contas em /contas
    await page.goto("/contas");
    await page.getByLabel("Nome da conta").fill("Nubank Conjunto");
    await page.getByLabel("Saldo inicial (R$)").fill("1000,00");
    await page.getByRole("button", { name: "Criar conta" }).click();
    await expect(page.getByRole("heading", { name: "Nubank Conjunto" })).toBeVisible();

    await page.getByLabel("Nome da conta").fill("Inter Conjunto");
    await page.getByLabel("Saldo inicial (R$)").fill("0,00");
    await page.getByRole("button", { name: "Criar conta" }).click();
    await expect(page.getByRole("heading", { name: "Inter Conjunto" })).toBeVisible();

    // 3. Criar cartão em /cartoes
    await page.goto("/cartoes");
    await page.getByLabel("Nome do cartão").fill("Cartão VITA");
    await page.getByLabel("Limite (R$)").fill("3000,00");
    await page.getByRole("button", { name: "Cadastrar cartão" }).click();
    await expect(page.getByRole("heading", { name: /Cartão VITA/ })).toBeVisible();

    // 4. Lançamento rápido na Home: Transferência R$ 500 (Caso A) + Compra Cartão R$ 100 em 3x (Casos B/C)
    await page.goto("/");
    const isMobile = (page.viewportSize()?.width ?? 1440) < 768;
    const openQuickEntry = async () => {
      if (isMobile) {
        await page.getByTestId("fab-quick-entry").click();
      } else {
        await page.getByRole("button", { name: "Novo lançamento" }).click();
      }
      await expect(page.getByRole("dialog")).toBeVisible();
    };

    // Transferência de R$ 500
    await openQuickEntry();
    await page.getByRole("button", { name: "Transf." }).click();
    await page.getByLabel("Valor (R$)").fill("500,00");
    await page.getByLabel("Descrição / Estabelecimento").fill("Reserva Interna");
    await page.getByRole("button", { name: "Confirmar lançamento" }).click();
    await expect(page.getByRole("dialog")).toBeHidden();

    // Saldo líquido consolidado permanece R$ 1.000,00 após transferência!
    await expect(page.getByText("R$ 1.000,00").first()).toBeVisible();

    // Compra parcelada de R$ 100,00 em 3x no cartão
    await openQuickEntry();
    await page.getByRole("button", { name: "Cartão" }).click();
    await page.getByLabel("Valor (R$)").fill("100,00");
    await page.getByLabel("Descrição / Estabelecimento").fill("Farmácia Central");
    await page.getByLabel("Parcelas").fill("3");
    await page.getByRole("button", { name: "Confirmar lançamento" }).click();
    await expect(page.getByRole("dialog")).toBeHidden();

    // Limite utilizado deve ser exatamente R$ 100,00 e disponível R$ 2.900,00
    await expect(page.getByText("Disp: R$ 2.900,00")).toBeVisible();

    // Screenshot de evidência da Home populada
    await page.screenshot({
      path: path.join(ARTIFACT_DIR, `e2e-home-${testInfo.project.name}.png`),
      fullPage: true,
    });

    // 5. Movimentações e Três Visões Financeiras
    await page.goto("/movimentacoes");
    await expect(page.getByRole("heading", { name: /Movimentações/ })).toBeVisible();
    await expect(page.getByText("R$ 100,00").first()).toBeVisible(); // V1 Consumo = R$ 100,00 (transferência neutra!)

    const overflowMov = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(overflowMov).toBe(false);

    const axeMov = await new AxeBuilder({ page }).analyze();
    expect(
      axeMov.violations.filter((v) => v.impact === "critical" || v.impact === "serious"),
    ).toEqual([]);

    // 6. Pagamento parcial da primeira parcela em /cartoes
    await page.goto("/cartoes");
    await expect(page.getByText("R$ 33,34")).toBeVisible(); // 1ª parcela com centavo residual!
    await page.getByRole("button", { name: "Registrar pagamento" }).first().click();
    await page.getByPlaceholder("Valor (R$)").fill("13,34");
    await page.getByRole("button", { name: "Confirmar pagamento" }).click();
    await expect(page.getByText("Pagamento parcial")).toBeVisible();
    await expect(page.getByText("R$ 20,00")).toBeVisible(); // Restante exato sem inventar juros

    // 7. Calendário, Onboarding e Privacidade
    await page.goto("/calendario");
    await expect(page.getByRole("heading", { name: "Calendário Financeiro" })).toBeVisible();

    await page.goto("/configuracoes");
    await expect(page.getByRole("switch")).toHaveAttribute("aria-checked", "false"); // Caso H

    expect(consoleErrors).toEqual([]);
  });
});

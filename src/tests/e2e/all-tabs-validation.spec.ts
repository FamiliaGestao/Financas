import { expect, test } from "@playwright/test";

const PROTECTED_ROUTES: Array<{ path: string; heading: string | RegExp }> = [
  { path: "/", heading: "Central Financeira" },
  { path: "/movimentacoes", heading: /Movimentações/ },
  { path: "/planejamento", heading: "Central de Planejamento" },
  { path: "/objetivos", heading: /Objetivos, Reservas & Patrimônio/ },
  { path: "/inteligencia", heading: "Central Stravix Intelligence" },
  { path: "/contas", heading: "Contas e Conciliação" },
  { path: "/cartoes", heading: "Cartões de Crédito e Faturas" },
  { path: "/calendario", heading: "Calendário Financeiro" },
  { path: "/importacao", heading: /Importação de Extratos/ },
  { path: "/familia", heading: /Família & Permissões/ },
  { path: "/acessos", heading: "Gestão de Acessos" },
  { path: "/onboarding", heading: /Diagnóstico & Onboarding Progressivo/ },
  { path: "/configuracoes", heading: /Privacidade, Segurança & LGPD/ },
];

const PLANNING_TABS = [
  "Orçamentos",
  "Fluxo Futuro",
  "Dívidas",
  "Custo de Vida",
  "Simulador & Compra",
  "Fechamento",
];

const INTELLIGENCE_TABS = [
  "Visão geral",
  "Stravix Copilot",
  "Resumo & Notificações",
  "Oportunidades",
  "Padrões de consumo",
  "Plano de ação",
  "Evolução financeira",
  "O que o Stravix aprendeu",
];

test.describe("VITA Finance — Validação Completa de Todas as 13 Rotas e Sub-abas", () => {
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

  test("valida todas as 13 rotas, 6 abas de Planejamento, 8 abas de Inteligência e reloads sem erros 500/console", async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    const serverErrors: Array<{ url: string; status: number }> = [];

    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => {
      pageErrors.push(err.message);
    });
    page.on("response", (res) => {
      if (res.status() >= 500) {
        serverErrors.push({ url: res.url(), status: res.status() });
      }
    });

    // Popular cenário demo para exercitar renderização com dados reais em todas as abas
    const demoRes = await page.request.post("/api/onboarding", {
      data: { action: "load_demo" },
    });
    expect(demoRes.ok()).toBeTruthy();

    // 1. Validar todas as 12 rotas autenticadas
    for (const route of PROTECTED_ROUTES) {
      const response = await page.goto(route.path);
      expect(response?.status() ?? 0, `Status inesperado em ${route.path}`).toBeLessThan(400);
      await expect(page.getByRole("heading", { level: 1, name: route.heading })).toBeVisible({
        timeout: 10000,
      });
    }

    // 2. Validar rota pública /login (autenticado mostra controle de sessão)
    const loginRes = await page.goto("/login");
    expect(loginRes?.status() ?? 0).toBeLessThan(400);
    await expect(page.getByRole("heading", { level: 1, name: "Stravix Finance" })).toBeVisible();

    // 3. Validar todas as 6 sub-abas de /planejamento
    await page.goto("/planejamento");
    for (const tabLabel of PLANNING_TABS) {
      const tab = page.getByRole("tab", { name: tabLabel });
      await tab.click();
      await expect(tab).toHaveAttribute("aria-selected", "true");
    }

    // 4. Validar todas as 8 sub-abas de /inteligencia + alternância de escopo + 2 reloads
    await page.goto("/inteligencia");
    for (const tabLabel of INTELLIGENCE_TABS) {
      const tab = page.getByRole("tab", { name: tabLabel });
      await tab.click();
      await expect(tab).toHaveAttribute("aria-selected", "true");
    }

    // Alternar escopo Pessoal -> Família
    await page.getByRole("button", { name: "Meu Espaço Pessoal" }).click();
    await expect(page.getByText(/escopo pessoal/i)).toBeVisible({ timeout: 10000 });
    await page.getByRole("button", { name: "Família (Compartilhado)" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Central Stravix Intelligence" })).toBeVisible();

    // Recarregar /inteligencia 2x consecutivas para garantir idempotência sem erro 500
    for (let i = 0; i < 2; i += 1) {
      const reloadRes = await page.reload();
      expect(reloadRes?.status() ?? 0, `Reload #${i + 1} de /inteligencia falhou`).toBeLessThan(400);
      await expect(page.getByRole("heading", { level: 1, name: "Central Stravix Intelligence" })).toBeVisible();
    }

    expect(serverErrors, "Respostas HTTP >= 500 detectadas").toEqual([]);
    expect(pageErrors, "Exceções não tratadas na página").toEqual([]);
    expect(consoleErrors, "Erros de console detectados").toEqual([]);
  });

  test("mantém a sidebar fixa com rolagem independente e preserva a navegação mobile", async ({ page }) => {
    await page.goto("/planejamento");
    const sidebar = page.getByTestId("desktop-sidebar");
    const content = page.getByTestId("app-content");
    const viewport = page.viewportSize();
    if (!viewport) throw new Error("Viewport indisponível");
    if (viewport.width < 1024) {
      await expect(sidebar).toBeHidden();
      await expect(page.getByRole("navigation", { name: "Navegação móvel" })).toBeVisible();
      return;
    }
    await page.setViewportSize({ width: viewport.width, height: 640 });
    await expect(sidebar).toBeVisible();
    await expect(sidebar).toHaveCSS("position", "fixed");
    const before = await sidebar.boundingBox();
    const main = await content.boundingBox();
    expect(before).not.toBeNull();
    expect(main).not.toBeNull();
    expect(main!.x).toBeGreaterThanOrEqual(before!.x + before!.width - 1);
    // Ensure the page actually scrolls even with a nearly empty test dataset.
    await page.locator("main").evaluate((node) => {
      const spacer = document.createElement("div");
      spacer.style.height = "1600px";
      spacer.setAttribute("aria-hidden", "true");
      node.appendChild(spacer);
    });
    await page.evaluate(() => window.scrollTo(0, 600));
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(100);
    const after = await sidebar.boundingBox();
    expect(after!.y).toBeCloseTo(before!.y, 0);
    expect(after!.height).toBeCloseTo(640, 0);
    const nav = page.getByTestId("sidebar-navigation-scroll");
    await expect(nav).toHaveCSS("overflow-y", "auto");
    const scrollable = await nav.evaluate((node) => node.scrollHeight > node.clientHeight);
    expect(scrollable).toBeTruthy();
    await nav.getByRole("link", { name: "Sessão e Acesso" }).scrollIntoViewIfNeeded();
    await expect(nav.getByRole("link", { name: "Sessão e Acesso" })).toBeInViewport();
    await expect.poll(() => nav.evaluate((node) => node.scrollTop)).toBeGreaterThan(0);
    expect((await sidebar.boundingBox())!.y).toBeCloseTo(before!.y, 0);
  });

  test("Inteligência matte: navegação direta, paginação, busca e preferência visual", async ({ page, request }) => {
    for (let i = 1; i <= 14; i += 1) {
      const response = await request.post("/api/intelligence", { data: {
        action: "save_preference", preferenceKey: `matte_paginacao_${String(i).padStart(2,"0")}`,
        preferenceValue: `Diretriz de teste ${i}`, visibility: "shared"
      }});
      expect(response.ok()).toBeTruthy();
    }
    await page.goto("/inteligencia?tab=learned");
    await expect(page.getByRole("tab", { name: "O que o Stravix aprendeu" })).toHaveAttribute("aria-selected", "true");
    const pager = page.getByRole("group", { name: "Paginação de preferências" });
    await expect(pager).toBeVisible();
    await expect(pager).toContainText("1–6 de 14");
    await pager.getByRole("button", { name: "Próxima página de preferências" }).click();
    await expect(pager).toContainText("7–12 de 14");
    await pager.getByRole("button", { name: "Última página de preferências" }).click();
    await expect(pager).toContainText("13–14 de 14");
    await page.getByRole("textbox", { name: "Buscar preferências" }).fill("matte_paginacao_14");
    await expect(pager).toContainText("1–1 de 1");
    await expect(page.getByText("matte_paginacao_14", { exact: false }).first()).toBeVisible();
    await page.getByRole("tab", { name: "Visão geral" }).click();
    await expect(page.getByRole("heading", { name: "Central Stravix Intelligence" })).toBeVisible();
    await expect(page.getByRole("tab", { name: "Visão geral" })).toHaveAttribute("aria-selected", "true");
    await expect(page.locator("html")).toHaveCSS("background-color", "rgb(18, 19, 22)");
    await page.getByRole("button", { name: "Ativar tema claro" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-finance-theme", "light");
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-finance-theme", "light");
    await page.getByRole("button", { name: "Ativar tema escuro" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-finance-theme", "dark");
  });

  test("Gestão de Acessos: família autorizada, usuário, alteração de perfil e bloqueio de observador", async ({ page }) => {
    const initial = await page.request.get("/api/access");
    expect(initial.ok()).toBeTruthy();
    const overview = await initial.json() as {householdId:string;userId:string;role:string};
    expect(overview.role).toBe("owner");
    const deniedFamily = await page.request.get("/api/access?householdId=unauthorized-family");
    expect(deniedFamily.status()).toBe(403);
    await page.goto("/acessos");
    await expect(page.getByRole("heading",{name:"Gestão de Acessos"})).toBeVisible();
    await page.getByRole("button",{name:"Convites",exact:true}).click();
    await page.getByLabel("Nome",{exact:true}).fill("Observador de teste");
    await page.getByLabel("E-mail autorizado").fill("access-test@example.invalid");
    await page.getByLabel("Perfil",{exact:true}).selectOption("member");
    await page.getByRole("button",{name:"Criar convite"}).click();
    await expect(page.getByRole("status").filter({hasText:"Integrante adicionado"})).toBeVisible();
    await page.getByRole("button",{name:"Usuários",exact:true}).click();
    await page.getByRole("combobox",{name:"Perfil de Observador de teste"}).selectOption("viewer");
    await expect(page.getByRole("status").filter({hasText:"Perfil atualizado"})).toBeVisible();
    const updated=await (await page.request.get("/api/access")).json() as {members:Array<{id:string;userId:string;displayName:string;role:string}>};
    const target=updated.members.find(m=>m.displayName==="Observador de teste");
    expect(target?.role).toBe("viewer");
    const own=updated.members.find(m=>m.userId===overview.userId)!;
    const self=await page.request.post("/api/access",{data:{action:"update",householdId:overview.householdId,memberId:own.id,role:"viewer",status:"revoked"}});
    expect(self.status()).toBe(403);
    await page.request.post("/api/auth",{data:{userId:target!.userId}});
    const blocked=await page.request.post("/api/access",{data:{action:"invite",householdId:overview.householdId,displayName:"Intruso",email:"blocked@example.invalid",role:"partner"}});
    expect(blocked.status()).toBe(403);
    await page.request.post("/api/auth",{data:{userId:overview.userId}});
  });
});

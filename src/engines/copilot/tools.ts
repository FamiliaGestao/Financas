import { z } from "zod";
import { formatBrl, maxCents, sumCents } from "@/domain/money";
import type {
  Asset,
  Budget,
  Category,
  CopilotFact,
  CopilotToolExecutionResult,
  CopilotToolName,
  CreditCard,
  CreditCardStatement,
  DataQualityReport,
  Debt,
  FinancialGoal,
  FinancialHealthScoreResult,
  FinancialMission,
  FinancialPreference,
  FinancialReserve,
  FinancialTransaction,
  IncomeSource,
  Installment,
  LedgerAccount,
  LedgerJournalEntry,
  MonthlyClosure,
  RecurringTransaction,
  SavingsOpportunity,
  SeasonalEvent,
  StabilizationStageResult,
  Visibility,
} from "@/domain/types";
import { evaluateBudget } from "@/engines/bie/budget";
import { computeCashFlowForecast, type ForecastHorizonDays } from "@/engines/cffe/cash-flow";
import { computeCostOfLiving } from "@/engines/cle/cost-of-living";
import { evaluateDebts } from "@/engines/dme/debt";
import { computeLedgerBalances } from "@/engines/fce/ledger";
import { computeThreeFinancialViews } from "@/engines/fce/reconciliation";
import { runFinancialIntelligenceEngine } from "@/engines/fie/intelligence";
import { evaluateGoals } from "@/engines/gpe/goals";
import { evaluatePurchaseDecision } from "@/engines/purchase/purchase-eval";
import { computeReverseFinancialPlan } from "@/engines/rfpe/reverse-plan";
import { computeSafeToSpend, type AccountWithBalance } from "@/engines/safe-to-spend/safe-to-spend";
import { runWhatIfSimulation } from "@/engines/simulator/what-if";
import { computeWealthEvolution } from "@/engines/wee/wealth";
import type { SecurityContext } from "@/security/auth";

export const COPILOT_TOOLS_VERSION = "copilot-tools-v1.0.0";

export interface ScopedToolDataset {
  ctx: SecurityContext;
  scope: "shared" | "personal";
  today: string;
  monthStart: string;
  monthEnd: string;
  accounts: readonly AccountWithBalance[];
  ledgerAccounts: readonly LedgerAccount[];
  journalEntries: readonly LedgerJournalEntry[];
  categories: readonly Category[];
  incomeSources: readonly IncomeSource[];
  creditCards: readonly CreditCard[];
  statements: readonly CreditCardStatement[];
  installments: readonly Installment[];
  recurrences: readonly RecurringTransaction[];
  transactions: readonly FinancialTransaction[];
  reserves: readonly FinancialReserve[];
  goals: readonly FinancialGoal[];
  budgets: readonly Budget[];
  seasonalEvents: readonly SeasonalEvent[];
  debts: readonly Debt[];
  assets: readonly Asset[];
  monthlyClosures: readonly MonthlyClosure[];
  preferences: readonly FinancialPreference[];
  dataQuality: DataQualityReport;
  fhs: FinancialHealthScoreResult;
  stage: StabilizationStageResult;
  opportunities: readonly SavingsOpportunity[];
  consolidatedMonthlyPotentialCents: bigint;
  missions: readonly FinancialMission[];
  essentialMonthlyEstimateCents: bigint | null;
  desiredStandardMonthlyCents: bigint | null;
}

export interface CopilotToolMetadata {
  name: CopilotToolName;
  description: string;
  version: string;
  readOnly: true;
  inputSchema: z.ZodTypeAny;
}

const emptyInputSchema = z.strictObject({});
const horizonInputSchema = z.strictObject({
  horizonDays: z.union([z.literal(7), z.literal(30), z.literal(60), z.literal(90), z.literal(180), z.literal(365)]).optional(),
});
const periodCompareInputSchema = z.strictObject({
  previousYearMonth: z.string().regex(/^\d{4}-\d{2}$/).optional(),
  currentYearMonth: z.string().regex(/^\d{4}-\d{2}$/).optional(),
});
const simulateInputSchema = z.strictObject({
  scenarioType: z
    .enum([
      "installment_purchase",
      "cash_purchase",
      "income_loss",
      "income_increase",
      "debt_payoff",
      "expense_reduction",
      "travel",
      "emergency",
      "new_financing",
      "goal_contribution_increase",
    ])
    .default("expense_reduction"),
  amountCents: z.number().int().positive().default(50000),
  installmentCount: z.number().int().min(1).max(120).optional(),
});
const purchaseEvalInputSchema = z.strictObject({
  itemName: z.string().trim().min(1).default("Compra planejada"),
  amountCents: z.number().int().positive().default(100000),
  installmentCount: z.number().int().min(1).max(60).default(1),
  necessity: z.enum(["essential", "important", "desire"]).default("important"),
  urgency: z.enum(["immediate", "soon", "flexible"]).default("flexible"),
});
const reversePlanInputSchema = z.strictObject({
  goalName: z.string().trim().min(1).default("Objetivo planejado"),
  targetCents: z.number().int().positive().default(1000000),
  desiredMonths: z.number().int().min(1).max(360).default(12),
});

export const COPILOT_TOOL_REGISTRY: Record<CopilotToolName, CopilotToolMetadata> = {
  getFinancialOverview: { name: "getFinancialOverview", description: "Resumo geral determinístico da família no escopo autorizado.", version: COPILOT_TOOLS_VERSION, readOnly: true, inputSchema: emptyInputSchema },
  getAccountBalances: { name: "getAccountBalances", description: "Saldos conciliados e calculados das contas.", version: COPILOT_TOOLS_VERSION, readOnly: true, inputSchema: emptyInputSchema },
  getSafeToSpend: { name: "getSafeToSpend", description: "Indicador SafeToSpend V2 nos horizontes próxima renda e fim do mês.", version: COPILOT_TOOLS_VERSION, readOnly: true, inputSchema: emptyInputSchema },
  getMonthlyBudget: { name: "getMonthlyBudget", description: "Orçamento mensal ativo e aderência por envelopes.", version: COPILOT_TOOLS_VERSION, readOnly: true, inputSchema: emptyInputSchema },
  getExpenseBreakdown: { name: "getExpenseBreakdown", description: "Distribuição de despesas por categoria no mês atual.", version: COPILOT_TOOLS_VERSION, readOnly: true, inputSchema: emptyInputSchema },
  getRecurringExpenses: { name: "getRecurringExpenses", description: "Despesas recorrentes cadastradas e detectadas.", version: COPILOT_TOOLS_VERSION, readOnly: true, inputSchema: emptyInputSchema },
  getCashFlowForecast: { name: "getCashFlowForecast", description: "Projeção diária de fluxo de caixa (7 a 365 dias).", version: COPILOT_TOOLS_VERSION, readOnly: true, inputSchema: horizonInputSchema },
  getDebtAnalysis: { name: "getDebtAnalysis", description: "Diagnóstico de dívidas, amortização negativa, Avalanche e Bola de Neve.", version: COPILOT_TOOLS_VERSION, readOnly: true, inputSchema: emptyInputSchema },
  getSavingsOpportunities: { name: "getSavingsOpportunities", description: "Oportunidades consolidadas de economia sem dupla contagem.", version: COPILOT_TOOLS_VERSION, readOnly: true, inputSchema: emptyInputSchema },
  getFinancialHealth: { name: "getFinancialHealth", description: "Financial Health Score (FHS), cobertura, travas e estágio de estabilização.", version: COPILOT_TOOLS_VERSION, readOnly: true, inputSchema: emptyInputSchema },
  getFinancialGoals: { name: "getFinancialGoals", description: "Metas financeiras, reservas e viabilidade mensal.", version: COPILOT_TOOLS_VERSION, readOnly: true, inputSchema: emptyInputSchema },
  getCostOfLiving: { name: "getCostOfLiving", description: "Custo de vida mínimo, equilibrado e padrão atual.", version: COPILOT_TOOLS_VERSION, readOnly: true, inputSchema: emptyInputSchema },
  getWealthEvolution: { name: "getWealthEvolution", description: "Patrimônio líquido separando ativos líquidos e imobilizados.", version: COPILOT_TOOLS_VERSION, readOnly: true, inputSchema: emptyInputSchema },
  getFinancialPatterns: { name: "getFinancialPatterns", description: "Padrões comportamentais, cost creep e anomalias MAD.", version: COPILOT_TOOLS_VERSION, readOnly: true, inputSchema: emptyInputSchema },
  getFinancialMissions: { name: "getFinancialMissions", description: "Missões ativas do FAE (máx. 3) e verificação pendente.", version: COPILOT_TOOLS_VERSION, readOnly: true, inputSchema: emptyInputSchema },
  getMonthlyClosure: { name: "getMonthlyClosure", description: "Fechamentos mensais e status de conciliação.", version: COPILOT_TOOLS_VERSION, readOnly: true, inputSchema: emptyInputSchema },
  compareFinancialPeriods: { name: "compareFinancialPeriods", description: "Comparação objetiva entre dois períodos mensais completos.", version: COPILOT_TOOLS_VERSION, readOnly: true, inputSchema: periodCompareInputSchema },
  simulateFinancialDecision: { name: "simulateFinancialDecision", description: "Simulador E se isolado do ledger real.", version: COPILOT_TOOLS_VERSION, readOnly: true, inputSchema: simulateInputSchema },
  evaluatePurchase: { name: "evaluatePurchase", description: "Avaliação determinística Podemos Comprar.", version: COPILOT_TOOLS_VERSION, readOnly: true, inputSchema: purchaseEvalInputSchema },
  buildReverseFinancialPlan: { name: "buildReverseFinancialPlan", description: "Planejamento financeiro reverso para realização de objetivo.", version: COPILOT_TOOLS_VERSION, readOnly: true, inputSchema: reversePlanInputSchema },
};

function makeFact(params: CopilotFact): CopilotFact {
  return params;
}

function resolveBudgetAndSts(ds: ScopedToolDataset) {
  const [curYear, curMonth] = ds.today.split("-").map(Number);
  const approvedBudget =
    ds.budgets
      .filter((b) => b.status === "approved" && b.periodType === "monthly" && b.periodYear === curYear && b.periodMonth === curMonth)
      .sort((a, b) => b.version - a.version)[0] ?? null;

  const budgetReport = evaluateBudget({
    today: ds.today,
    periodStart: ds.monthStart,
    periodEnd: ds.monthEnd,
    budget: approvedBudget,
    categories: ds.categories,
    transactions: ds.transactions,
    installments: ds.installments,
    recurrences: ds.recurrences,
    seasonalEvents: ds.seasonalEvents,
  });

  const sts = computeSafeToSpend({
    today: ds.today,
    accounts: ds.accounts,
    reserves: ds.reserves,
    goals: ds.goals,
    statements: ds.statements,
    transactions: ds.transactions,
    incomeSources: ds.incomeSources,
    recurrences: ds.recurrences,
    debts: ds.debts,
    safetyMarginCents: approvedBudget?.safetyMarginCents ?? 0n,
    approvedBudgetSlackCents: budgetReport.data.approvedBudgetSlackCents,
  });

  return { approvedBudget, budgetReport, sts };
}

/**
 * Executa uma das 20 ferramentas financeiras somente-leitura estritamente no contexto autorizado (Seção 09 & D04/D17).
 */
export function executeCopilotTool(
  toolName: CopilotToolName,
  rawInput: unknown,
  ds: ScopedToolDataset,
): CopilotToolExecutionResult {
  const meta = COPILOT_TOOL_REGISTRY[toolName];
  if (!meta) {
    return {
      toolName,
      version: COPILOT_TOOLS_VERSION,
      scope: ds.scope,
      dataOrigin: "ledger",
      facts: [],
      limitations: [],
      error: `TOOL_NOT_ALLOWED: ferramenta "${String(toolName)}" não registrada ou proibida.`,
    };
  }

  // Rejeita campos extras maliciosos como sql, householdId, userId, role (D04, D17)
  const parsed = meta.inputSchema.safeParse(rawInput ?? {});
  if (!parsed.success) {
    return {
      toolName,
      version: meta.version,
      scope: ds.scope,
      dataOrigin: "ledger",
      facts: [],
      limitations: [],
      error: `TOOL_INPUT_REJECTED: parâmetros não autorizados ou inválidos (${parsed.error.issues[0]?.message ?? "schema"}).`,
    };
  }

  const period = ds.today.slice(0, 7);
  const { approvedBudget, budgetReport, sts } = resolveBudgetAndSts(ds);
  const ledgerCheck = computeLedgerBalances(ds.ledgerAccounts, ds.journalEntries);
  const threeViews = computeThreeFinancialViews({
    monthStart: ds.monthStart,
    monthEnd: ds.monthEnd,
    transactions: ds.transactions,
    installments: ds.installments,
    recurrences: ds.recurrences,
  });
  const debtEval = evaluateDebts({ debts: ds.debts });
  const totalReserves = sumCents(ds.reserves.map((r) => r.balanceCents));

  switch (toolName) {
    case "getFinancialOverview":
      return {
        toolName,
        version: meta.version,
        scope: ds.scope,
        dataOrigin: "ledger",
        facts: [
          makeFact({ factId: "consolidated-liquid-balance", label: "Saldo líquido consolidado das contas", valueCents: sts.data.consolidatedLiquidBalanceCents, valueText: formatBrl(sts.data.consolidatedLiquidBalanceCents), unit: "BRL", period, category: null, nature: "confirmed_fact", engineVersion: sts.meta.version, sourceModule: "FCE/SafeToSpend" }),
          makeFact({ factId: "safe-to-spend-month", label: "SafeToSpend até fim do mês", valueCents: sts.data.untilEndOfMonth.safeToSpendCents, valueText: formatBrl(sts.data.untilEndOfMonth.safeToSpendCents), unit: "BRL", period, category: null, nature: "estimate", engineVersion: sts.meta.version, sourceModule: "SafeToSpend" }),
          makeFact({ factId: "month-net-consumption", label: "Consumo líquido V1 do mês", valueCents: threeViews.data.v1Consumption.netConsumptionCents, valueText: formatBrl(threeViews.data.v1Consumption.netConsumptionCents), unit: "BRL", period, category: null, nature: "confirmed_fact", engineVersion: threeViews.meta.version, sourceModule: "FCE" }),
          makeFact({ factId: "ledger-integrity-check", label: "Verificação de integridade do ledger", valueCents: ledgerCheck.data.netLedgerCheckCents, valueText: formatBrl(ledgerCheck.data.netLedgerCheckCents), unit: "BRL", period, category: null, nature: "confirmed_fact", engineVersion: ledgerCheck.meta.version, sourceModule: "FCE" }),
        ],
        limitations: ds.dataQuality.limitations,
      };

    case "getAccountBalances":
      return {
        toolName,
        version: meta.version,
        scope: ds.scope,
        dataOrigin: "ledger",
        facts: ds.accounts.map((a) =>
          makeFact({
            factId: `account-balance-${a.id}`,
            label: `Saldo da conta ${a.name}`,
            valueCents: a.calculatedBalanceCents,
            valueText: formatBrl(a.calculatedBalanceCents),
            unit: "BRL",
            period: ds.today,
            category: a.accountKind,
            nature: "confirmed_fact",
            engineVersion: ledgerCheck.meta.version,
            sourceModule: "FCE",
          }),
        ),
        limitations: ds.accounts.length === 0 ? ["Nenhuma conta cadastrada no escopo autorizado."] : [],
      };

    case "getSafeToSpend":
      return {
        toolName,
        version: meta.version,
        scope: ds.scope,
        dataOrigin: "planning",
        facts: [
          makeFact({ factId: "safe-to-spend-next-income", label: "SafeToSpend até próxima renda", valueCents: sts.data.untilNextIncome.safeToSpendCents, valueText: formatBrl(sts.data.untilNextIncome.safeToSpendCents), unit: "BRL", period: sts.data.untilNextIncome.horizonEndDate, category: null, nature: "estimate", engineVersion: sts.meta.version, sourceModule: "SafeToSpend" }),
          makeFact({ factId: "safe-to-spend-month", label: "SafeToSpend até fim do mês", valueCents: sts.data.untilEndOfMonth.safeToSpendCents, valueText: formatBrl(sts.data.untilEndOfMonth.safeToSpendCents), unit: "BRL", period: sts.data.untilEndOfMonth.horizonEndDate, category: null, nature: "estimate", engineVersion: sts.meta.version, sourceModule: "SafeToSpend" }),
          makeFact({ factId: "cash-deficit-risk", label: "Risco de déficit de caixa no mês", valueCents: sts.data.untilEndOfMonth.cashDeficitRiskCents, valueText: formatBrl(sts.data.untilEndOfMonth.cashDeficitRiskCents), unit: "BRL", period, category: null, nature: "projection", engineVersion: sts.meta.version, sourceModule: "SafeToSpend" }),
          makeFact({ factId: "next-income-commitment-ratio", label: "Comprometimento da próxima renda (V2)", valueCents: null, valueText: threeViews.data.v2MonthlyCommitments.commitmentRatioPercent !== null ? `${threeViews.data.v2MonthlyCommitments.commitmentRatioPercent.toFixed(1)}%` : "Indisponível", unit: "percent", period, category: null, nature: "estimate", engineVersion: threeViews.meta.version, sourceModule: "FCE" }),
        ],
        limitations: sts.meta.limitations,
      };

    case "getMonthlyBudget":
      return {
        toolName,
        version: meta.version,
        scope: ds.scope,
        dataOrigin: "planning",
        facts: [
          makeFact({ factId: "budget-planned-total", label: "Despesa planejada no orçamento mensal", valueCents: budgetReport.data.totalPlannedExpensesCents, valueText: formatBrl(budgetReport.data.totalPlannedExpensesCents), unit: "BRL", period, category: null, nature: approvedBudget ? "confirmed_fact" : "estimate", engineVersion: budgetReport.meta.version, sourceModule: "BIE" }),
          makeFact({ factId: "budget-realized-total", label: "Despesa realizada no orçamento mensal", valueCents: budgetReport.data.totalRealizedExpensesCents, valueText: formatBrl(budgetReport.data.totalRealizedExpensesCents), unit: "BRL", period, category: null, nature: "confirmed_fact", engineVersion: budgetReport.meta.version, sourceModule: "BIE" }),
          makeFact({ factId: "budget-slack", label: "Folga orçamentária aprovada", valueCents: budgetReport.data.approvedBudgetSlackCents, valueText: budgetReport.data.approvedBudgetSlackCents !== null ? formatBrl(budgetReport.data.approvedBudgetSlackCents) : "Sem orçamento aprovado", unit: "BRL", period, category: null, nature: "estimate", engineVersion: budgetReport.meta.version, sourceModule: "BIE" }),
        ],
        limitations: approvedBudget ? [] : ["Nenhum orçamento mensal aprovado para o período atual."],
      };

    case "getExpenseBreakdown": {
      const catNames = new Map(ds.categories.map((c) => [c.id, c.name]));
      const byCat = new Map<string, bigint>();
      for (const tx of ds.transactions) {
        if (
          tx.status === "posted" &&
          tx.purchaseDate.slice(0, 7) === period &&
          (tx.kind === "expense" || tx.kind === "card_purchase" || tx.kind === "fee_or_interest")
        ) {
          const cid = tx.categoryId ?? "sem-categoria";
          byCat.set(cid, (byCat.get(cid) ?? 0n) + tx.amountCents);
        }
      }
      const facts = Array.from(byCat.entries()).map(([cid, cents]) =>
        makeFact({
          factId: `expense-cat-${cid}`,
          label: `Gasto na categoria ${catNames.get(cid) ?? "Sem categoria"}`,
          valueCents: cents,
          valueText: formatBrl(cents),
          unit: "BRL",
          period,
          category: catNames.get(cid) ?? "Sem categoria",
          nature: "confirmed_fact",
          engineVersion: threeViews.meta.version,
          sourceModule: "FCE",
        }),
      );
      return {
        toolName,
        version: meta.version,
        scope: ds.scope,
        dataOrigin: "ledger",
        facts,
        limitations: facts.length === 0 ? ["Sem despesas efetivadas no mês atual."] : [],
      };
    }

    case "getRecurringExpenses": {
      const vis: Visibility = ds.scope === "shared" ? "shared" : "private";
      const fie = runFinancialIntelligenceEngine({
        today: ds.today,
        householdId: ds.ctx.householdId,
        ownerUserId: ds.ctx.userId,
        visibility: vis,
        transactions: ds.transactions,
        categories: ds.categories,
        incomeSources: ds.incomeSources,
        creditCards: ds.creditCards,
        dataQuality: ds.dataQuality,
      });
      return {
        toolName,
        version: meta.version,
        scope: ds.scope,
        dataOrigin: "intelligence",
        facts: fie.data.detectedRecurrences.map((r) =>
          makeFact({
            factId: `rec-${r.normalizedMerchant.toLowerCase().replace(/\s+/g, "-")}`,
            label: `Recorrência ${r.normalizedMerchant} (${r.frequency})`,
            valueCents: r.averageCents,
            valueText: formatBrl(r.averageCents),
            unit: "BRL",
            period: r.lastDate,
            category: r.categoryId,
            nature: r.confirmationStatus === "confirmed" ? "confirmed_fact" : "hypothesis",
            engineVersion: fie.meta.version,
            sourceModule: "FIE",
          }),
        ),
        limitations: fie.data.detectedRecurrences.length === 0 ? ["Nenhuma recorrência detectada no escopo."] : [],
      };
    }

    case "getCashFlowForecast": {
      const { horizonDays = 30 } = parsed.data as { horizonDays?: ForecastHorizonDays };
      const cffe = computeCashFlowForecast({
        today: ds.today,
        horizonDays,
        scenario: "realistic",
        accounts: ds.accounts,
        statements: ds.statements,
        installments: ds.installments,
        transactions: ds.transactions,
        incomeSources: ds.incomeSources,
        recurrences: ds.recurrences,
        debts: ds.debts,
      });
      return {
        toolName,
        version: meta.version,
        scope: ds.scope,
        dataOrigin: "planning",
        facts: [
          makeFact({ factId: `forecast-min-balance-${horizonDays}d`, label: `Menor saldo projetado em ${horizonDays} dias`, valueCents: cffe.data.minProjectedBalanceCents, valueText: formatBrl(cffe.data.minProjectedBalanceCents), unit: "BRL", period: `${horizonDays}d`, category: null, nature: "projection", engineVersion: cffe.meta.version, sourceModule: "CFFE" }),
          makeFact({ factId: `forecast-end-balance-${horizonDays}d`, label: `Saldo projetado ao final de ${horizonDays} dias`, valueCents: cffe.data.projectedEndBalanceCents, valueText: formatBrl(cffe.data.projectedEndBalanceCents), unit: "BRL", period: `${horizonDays}d`, category: null, nature: "projection", engineVersion: cffe.meta.version, sourceModule: "CFFE" }),
        ],
        limitations: cffe.meta.limitations,
      };
    }

    case "getDebtAnalysis":
      return {
        toolName,
        version: meta.version,
        scope: ds.scope,
        dataOrigin: "planning",
        facts: [
          makeFact({ factId: "debt-total-balance", label: "Saldo devedor total das dívidas", valueCents: debtEval.data.totalDebtBalanceCents, valueText: formatBrl(debtEval.data.totalDebtBalanceCents), unit: "BRL", period: ds.today, category: null, nature: "confirmed_fact", engineVersion: debtEval.meta.version, sourceModule: "DME" }),
          makeFact({ factId: "debt-monthly-installments", label: "Parcela mensal de dívidas", valueCents: debtEval.data.totalMonthlyInstallmentsCents, valueText: formatBrl(debtEval.data.totalMonthlyInstallmentsCents), unit: "BRL", period, category: null, nature: "confirmed_fact", engineVersion: debtEval.meta.version, sourceModule: "DME" }),
          makeFact({ factId: "debt-avalanche-interest-saved", label: "Juros economizáveis (Avalanche)", valueCents: debtEval.data.avalanche.interestSavedVsBaselineCents, valueText: formatBrl(debtEval.data.avalanche.interestSavedVsBaselineCents), unit: "BRL", period: "total", category: null, nature: "projection", engineVersion: debtEval.meta.version, sourceModule: "DME" }),
        ],
        limitations: debtEval.meta.limitations,
      };

    case "getSavingsOpportunities":
      return {
        toolName,
        version: meta.version,
        scope: ds.scope,
        dataOrigin: "intelligence",
        facts: [
          makeFact({ factId: "savings-consolidated-monthly", label: "Economia potencial mensal consolidada (sem sobreposição)", valueCents: ds.consolidatedMonthlyPotentialCents, valueText: formatBrl(ds.consolidatedMonthlyPotentialCents), unit: "BRL", period, category: null, nature: "recommendation", engineVersion: "sie-v1.0.0", sourceModule: "SIE" }),
          ...ds.opportunities.slice(0, 4).map((o) =>
            makeFact({
              factId: `opp-${o.id}`,
              label: o.title,
              valueCents: o.monthlyPotentialCents,
              valueText: formatBrl(o.monthlyPotentialCents),
              unit: "BRL",
              period: `${o.periodStart}..${o.periodEnd}`,
              category: o.categoryId,
              nature: "recommendation",
              engineVersion: o.engineVersion,
              sourceModule: "SIE",
            }),
          ),
        ],
        limitations: ds.opportunities.length === 0 ? ["Nenhuma oportunidade identificada com evidência atual."] : [],
      };

    case "getFinancialHealth":
      return {
        toolName,
        version: meta.version,
        scope: ds.scope,
        dataOrigin: "intelligence",
        facts: [
          makeFact({ factId: "fhs-score", label: "Financial Health Score (FHS)", valueCents: null, valueText: ds.fhs.score !== null ? `${ds.fhs.score}/100` : "Indisponível", unit: "score", period, category: null, nature: ds.fhs.status === "regular" ? "estimate" : "hypothesis", engineVersion: ds.fhs.engineVersion, sourceModule: "FHE" }),
          makeFact({ factId: "fhs-stage", label: "Estágio na Jornada de Estabilização", valueCents: null, valueText: ds.stage.title, unit: "text", period, category: null, nature: "estimate", engineVersion: ds.fhs.engineVersion, sourceModule: "FHE" }),
          makeFact({ factId: "reserve-total-balance", label: "Saldo total em reservas financeiras", valueCents: totalReserves, valueText: formatBrl(totalReserves), unit: "BRL", period: ds.today, category: "reserve", nature: "confirmed_fact", engineVersion: "gpe-v1.0.0", sourceModule: "GPE" }),
        ],
        limitations: [ds.fhs.educationalDisclaimer, ...ds.dataQuality.limitations],
      };

    case "getFinancialGoals": {
      const gpe = evaluateGoals({
        today: ds.today,
        goals: ds.goals,
        reserves: ds.reserves,
        availableMonthlySavingsCapacityCents: sts.data.untilEndOfMonth.safeToSpendCents,
      });
      return {
        toolName,
        version: meta.version,
        scope: ds.scope,
        dataOrigin: "planning",
        facts: [
          makeFact({ factId: "reserve-total-balance", label: "Saldo total em reservas financeiras", valueCents: gpe.data.totalReservesCents, valueText: formatBrl(gpe.data.totalReservesCents), unit: "BRL", period: ds.today, category: "reserve", nature: "confirmed_fact", engineVersion: gpe.meta.version, sourceModule: "GPE" }),
          ...gpe.data.goals.map((g) =>
            makeFact({
              factId: `goal-remaining-${g.goalId}`,
              label: `Valor restante da meta ${g.name} (${g.viability})`,
              valueCents: g.remainingCents,
              valueText: formatBrl(g.remainingCents),
              unit: "BRL",
              period: ds.today,
              category: "goal",
              nature: "estimate",
              engineVersion: gpe.meta.version,
              sourceModule: "GPE",
            }),
          ),
        ],
        limitations: gpe.meta.limitations,
      };
    }

    case "getCostOfLiving": {
      const monthlyIncomeCents = sumCents(
        ds.incomeSources.filter((i) => i.isActive).map((i) => i.defaultAmountCents ?? 0n),
      );
      const cle = computeCostOfLiving({
        transactions: ds.transactions,
        categories: ds.categories,
        assets: ds.assets,
        monthlyIncomeCents,
        desiredStandardMonthlyCents: ds.desiredStandardMonthlyCents,
        onboardingEssentialEstimateCents: ds.essentialMonthlyEstimateCents,
      });
      return {
        toolName,
        version: meta.version,
        scope: ds.scope,
        dataOrigin: "planning",
        facts: [
          makeFact({ factId: "cle-minimum-essential", label: "Custo de vida mínimo essencial mensal", valueCents: cle.data.minimumMonthlyCostCents, valueText: formatBrl(cle.data.minimumMonthlyCostCents), unit: "BRL", period, category: null, nature: "estimate", engineVersion: cle.meta.version, sourceModule: "CLE" }),
          makeFact({ factId: "cle-current-standard", label: "Padrão de vida atual mensal", valueCents: cle.data.currentStandardMonthlyCostCents, valueText: formatBrl(cle.data.currentStandardMonthlyCostCents), unit: "BRL", period, category: null, nature: "confirmed_fact", engineVersion: cle.meta.version, sourceModule: "CLE" }),
        ],
        limitations: cle.meta.limitations,
      };
    }

    case "getWealthEvolution": {
      const wee = computeWealthEvolution({
        accounts: ds.accounts,
        reserves: ds.reserves,
        assets: ds.assets,
        debts: ds.debts,
        statements: ds.statements,
        periodTransactions: ds.transactions,
      });
      return {
        toolName,
        version: meta.version,
        scope: ds.scope,
        dataOrigin: "planning",
        facts: [
          makeFact({ factId: "wee-net-worth", label: "Patrimônio líquido consolidado", valueCents: wee.data.netWorthCents, valueText: formatBrl(wee.data.netWorthCents), unit: "BRL", period: ds.today, category: null, nature: "estimate", engineVersion: wee.meta.version, sourceModule: "WEE" }),
          makeFact({ factId: "wee-total-assets", label: "Total de ativos (líquidos + imobilizados)", valueCents: wee.data.totalAssetsCents, valueText: formatBrl(wee.data.totalAssetsCents), unit: "BRL", period: ds.today, category: null, nature: "estimate", engineVersion: wee.meta.version, sourceModule: "WEE" }),
        ],
        limitations: wee.meta.limitations,
      };
    }

    case "getFinancialPatterns": {
      const vis: Visibility = ds.scope === "shared" ? "shared" : "private";
      const fie = runFinancialIntelligenceEngine({
        today: ds.today,
        householdId: ds.ctx.householdId,
        ownerUserId: ds.ctx.userId,
        visibility: vis,
        transactions: ds.transactions,
        categories: ds.categories,
        incomeSources: ds.incomeSources,
        creditCards: ds.creditCards,
        dataQuality: ds.dataQuality,
      });
      return {
        toolName,
        version: meta.version,
        scope: ds.scope,
        dataOrigin: "intelligence",
        facts: [
          ...fie.data.costCreepFindings.map((c) =>
            makeFact({
              factId: `cost-creep-${c.normalizedMerchant.toLowerCase().replace(/\s+/g, "-")}`,
              label: `Aumento observado (cost creep) em ${c.normalizedMerchant}`,
              valueCents: c.deltaCents,
              valueText: formatBrl(c.deltaCents),
              unit: "BRL",
              period: c.periodLabel,
              category: c.categoryId,
              nature: "confirmed_fact",
              engineVersion: fie.meta.version,
              sourceModule: "FIE",
            }),
          ),
          ...fie.data.anomalies.slice(0, 3).map((a) =>
            makeFact({
              factId: `anomaly-${a.id}`,
              label: `Anomalia estatística em ${a.normalizedMerchant}`,
              valueCents: a.amountCents,
              valueText: formatBrl(a.amountCents),
              unit: "BRL",
              period: a.date,
              category: a.categoryId,
              nature: "confirmed_fact",
              engineVersion: fie.meta.version,
              sourceModule: "FIE",
            }),
          ),
        ],
        limitations: fie.meta.limitations,
      };
    }

    case "getFinancialMissions": {
      const active = ds.missions.filter((m) => m.status === "active");
      return {
        toolName,
        version: meta.version,
        scope: ds.scope,
        dataOrigin: "intelligence",
        facts: active.map((m) =>
          makeFact({
            factId: `mission-${m.id}`,
            label: `Missão ativa: ${m.title}`,
            valueCents: m.potentialImpactCents,
            valueText: formatBrl(m.potentialImpactCents),
            unit: "BRL",
            period: m.dueDate,
            category: null,
            nature: "recommendation",
            engineVersion: "fae-v1.0.0",
            sourceModule: "FAE",
          }),
        ),
        limitations: active.length === 0 ? ["Nenhuma missão ativa no momento."] : [],
      };
    }

    case "getMonthlyClosure":
      return {
        toolName,
        version: meta.version,
        scope: ds.scope,
        dataOrigin: "ledger",
        facts: ds.monthlyClosures.slice(0, 3).map((c) =>
          makeFact({
            factId: `closure-${c.cycleYear}-${c.cycleMonth}-v${c.version}`,
            label: `Fechamento ${String(c.cycleMonth).padStart(2, "0")}/${c.cycleYear} v${c.version}`,
            valueCents: c.reconciliationDiffCents,
            valueText: c.isReconciled ? "Conciliado (R$ 0,00)" : `Diferença ${formatBrl(c.reconciliationDiffCents)}`,
            unit: "BRL",
            period: `${c.cycleYear}-${String(c.cycleMonth).padStart(2, "0")}`,
            category: null,
            nature: "confirmed_fact",
            engineVersion: "closure-v1.0.0",
            sourceModule: "Closure",
          }),
        ),
        limitations: ds.monthlyClosures.length === 0 ? ["Nenhum fechamento mensal registrado."] : [],
      };

    case "compareFinancialPeriods": {
      const months = ds.dataQuality.validFullMonths;
      const {
        previousYearMonth = months[months.length - 2] ?? period,
        currentYearMonth = months[months.length - 1] ?? period,
      } = parsed.data as { previousYearMonth?: string; currentYearMonth?: string };

      const sumMonthExpenses = (ym: string) =>
        sumCents(
          ds.transactions
            .filter(
              (t) =>
                t.status === "posted" &&
                t.purchaseDate.slice(0, 7) === ym &&
                (t.kind === "expense" || t.kind === "card_purchase" || t.kind === "fee_or_interest"),
            )
            .map((t) => t.amountCents),
        );
      const prevExp = sumMonthExpenses(previousYearMonth);
      const currExp = sumMonthExpenses(currentYearMonth);
      const diff = currExp - prevExp;
      return {
        toolName,
        version: meta.version,
        scope: ds.scope,
        dataOrigin: "ledger",
        facts: [
          makeFact({ factId: "compare-prev-expense", label: `Despesas em ${previousYearMonth}`, valueCents: prevExp, valueText: formatBrl(prevExp), unit: "BRL", period: previousYearMonth, category: null, nature: "confirmed_fact", engineVersion: COPILOT_TOOLS_VERSION, sourceModule: "FCE" }),
          makeFact({ factId: "compare-curr-expense", label: `Despesas em ${currentYearMonth}`, valueCents: currExp, valueText: formatBrl(currExp), unit: "BRL", period: currentYearMonth, category: null, nature: "confirmed_fact", engineVersion: COPILOT_TOOLS_VERSION, sourceModule: "FCE" }),
          makeFact({ factId: "compare-expense-delta", label: `Variação de despesas (${previousYearMonth} -> ${currentYearMonth})`, valueCents: diff, valueText: formatBrl(diff), unit: "BRL", period: `${previousYearMonth}..${currentYearMonth}`, category: null, nature: "confirmed_fact", engineVersion: COPILOT_TOOLS_VERSION, sourceModule: "FCE" }),
        ],
        limitations: months.length < 2 ? ["Menos de 2 meses completos disponíveis; comparação pode envolver período parcial."] : [],
      };
    }

    case "simulateFinancialDecision": {
      const inp = parsed.data as z.infer<typeof simulateInputSchema>;
      const sim = runWhatIfSimulation({
        name: `Simulação Copiloto (${inp.scenarioType})`,
        scenarioType: inp.scenarioType,
        amountCents: BigInt(inp.amountCents),
        installmentCount: inp.installmentCount ?? 1,
        baselineSts: {
          today: ds.today,
          accounts: ds.accounts,
          reserves: ds.reserves,
          goals: ds.goals,
          statements: ds.statements,
          transactions: ds.transactions,
          incomeSources: ds.incomeSources,
          recurrences: ds.recurrences,
          debts: ds.debts,
          safetyMarginCents: approvedBudget?.safetyMarginCents ?? 0n,
          approvedBudgetSlackCents: budgetReport.data.approvedBudgetSlackCents,
        },
        baselineCffe: {
          today: ds.today,
          accounts: ds.accounts,
          statements: ds.statements,
          installments: ds.installments,
          transactions: ds.transactions,
          incomeSources: ds.incomeSources,
          recurrences: ds.recurrences,
          debts: ds.debts,
        },
      });
      return {
        toolName,
        version: meta.version,
        scope: ds.scope,
        dataOrigin: "simulation",
        facts: [
          makeFact({ factId: "sim-projected-sts", label: "SafeToSpend simulado após cenário", valueCents: sim.data.simulated.safeToSpendEndOfMonthCents, valueText: formatBrl(sim.data.simulated.safeToSpendEndOfMonthCents), unit: "BRL", period, category: null, nature: "projection", engineVersion: sim.meta.version, sourceModule: "Simulator" }),
        ],
        limitations: ["Simulação isolada; não altera lançamentos ou saldos do ledger."],
      };
    }

    case "evaluatePurchase": {
      const inp = parsed.data as z.infer<typeof purchaseEvalInputSchema>;
      const pe = evaluatePurchaseDecision({
        itemName: inp.itemName,
        amountCents: BigInt(inp.amountCents),
        paymentMethod: inp.installmentCount > 1 ? "credit_card" : "pix",
        installmentCount: inp.installmentCount,
        urgency: inp.urgency,
        necessity: inp.necessity,
        safeToSpend: sts.data,
      });
      return {
        toolName,
        version: meta.version,
        scope: ds.scope,
        dataOrigin: "simulation",
        facts: [
          makeFact({ factId: "purchase-classification", label: `Classificação da compra "${inp.itemName}"`, valueCents: null, valueText: pe.data.classification, unit: "text", period: ds.today, category: null, nature: "recommendation", engineVersion: pe.meta.version, sourceModule: "PurchaseEval" }),
          makeFact({ factId: "purchase-first-month-impact", label: `Impacto no 1º mês para "${inp.itemName}"`, valueCents: pe.data.firstMonthImpactCents, valueText: formatBrl(pe.data.firstMonthImpactCents), unit: "BRL", period, category: null, nature: "estimate", engineVersion: pe.meta.version, sourceModule: "PurchaseEval" }),
        ],
        limitations: pe.data.reasons,
      };
    }

    case "buildReverseFinancialPlan": {
      const inp = parsed.data as z.infer<typeof reversePlanInputSchema>;
      const rfpe = computeReverseFinancialPlan({
        goalName: inp.goalName,
        targetCents: BigInt(inp.targetCents),
        alreadyAccumulatedCents: totalReserves,
        desiredMonths: inp.desiredMonths,
        currentMonthlySavingCapacityCents: maxCents(0n, sts.data.untilEndOfMonth.safeToSpendCents),
        flexibleExpensesMonthlyCents: 0n,
      });
      return {
        toolName,
        version: meta.version,
        scope: ds.scope,
        dataOrigin: "planning",
        facts: [
          makeFact({ factId: "rfpe-required-monthly", label: `Aporte mensal necessário para ${inp.goalName}`, valueCents: rfpe.data.requiredMonthlySavingCents, valueText: formatBrl(rfpe.data.requiredMonthlySavingCents), unit: "BRL", period: `${inp.desiredMonths} meses`, category: "goal", nature: "projection", engineVersion: rfpe.meta.version, sourceModule: "RFPE" }),
        ],
        limitations: [rfpe.data.impactsOtherGoalsNote],
      };
    }
  }
}

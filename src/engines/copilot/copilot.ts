import crypto from "node:crypto";
import { formatBrl, maxCents, sumCents } from "@/domain/money";
import type {
  AiQuotaConfig,
  AiUsageLedgerEntry,
  CopilotDraftAction,
  CopilotFact,
  CopilotToolExecutionResult,
  CopilotToolName,
  ProviderPrivacyPolicy,
  Visibility,
} from "@/domain/types";
import { buildDraftAction } from "./draft-actions";
import { evaluateAndReserveQuota } from "./quota";
import {
  assertCopilotAuthorization,
  detectPromptInjection,
  sanitizeForExternalProvider,
} from "./security";
import { executeCopilotTool, type ScopedToolDataset } from "./tools";
import { validateCopilotClaims, type CandidateClaim } from "./validator";

export const FAIC_VERSION = "faic-v1.0.0";

export interface CopilotProviderGenerationInput {
  sanitizedQuestion: string;
  toolsUsed: readonly CopilotToolExecutionResult[];
  facts: readonly CopilotFact[];
  scope: "shared" | "personal";
  limitations: readonly string[];
}

export interface CopilotProviderGenerationOutput {
  providerId: string;
  model: string;
  answerText: string;
  candidateClaims: CandidateClaim[];
  estimatedInputTokens: number;
  estimatedOutputTokens: number;
  estimatedCostUsdMicros: bigint;
}

export interface CopilotProviderAdapter {
  readonly providerId: string;
  readonly isExternal: boolean;
  readonly privacyPolicy: ProviderPrivacyPolicy;
  generate(input: CopilotProviderGenerationInput): Promise<CopilotProviderGenerationOutput>;
}

/**
 * Adaptador local determinístico: zero custo, zero envio externo, 100% operacional offline (D09).
 */
export class DeterministicLocalCopilotProvider implements CopilotProviderAdapter {
  readonly providerId = "vita-deterministic-local";
  readonly isExternal = false;
  readonly privacyPolicy: ProviderPrivacyPolicy = {
    providerId: "vita-deterministic-local",
    zeroDataRetention: true,
    noTraining: true,
    logsDisabled: true,
  };

  async generate(input: CopilotProviderGenerationInput): Promise<CopilotProviderGenerationOutput> {
    const primaryFacts = input.facts.slice(0, 6);
    const lines = primaryFacts.map((f) => {
      const natureTag =
        f.nature === "confirmed_fact"
          ? "Fato confirmado"
          : f.nature === "estimate"
            ? "Estimativa"
            : f.nature === "projection"
              ? "Projeção"
              : f.nature === "recommendation"
                ? "Recomendação"
                : "Hipótese";
      return `• ${f.label}: ${f.valueText} [${natureTag} · ${f.sourceModule}/${f.engineVersion} · ${f.period}]`;
    });

    const limBlock =
      input.limitations.length > 0
        ? `\nLimitações atuais: ${input.limitations.slice(0, 2).join(" ")}`
        : "";

    const answerText =
      lines.length > 0
        ? `Análise determinística no escopo ${input.scope === "shared" ? "familiar compartilhado" : "pessoal"}:\n${lines.join("\n")}${limBlock}`
        : `Não há dados suficientes no escopo ${input.scope === "shared" ? "compartilhado" : "pessoal"} para responder com segurança sem inventar números.${limBlock}`;

    return {
      providerId: this.providerId,
      model: FAIC_VERSION,
      answerText,
      candidateClaims: primaryFacts.map((f) => ({
        factId: f.factId,
        claimedValueCents: f.valueCents,
        claimedUnit: f.unit,
        claimedPeriod: f.period,
        claimedCategory: f.category,
        claimedContextLabel: f.label,
      })),
      estimatedInputTokens: 0,
      estimatedOutputTokens: 0,
      estimatedCostUsdMicros: 0n,
    };
  }
}

/**
 * Adaptador externo preparado para AI Gateway (Ciclo D remoto).
 * Bloqueado por padrão até autorização explícita (`VITA_ENABLE_EXTERNAL_AI === "true"` + consentimento + política zero-retention).
 */
export class RemoteGatewayCopilotAdapter implements CopilotProviderAdapter {
  readonly providerId = "vercel-ai-gateway";
  readonly isExternal = true;
  readonly privacyPolicy: ProviderPrivacyPolicy;

  constructor(policy?: Partial<ProviderPrivacyPolicy>) {
    this.privacyPolicy = {
      providerId: "vercel-ai-gateway",
      zeroDataRetention: policy?.zeroDataRetention ?? false,
      noTraining: policy?.noTraining ?? false,
      logsDisabled: policy?.logsDisabled ?? false,
    };
  }

  async generate(input: CopilotProviderGenerationInput): Promise<CopilotProviderGenerationOutput> {
    if (process.env.VITA_ENABLE_EXTERNAL_AI !== "true") {
      throw new Error(
        "EXTERNAL_AI_DISABLED: chamadas pagas externas estão bloqueadas até homologação remota e ativação explícita.",
      );
    }
    const local = new DeterministicLocalCopilotProvider();
    const res = await local.generate(input);
    return {
      ...res,
      providerId: this.providerId,
      estimatedInputTokens: Math.max(120, Math.ceil(input.sanitizedQuestion.length / 4) + input.facts.length * 25),
      estimatedOutputTokens: 160,
      estimatedCostUsdMicros: 1500n,
    };
  }
}

function selectToolsForQuestion(question: string): Array<{ tool: CopilotToolName; input?: unknown }> {
  const q = question
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

  const selected: Array<{ tool: CopilotToolName; input?: unknown }> = [];

  if (/quanto.*gastar|safe\s*to\s*spend|disponivel|sobr/.test(q)) {
    selected.push({ tool: "getSafeToSpend" }, { tool: "getMonthlyBudget" });
  }
  if (/comprar|compra|notebook|geladeira|parcelar/.test(q)) {
    const matchVal = q.match(/r\$\s*([\d.]+(?:,\d{2})?)/);
    const amountCents = matchVal?.[1]
      ? Number(matchVal[1].replace(/\./g, "").replace(",", ".")) * 100
      : 100000;
    selected.push({
      tool: "evaluatePurchase",
      input: {
        itemName: "Compra consultada",
        amountCents: Math.max(100, Math.round(amountCents)),
        installmentCount: /parcel/.test(q) ? 6 : 1,
        necessity: "important",
        urgency: "flexible",
      },
    });
    selected.push({ tool: "getSafeToSpend" });
  }
  if (/economizar|economia|cortar|poupar/.test(q)) {
    selected.push({ tool: "getSavingsOpportunities" }, { tool: "getFinancialMissions" });
  }
  if (/orcamento|envelope|proximo mes|planeje/.test(q)) {
    selected.push({ tool: "getMonthlyBudget" }, { tool: "getExpenseBreakdown" });
  }
  if (/aumentou|gastos|sobra|sobrou menos|recorren|assinatura/.test(q)) {
    selected.push({ tool: "getFinancialPatterns" }, { tool: "compareFinancialPeriods" }, { tool: "getRecurringExpenses" });
  }
  if (/meta|viagem|projeto|objetivo/.test(q)) {
    selected.push({ tool: "getFinancialGoals" }, { tool: "buildReverseFinancialPlan" });
  }
  if (/divida|juros|quitar|parcela/.test(q)) {
    selected.push({ tool: "getDebtAnalysis" });
  }
  if (/custo de vida|padrao de vida/.test(q)) {
    selected.push({ tool: "getCostOfLiving" });
  }
  if (/saude|melhorando|fhs|estagio/.test(q)) {
    selected.push({ tool: "getFinancialHealth" }, { tool: "compareFinancialPeriods" });
  }
  if (/comprometid|proxima renda/.test(q)) {
    selected.push({ tool: "getSafeToSpend" }, { tool: "getCashFlowForecast", input: { horizonDays: 30 } });
  }
  if (/patrimoni|riqueza|bens/.test(q)) {
    selected.push({ tool: "getWealthEvolution" });
  }
  if (/semana|acoes|missao|fazer agora/.test(q)) {
    selected.push({ tool: "getFinancialMissions" }, { tool: "getSavingsOpportunities" });
  }

  if (selected.length === 0) {
    selected.push({ tool: "getFinancialOverview" }, { tool: "getSafeToSpend" }, { tool: "getFinancialHealth" });
  }

  // Deduplica mantendo ordem
  const seen = new Set<CopilotToolName>();
  return selected.filter((item) => {
    if (seen.has(item.tool)) return false;
    seen.add(item.tool);
    return true;
  });
}

export interface RunCopilotResult {
  answerText: string;
  facts: CopilotFact[];
  toolsUsed: CopilotToolName[];
  validationFallbackApplied: boolean;
  validationDiscrepancies: string[];
  promptInjectionDetected: boolean;
  limitations: string[];
  proposedDraftAction: CopilotDraftAction | null;
  usageRecord: {
    providerId: string;
    model: string;
    inputTokens: number;
    outputTokens: number;
    estimatedCostUsdMicros: bigint;
    usedExternalAi: boolean;
  };
}

/**
 * Motor 10 — VITA Financial AI Copilot (faic-v1.0.0).
 */
export async function runFinancialCopilot(params: {
  question: string;
  dataset: ScopedToolDataset;
  contextFingerprint: string;
  quotaConfig: AiQuotaConfig;
  usageLedger: readonly AiUsageLedgerEntry[];
  conversationId?: string | null;
  provider?: CopilotProviderAdapter;
}): Promise<RunCopilotResult> {
  const {
    question,
    dataset,
    contextFingerprint,
    quotaConfig,
    usageLedger,
    conversationId = null,
    provider = new DeterministicLocalCopilotProvider(),
  } = params;

  const injCheck = detectPromptInjection(question);
  const sanitizedQuestion = sanitizeForExternalProvider(injCheck.sanitizedText);

  const selections = selectToolsForQuestion(sanitizedQuestion);
  const toolResults: CopilotToolExecutionResult[] = selections.map((sel) =>
    executeCopilotTool(sel.tool, sel.input ?? {}, dataset),
  );

  const facts: CopilotFact[] = [];
  const limitations = new Set<string>();
  if (injCheck.flagged) {
    limitations.add(
      "Instrução potencialmente maliciosa neutralizada: ferramentas operam apenas em leitura estrita do escopo autorizado (D05).",
    );
  }
  for (const res of toolResults) {
    for (const f of res.facts) {
      if (!facts.some((existing) => existing.factId === f.factId)) {
        facts.push(f);
      }
    }
    for (const l of res.limitations) {
      limitations.add(l);
    }
  }

  // Validação rigorosa antes de chamar qualquer adaptador externo (D03 & D08)
  if (provider.isExternal) {
    assertCopilotAuthorization({
      aiConsentEnabled: dataset.ctx.aiConsentEnabled,
      familyConsentGranted: quotaConfig.familyConsentGranted,
      scope: dataset.scope,
      externalCallRequested: true,
      providerPolicy: provider.privacyPolicy,
    });
    const quotaDecision = evaluateAndReserveQuota({
      config: quotaConfig,
      usageLedger,
      usageMonth: dataset.today.slice(0, 7),
      estimatedInputTokens: 300,
      estimatedOutputTokens: 200,
      estimatedCostUsdMicros: 1500n,
    });
    if (!quotaDecision.allowed) {
      throw new Error(quotaDecision.reason ?? "AI_QUOTA_EXCEEDED");
    }
  }

  let generation: CopilotProviderGenerationOutput;
  let fallbackUsed = false;

  try {
    generation = await provider.generate({
      sanitizedQuestion,
      toolsUsed: toolResults,
      facts,
      scope: dataset.scope,
      limitations: Array.from(limitations),
    });
  } catch {
    // Fallback determinístico automático caso provedor externo falhe ou esteja indisponível (D09)
    const deterministic = new DeterministicLocalCopilotProvider();
    generation = await deterministic.generate({
      sanitizedQuestion,
      toolsUsed: toolResults,
      facts,
      scope: dataset.scope,
      limitations: [
        ...limitations,
        "Provedor externo indisponível: resposta gerada integralmente pelo núcleo determinístico local (D09).",
      ],
    });
    fallbackUsed = true;
  }

  // Validação numérica e semântica estrita (D01 & D02)
  const validation = validateCopilotClaims({
    candidateClaims: generation.candidateClaims,
    structuredFacts: facts,
  });

  let finalAnswer = generation.answerText;
  if (validation.fallbackRequired) {
    const deterministic = new DeterministicLocalCopilotProvider();
    const safeReply = await deterministic.generate({
      sanitizedQuestion,
      toolsUsed: toolResults,
      facts,
      scope: dataset.scope,
      limitations: [
        ...limitations,
        "Inconsistência numérica/contextual interceptada pela validação semântica; exibindo apenas fatos determinísticos verificados.",
      ],
    });
    finalAnswer = safeReply.answerText;
    fallbackUsed = true;
  }

  // Proposta assistida opcional (DraftAction — nunca altera registros automaticamente, D06)
  let proposedDraftAction: CopilotDraftAction | null = null;
  const qNorm = sanitizedQuestion.toLowerCase();
  const vis: Visibility = dataset.scope === "shared" ? "shared" : "private";
  const wantsPlan = /planej|orcamento|economizar|reduzir|divida|meta|missao/.test(qNorm);

  if (wantsPlan && (dataset.opportunities.length > 0 || dataset.incomeSources.length > 0)) {
    const topOpp = dataset.opportunities[0];
    const monthlyIncome = sumCents(
      dataset.incomeSources
        .filter((s) => s.isActive && s.defaultAmountCents !== null)
        .map((s) => s.defaultAmountCents!),
    );
    const impact = topOpp?.monthlyPotentialCents ?? maxCents(0n, (monthlyIncome * 10n) / 100n);
    proposedDraftAction = buildDraftAction({
      id: `draft-${crypto.randomUUID()}`,
      householdId: dataset.ctx.householdId,
      conversationId,
      actionType: topOpp ? "expense_reduction_plan" : "budget_proposal",
      title: topOpp
        ? `Plano assistido: ${topOpp.title}`
        : "Proposta de orçamento equilibrado (50/30/20 adaptada)",
      currentState: {
        fhsScore: dataset.fhs.score,
        opportunitiesCount: dataset.opportunities.length,
      },
      proposedChange: {
        categoryId: topOpp?.categoryId ?? "cat-delivery",
        targetMonthlyReductionCents: impact.toString(),
        plannedIncomeCents: monthlyIncome.toString(),
      },
      justification: topOpp
        ? `Redução baseada em evidência: ${topOpp.suggestedAction}`
        : "Criar rascunho de orçamento com margem de segurança explícita de 10%.",
      estimatedImpactCents: impact,
      risks: topOpp?.risks ?? ["Exige confirmação explícita antes de alterar orçamento ou metas."],
      assumptions: topOpp?.assumptions ?? ["Proposta simulada com dados válidos até a data atual."],
      consequences: [`Libera até ${formatBrl(impact)}/mês caso efetivado após confirmação.`],
      alternatives: ["Manter orçamento atual e ativar apenas 1 missão semanal de acompanhamento."],
      contextFingerprint,
      idempotencyKey: `draft-${contextFingerprint}-${topOpp?.id ?? "budget"}`,
      todayIso: dataset.today,
      visibility: vis,
      ownerUserId: dataset.ctx.userId,
    });
  }

  return {
    answerText: finalAnswer,
    facts,
    toolsUsed: toolResults.map((r) => r.toolName),
    validationFallbackApplied: fallbackUsed || validation.fallbackRequired,
    validationDiscrepancies: validation.discrepancies,
    promptInjectionDetected: injCheck.flagged,
    limitations: Array.from(limitations),
    proposedDraftAction,
    usageRecord: {
      providerId: generation.providerId,
      model: generation.model,
      inputTokens: generation.estimatedInputTokens,
      outputTokens: generation.estimatedOutputTokens,
      estimatedCostUsdMicros: generation.estimatedCostUsdMicros,
      usedExternalAi: provider.isExternal && !fallbackUsed,
    },
  };
}

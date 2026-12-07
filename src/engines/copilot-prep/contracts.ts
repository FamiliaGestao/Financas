import type {
  CopilotToolContract,
  DataQualityReport,
  FinancialHealthScoreResult,
  RecommendationItem,
  StabilizationStageResult,
  StructuredCopilotPayload,
} from "@/domain/types";
import type { SafeToSpendReport } from "@/engines/safe-to-spend/safe-to-spend";

export const COPILOT_PREP_VERSION = "copilot-prep-v1.0.0";

/**
 * Contratos estruturados somente-leitura para o futuro M10 Financial AI Copilot (Ciclo D — Seção 26).
 * Nenhuma integração generativa nem chamada externa é executada no Ciclo C.
 */
export const VITA_COPILOT_TOOL_CONTRACTS: readonly CopilotToolContract[] = [
  {
    toolName: "vita_get_safe_to_spend_summary",
    description: "Lê fatos e limites determinísticos do SafeToSpend V2 sem recalcular valores.",
    requiredScope: "shared",
    readOnly: true,
    requiresAiConsent: true,
    allowedOutputFields: ["status", "safeToSpendCents", "cashDeficitRiskCents", "limitations"],
  },
  {
    toolName: "vita_get_financial_health_score",
    description: "Lê FHS versionado, dimensões Known/Unknown/NA e travas de risco aplicadas.",
    requiredScope: "shared",
    readOnly: true,
    requiresAiConsent: true,
    allowedOutputFields: ["score", "status", "coverageRatio", "riskCapApplied", "stabilizationStage"],
  },
  {
    toolName: "vita_get_prioritized_recommendations",
    description: "Lê recomendações ativas e evidências respeitando feedback e privacidade por escopo.",
    requiredScope: "shared",
    readOnly: true,
    requiresAiConsent: true,
    allowedOutputFields: ["id", "priorityTier", "title", "potentialMonthlyCents", "evidence"],
  },
  {
    toolName: "vita_get_personal_scope_insights",
    description: "Lê insights estritamente do espaço pessoal do usuário autenticado.",
    requiredScope: "personal",
    readOnly: true,
    requiresAiConsent: true,
    allowedOutputFields: ["fhs", "stage", "recommendations", "limitations"],
  },
];

function sanitizeText(raw: string): string {
  // Remove padrões típicos de CPF/CNPJ/e-mail ou números longos de documento antes de futura camada LLM
  return raw
    .replace(/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g, "[CPF_OCULTO]")
    .replace(/\b[\w.+-]+@[\w-]+\.[\w.-]+\b/g, "[EMAIL_OCULTO]")
    .slice(0, 220);
}

/**
 * Constrói carga estruturada, sanitizada e minimizada para o futuro Copiloto (Ciclo D),
 * bloqueando exposição quando `aiConsentEnabled === false`.
 */
export function buildStructuredCopilotPayload(params: {
  aiConsentEnabled: boolean;
  scope: "shared" | "personal";
  safeToSpend: SafeToSpendReport;
  safeToSpendAssumptions?: string[];
  fhs: FinancialHealthScoreResult;
  stage: StabilizationStageResult;
  dataQuality: DataQualityReport;
  consolidatedMonthlyPotentialCents: bigint;
  recommendations: readonly RecommendationItem[];
  engineVersions: Record<string, string>;
}): StructuredCopilotPayload {
  const {
    aiConsentEnabled,
    scope,
    safeToSpend,
    safeToSpendAssumptions = [],
    fhs,
    stage,
    dataQuality,
    consolidatedMonthlyPotentialCents,
    recommendations,
    engineVersions,
  } = params;

  if (!aiConsentEnabled) {
    return {
      consentGranted: false,
      scope,
      redactedReason:
        "AI_CONSENT_DISABLED: consentimento explícito de IA está desligado; nenhum payload externo é autorizado no Ciclo C.",
      facts: {},
      estimates: {},
      forecasts: {},
      recommendations: [],
      evidence: [],
      assumptions: [],
      limitations: ["Consentimento explícito exigido antes de qualquer camada conversacional."],
      confidence: "insufficient",
      engineVersions,
      calculationBreakdown: [],
    };
  }

  return {
    consentGranted: true,
    scope,
    redactedReason: null,
    facts: {
      safeToSpendNextIncomeCents: safeToSpend.untilNextIncome.safeToSpendCents.toString(),
      safeToSpendEndOfMonthCents: safeToSpend.untilEndOfMonth.safeToSpendCents.toString(),
      overdueObligationsCents: safeToSpend.overdueObligationsCents.toString(),
      fhsScore: fhs.score,
      fhsStatus: fhs.status,
      stabilizationStage: stage.title,
      observationCount: dataQuality.observationCount,
    },
    estimates: {
      consolidatedMonthlyPotentialCents: consolidatedMonthlyPotentialCents.toString(),
      coverageRatio: dataQuality.coverageRatio,
    },
    forecasts: {
      minProjectedBalanceNextIncomeCents: safeToSpend.untilNextIncome.minProjectedBalanceCents.toString(),
      minProjectedBalanceEndOfMonthCents: safeToSpend.untilEndOfMonth.minProjectedBalanceCents.toString(),
    },
    recommendations: recommendations.slice(0, 5).map((r) => ({
      id: r.id,
      tier: r.priorityTier,
      title: sanitizeText(r.title),
      status: r.status,
      potentialMonthlyCents: r.potentialMonthlyCents.toString(),
    })),
    evidence: [
      ...fhs.positiveFactors.slice(0, 3).map(sanitizeText),
      ...fhs.attentionFactors.slice(0, 3).map(sanitizeText),
    ],
    assumptions: [
      ...safeToSpendAssumptions.map(sanitizeText),
      ...fhs.capReasons.map(sanitizeText),
    ],
    limitations: dataQuality.limitations.map(sanitizeText),
    confidence:
      dataQuality.grade === "high"
        ? "high"
        : dataQuality.grade === "medium"
          ? "medium"
          : dataQuality.grade === "low"
            ? "low"
            : "insufficient",
    engineVersions,
    calculationBreakdown: safeToSpend.untilEndOfMonth.breakdown.map((b) => ({
      label: sanitizeText(b.label),
      value: b.amountCents.toString(),
    })),
  };
}

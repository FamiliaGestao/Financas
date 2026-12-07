import { divideAndRound, maxCents, sumCents, type Cents } from "@/domain/money";
import type { Asset, Category, DataStatus, FinancialTransaction } from "@/domain/types";
import type { EngineResult } from "@/engines/contracts";

export const CLE_VERSION = "cle-v1.0.0";

export interface CostOfLivingReport {
  /** Custo mínimo para necessidades essenciais */
  minimumMonthlyCostCents: Cents;
  /** Custo equilibrado respeitando essenciais + ajustáveis + lazer planejado/estimado */
  balancedMonthlyCostCents: Cents;
  /** Padrão de vida atual observado */
  currentStandardMonthlyCostCents: Cents;
  fixedEssentialCostCents: Cents;
  adjustableAndVariableCostCents: Cents;
  extraordinaryCostCents: Cents;
  assetMaintenanceMonthlyCents: Cents;
  vehicleMaintenanceMonthlyCents: Cents;
  currentMonthlyIncomeCents: Cents;
  incomeCommitmentPercent: number | null;
  requiredIncomeForCurrentStandardCents: Cents;
  requiredIncomeForDesiredStandardCents: Cents;
  requiredIncomeWithProjectsCents: Cents;
  reorganizationPotentialCents: Cents;
  isEstimatedFromOnboarding: boolean;
}

/**
 * Motor de Custo de Vida (M11 — CLE):
 * compara custo mínimo, equilibrado e padrão atual observado sem impor cortes arbitrários.
 */
export function computeCostOfLiving(params: {
  transactions: readonly FinancialTransaction[];
  categories: readonly Category[];
  assets: readonly Asset[];
  monthlyIncomeCents: Cents;
  desiredStandardMonthlyCents?: Cents | null;
  onboardingEssentialEstimateCents?: Cents | null;
  onboardingEssentialStatus?: DataStatus;
  plannedProjectsMonthlyCents?: Cents;
  monthsObserved?: number;
  traceId?: string;
}): EngineResult<CostOfLivingReport> {
  const {
    transactions,
    categories,
    assets,
    monthlyIncomeCents,
    desiredStandardMonthlyCents = null,
    onboardingEssentialEstimateCents = null,
    onboardingEssentialStatus = "unknown",
    plannedProjectsMonthlyCents = 0n,
    monthsObserved = 1,
    traceId = "cle-report",
  } = params;

  const divisor = BigInt(Math.max(1, monthsObserved));
  const categoryById = new Map(categories.map((c) => [c.id, c]));

  let essentialRaw = 0n;
  let adjustableRaw = 0n;
  let flexibleRaw = 0n;
  let extraordinaryRaw = 0n;

  for (const t of transactions) {
    if (t.status !== "posted") continue;
    if (t.kind !== "expense" && t.kind !== "card_purchase" && t.kind !== "fee_or_interest") {
      continue;
    }
    const cat = t.categoryId ? categoryById.get(t.categoryId) : undefined;
    const cls = cat?.managementClass ?? "flexible";
    if (cls === "essential") essentialRaw += t.amountCents;
    else if (cls === "adjustable") adjustableRaw += t.amountCents;
    else if (cls === "extraordinary") extraordinaryRaw += t.amountCents;
    else flexibleRaw += t.amountCents;
  }

  const fixedEssentialObserved = divideAndRound(essentialRaw, divisor, "HALF_EVEN");
  const adjustableObserved = divideAndRound(adjustableRaw, divisor, "HALF_EVEN");
  const flexibleObserved = divideAndRound(flexibleRaw, divisor, "HALF_EVEN");
  const extraordinaryCostCents = divideAndRound(extraordinaryRaw, divisor, "HALF_EVEN");

  const assetMaintenanceMonthlyCents = sumCents(assets.map((a) => a.monthlyMaintenanceCents));
  const vehicleMaintenanceMonthlyCents = sumCents(
    assets.filter((a) => a.assetType === "vehicle").map((a) => a.monthlyMaintenanceCents),
  );

  const hasObservedExpenses = essentialRaw + adjustableRaw + flexibleRaw > 0n;
  const isEstimatedFromOnboarding =
    !hasObservedExpenses &&
    onboardingEssentialEstimateCents !== null &&
    (onboardingEssentialStatus === "confirmed" || onboardingEssentialStatus === "estimated");

  const fixedEssentialCostCents =
    fixedEssentialObserved > 0n
      ? fixedEssentialObserved
      : (onboardingEssentialEstimateCents ?? 0n);

  const minimumMonthlyCostCents = fixedEssentialCostCents + assetMaintenanceMonthlyCents;
  const adjustableAndVariableCostCents = adjustableObserved + flexibleObserved;
  const currentStandardMonthlyCostCents =
    minimumMonthlyCostCents + adjustableAndVariableCostCents + extraordinaryCostCents;

  // Padrão equilibrado preserva essenciais + ajustáveis + margem planejada/desejada de qualidade de vida
  const balancedMonthlyCostCents =
    desiredStandardMonthlyCents && desiredStandardMonthlyCents > 0n
      ? maxCents(minimumMonthlyCostCents, desiredStandardMonthlyCents)
      : minimumMonthlyCostCents + adjustableObserved + divideAndRound(flexibleObserved * 7000n, 10_000n, "HALF_EVEN");

  const requiredIncomeForCurrentStandardCents = currentStandardMonthlyCostCents;
  const requiredIncomeForDesiredStandardCents = balancedMonthlyCostCents;
  const requiredIncomeWithProjectsCents =
    balancedMonthlyCostCents + plannedProjectsMonthlyCents;

  const reorganizationPotentialCents = maxCents(
    0n,
    currentStandardMonthlyCostCents - balancedMonthlyCostCents,
  );

  const incomeCommitmentPercent =
    monthlyIncomeCents > 0n
      ? Number((currentStandardMonthlyCostCents * 10_000n) / monthlyIncomeCents) / 100
      : null;

  return {
    meta: {
      engineId: "cle.cost-of-living",
      version: CLE_VERSION,
      computedAt: new Date().toISOString(),
      dataNature: isEstimatedFromOnboarding || !hasObservedExpenses ? "estimated" : "realized",
      coverageRatio: hasObservedExpenses ? 1 : onboardingEssentialEstimateCents ? 0.5 : 0.1,
      assumptions: [
        "Custo mínimo considera despesas classificadas como essenciais mais manutenção informada de bens.",
        "Padrão equilibrado respeita prioridades informadas pela família, sem cortes arbitrários.",
      ],
      limitations: [
        !hasObservedExpenses
          ? "Histórico de despesas insuficiente; utilizando estimativa inicial informada no diagnóstico."
          : "",
      ].filter(Boolean),
      traceId,
    },
    data: {
      minimumMonthlyCostCents,
      balancedMonthlyCostCents,
      currentStandardMonthlyCostCents,
      fixedEssentialCostCents,
      adjustableAndVariableCostCents,
      extraordinaryCostCents,
      assetMaintenanceMonthlyCents,
      vehicleMaintenanceMonthlyCents,
      currentMonthlyIncomeCents: monthlyIncomeCents,
      incomeCommitmentPercent,
      requiredIncomeForCurrentStandardCents,
      requiredIncomeForDesiredStandardCents,
      requiredIncomeWithProjectsCents,
      reorganizationPotentialCents,
      isEstimatedFromOnboarding,
    },
  };
}

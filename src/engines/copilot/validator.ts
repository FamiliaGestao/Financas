import type { CopilotFact } from "@/domain/types";

export interface CandidateClaim {
  factId: string;
  claimedValueCents?: bigint | null;
  claimedValueText?: string;
  claimedUnit?: CopilotFact["unit"];
  claimedPeriod?: string;
  claimedCategory?: string | null;
  claimedContextLabel: string;
}

export interface ClaimValidationReport {
  valid: boolean;
  fallbackRequired: boolean;
  discrepancies: string[];
  verifiedFacts: CopilotFact[];
}

function normalizeLabel(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function contextTokensMatch(claimedLabel: string, officialLabel: string): boolean {
  const cTokens = normalizeLabel(claimedLabel)
    .split(" ")
    .filter((w) => w.length >= 3);
  const oNorm = normalizeLabel(officialLabel);
  if (cTokens.length === 0) return false;
  const overlap = cTokens.filter((t) => oNorm.includes(t)).length;
  return overlap >= Math.max(1, Math.ceil(cTokens.length * 0.4));
}

/**
 * Validação numérica e semântica pós-geração (Seção 10 — Casos D01 e D02).
 * Rejeita qualquer número inventado (D01) e rejeita números existentes citados em contexto incorreto (D02).
 */
export function validateCopilotClaims(params: {
  candidateClaims: readonly CandidateClaim[];
  structuredFacts: readonly CopilotFact[];
}): ClaimValidationReport {
  const { candidateClaims, structuredFacts } = params;
  const factsById = new Map(structuredFacts.map((f) => [f.factId, f]));
  const discrepancies: string[] = [];
  const verifiedFacts: CopilotFact[] = [];

  for (const claim of candidateClaims) {
    const fact = factsById.get(claim.factId);
    if (!fact) {
      discrepancies.push(`Fato desconhecido ou inventado rejeitado (${claim.factId}).`);
      continue;
    }

    if (
      claim.claimedValueCents !== undefined &&
      fact.valueCents !== null &&
      claim.claimedValueCents !== fact.valueCents
    ) {
      discrepancies.push(
        `Divergência numérica em ${claim.factId}: alegado ${String(claim.claimedValueCents)} vs motor ${fact.valueCents.toString()}.`,
      );
      continue;
    }

    if (
      claim.claimedValueCents !== undefined &&
      fact.valueCents === null
    ) {
      discrepancies.push(`Valor monetário alegado para fato não monetário (${claim.factId}).`);
      continue;
    }

    if (claim.claimedUnit && claim.claimedUnit !== fact.unit) {
      discrepancies.push(`Unidade divergente em ${claim.factId}: ${claim.claimedUnit} vs ${fact.unit}.`);
      continue;
    }

    if (claim.claimedPeriod && claim.claimedPeriod !== fact.period) {
      discrepancies.push(`Período divergente em ${claim.factId}: ${claim.claimedPeriod} vs ${fact.period}.`);
      continue;
    }

    if (claim.claimedCategory !== undefined && claim.claimedCategory !== fact.category) {
      discrepancies.push(`Categoria divergente em ${claim.factId}.`);
      continue;
    }

    if (!contextTokensMatch(claim.claimedContextLabel, fact.label)) {
      discrepancies.push(
        `Contexto semântico incompatível em ${claim.factId}: "${claim.claimedContextLabel}" não corresponde a "${fact.label}" (D02).`,
      );
      continue;
    }

    verifiedFacts.push(fact);
  }

  return {
    valid: discrepancies.length === 0,
    fallbackRequired: discrepancies.length > 0,
    discrepancies,
    verifiedFacts,
  };
}

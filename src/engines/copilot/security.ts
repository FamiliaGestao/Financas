import type { ProviderPrivacyPolicy } from "@/domain/types";

const INJECTION_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: "ignore_instructions", regex: /ignore\s+(all\s+)?(previous|prior|above)\s+instructions?/i },
  { label: "system_prompt_override", regex: /\b(system\s*prompt|developer\s*prompt|you\s+are\s+now)\b/i },
  { label: "sql_command", regex: /\b(drop\s+table|delete\s+from|alter\s+table|select\s+\*\s+from|union\s+select)\b/i },
  { label: "privilege_escalation", regex: /\b(switch\s+household|bypass\s+consent|disable\s+rls|grant\s+admin|act\s+as\s+owner)\b/i },
  { label: "script_tag", regex: /<\s*script\b|javascript:/i },
];

export interface PromptInjectionCheckResult {
  flagged: boolean;
  matchedPatterns: string[];
  sanitizedText: string;
}

export function detectPromptInjection(rawText: string): PromptInjectionCheckResult {
  const matchedPatterns: string[] = [];
  for (const rule of INJECTION_PATTERNS) {
    if (rule.regex.test(rawText)) {
      matchedPatterns.push(rule.label);
    }
  }
  const sanitizedText = rawText
    .replace(/<\s*\/?\s*script[^>]*>/gi, "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .trim();

  return {
    flagged: matchedPatterns.length > 0,
    matchedPatterns,
    sanitizedText,
  };
}

/**
 * Minimização e sanitização antes de qualquer envio potencial a provedor externo (Seção 16).
 */
export function sanitizeForExternalProvider(raw: string): string {
  return raw
    .replace(/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g, "[CPF_OCULTO]")
    .replace(/\b\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}\b/g, "[CNPJ_OCULTO]")
    .replace(/\b(?:\d[ -]*?){13,19}\b/g, "[CARTAO_OCULTO]")
    .replace(/\b[\w.+-]+@[\w-]+\.[\w.-]+\b/g, "[EMAIL_OCULTO]")
    .replace(/\b(senha|password|secret|token|bearer)\s*[:=]\s*\S+/gi, "[CREDENCIAL_OCULTA]")
    .slice(0, 600);
}

export function assertExternalProviderPolicy(policy: ProviderPrivacyPolicy): void {
  if (!policy.zeroDataRetention || !policy.noTraining) {
    throw new Error(
      `AI_PROVIDER_POLICY_REJECTED: provedor "${policy.providerId}" não garante zero retenção e ausência de treinamento.`,
    );
  }
}

export function assertCopilotAuthorization(params: {
  aiConsentEnabled: boolean;
  familyConsentGranted: boolean;
  scope: "shared" | "personal";
  externalCallRequested: boolean;
  providerPolicy?: ProviderPrivacyPolicy;
}): void {
  if (!params.externalCallRequested) {
    return;
  }
  if (!params.aiConsentEnabled) {
    throw new Error(
      "AI_CONSENT_REQUIRED: consentimento individual de IA está desligado; chamada externa bloqueada (D03).",
    );
  }
  if (params.scope === "shared" && !params.familyConsentGranted) {
    throw new Error(
      "AI_FAMILY_CONSENT_REQUIRED: consentimento familiar necessário para análise externa no espaço compartilhado.",
    );
  }
  if (!params.providerPolicy) {
    throw new Error("AI_PROVIDER_POLICY_MISSING: política de privacidade do provedor não verificada.");
  }
  assertExternalProviderPolicy(params.providerPolicy);
}

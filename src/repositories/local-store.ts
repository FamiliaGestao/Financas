import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { DEFAULT_EXPENSE_CATEGORIES, DEFAULT_INCOME_CATEGORIES } from "@/domain/categories";
import type { Category } from "@/domain/types";
import { assertLocalStoreAllowed } from "./runtime-mode";
import type { HouseholdDataset } from "./types";

function getDataPaths() {
  const dir = process.env.VITA_DATA_DIR?.trim()
    ? path.resolve(process.env.VITA_DATA_DIR.trim())
    : path.resolve(process.cwd(), ".vita-data");
  return { dir, file: path.join(dir, "household.json") };
}

export const LOCAL_OWNER_ID = "11111111-1111-4111-8111-111111111111";
export const LOCAL_PARTNER_ID = "22222222-2222-4222-8222-222222222222";
export const LOCAL_HOUSEHOLD_ID = "aaaa1111-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

function buildDefaultCategories(householdId: string): Category[] {
  return [...DEFAULT_EXPENSE_CATEGORIES, ...DEFAULT_INCOME_CATEGORIES].map((cat) => ({
    id: `cat-${cat.key}`,
    householdId,
    parentId: null,
    name: cat.name,
    kind: cat.kind,
    managementClass: cat.managementClass,
    isProtected: cat.isProtected,
    isSystem: true,
  }));
}

export function createEmptyDataset(): HouseholdDataset {
  const householdId = LOCAL_HOUSEHOLD_ID;
  const ownerId = LOCAL_OWNER_ID;
  return {
    householdId,
    householdName: "Minha Família",
    isDemoData: false,
    currentUserId: ownerId,
    aiConsentEnabled: false,
    onboarding: {
      stage: "started",
      essentialMonthlyEstimateCents: null,
      essentialDataStatus: "unknown",
      desiredStandardMonthlyCents: null,
      hasConfirmedNoDebts: false,
    },
    members: [
      {
        id: "mem-owner",
        householdId,
        userId: ownerId,
        displayName: "Titular",
        role: "owner",
        status: "active",
      },
    ],
    categories: buildDefaultCategories(householdId),
    ledgerAccounts: [
      {
        id: "la-income-nominal",
        householdId,
        name: "Receitas Familiares",
        accountType: "INCOME_NOMINAL",
        visibility: "shared",
        ownerUserId: ownerId,
      },
      {
        id: "la-expense-nominal",
        householdId,
        name: "Despesas Familiares",
        accountType: "EXPENSE_NOMINAL",
        visibility: "shared",
        ownerUserId: ownerId,
      },
      {
        id: "la-equity-opening",
        householdId,
        name: "Saldos Iniciais",
        accountType: "EQUITY_OPENING",
        visibility: "shared",
        ownerUserId: ownerId,
      },
      {
        id: "la-debt-nominal",
        householdId,
        name: "Passivos e Dívidas",
        accountType: "LIABILITY_DEBT",
        visibility: "shared",
        ownerUserId: ownerId,
      },
    ],
    journalEntries: [],
    accounts: [],
    incomeSources: [],
    creditCards: [],
    statements: [],
    statementPayments: [],
    installments: [],
    recurrences: [],
    transactions: [],
    reserves: [],
    goals: [],
    budgets: [],
    seasonalEvents: [],
    debts: [],
    debtPayments: [],
    assets: [],
    assetValuations: [],
    simulationScenarios: [],
    purchaseEvaluations: [],
    importBatches: [],
    monthlyClosures: [],
    financialSnapshots: [],
    financialPreferences: [],
    financialPatterns: [],
    merchantCategoryMappings: [],
    financialForecasts: [],
    financialHealthScores: [],
    savingsOpportunities: [],
    savingsResults: [],
    recommendations: [],
    recommendationFeedback: [],
    financialMissions: [],
    intelligenceCache: {},
    auditLogs: [],
  };
}

function normalizeDataset(partial: Partial<HouseholdDataset>): HouseholdDataset {
  const base = createEmptyDataset();
  return {
    ...base,
    ...partial,
    budgets: partial.budgets ?? [],
    seasonalEvents: partial.seasonalEvents ?? [],
    debts: partial.debts ?? [],
    debtPayments: partial.debtPayments ?? [],
    assets: partial.assets ?? [],
    assetValuations: partial.assetValuations ?? [],
    simulationScenarios: partial.simulationScenarios ?? [],
    purchaseEvaluations: partial.purchaseEvaluations ?? [],
    importBatches: partial.importBatches ?? [],
    monthlyClosures: partial.monthlyClosures ?? [],
    financialSnapshots: partial.financialSnapshots ?? [],
    financialPreferences: partial.financialPreferences ?? [],
    financialPatterns: partial.financialPatterns ?? [],
    merchantCategoryMappings: partial.merchantCategoryMappings ?? [],
    financialForecasts: partial.financialForecasts ?? [],
    financialHealthScores: partial.financialHealthScores ?? [],
    savingsOpportunities: partial.savingsOpportunities ?? [],
    savingsResults: partial.savingsResults ?? [],
    recommendations: partial.recommendations ?? [],
    recommendationFeedback: partial.recommendationFeedback ?? [],
    financialMissions: partial.financialMissions ?? [],
    intelligenceCache: partial.intelligenceCache ?? {},
  };
}

function serializeDataset(dataset: HouseholdDataset): string {
  return JSON.stringify(
    dataset,
    (_key, value) => (typeof value === "bigint" ? { __vitaBigInt: value.toString() } : value),
    2,
  );
}

function deserializeDataset(raw: string): HouseholdDataset {
  const parsed = JSON.parse(raw, (_key, value) => {
    if (
      value &&
      typeof value === "object" &&
      "__vitaBigInt" in value &&
      typeof (value as { __vitaBigInt: unknown }).__vitaBigInt === "string"
    ) {
      return BigInt((value as { __vitaBigInt: string }).__vitaBigInt);
    }
    return value;
  }) as Partial<HouseholdDataset>;
  return normalizeDataset(parsed);
}

export function loadLocalDataset(): HouseholdDataset {
  assertLocalStoreAllowed();
  const { file } = getDataPaths();
  try {
    if (!fs.existsSync(/*turbopackIgnore: true*/ file)) {
      const fresh = createEmptyDataset();
      saveLocalDataset(fresh);
      return fresh;
    }
    const raw = fs.readFileSync(/*turbopackIgnore: true*/ file, "utf8");
    return deserializeDataset(raw);
  } catch (err) {
    if (err instanceof Error && err.name === "PersistenceConfigurationError") {
      throw err;
    }
    const fresh = createEmptyDataset();
    saveLocalDataset(fresh);
    return fresh;
  }
}

export function saveLocalDataset(dataset: HouseholdDataset): void {
  assertLocalStoreAllowed();
  const { dir, file } = getDataPaths();
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const serialized = serializeDataset(dataset);
  const tmpFile = `${file}.${crypto.randomUUID()}.tmp`;
  fs.writeFileSync(tmpFile, serialized, "utf8");
  try {
    fs.renameSync(tmpFile, file);
  } catch {
    fs.writeFileSync(file, serialized, "utf8");
    if (fs.existsSync(tmpFile)) {
      fs.unlinkSync(tmpFile);
    }
  }
}

export function resetLocalDataset(): HouseholdDataset {
  const empty = createEmptyDataset();
  saveLocalDataset(empty);
  return empty;
}

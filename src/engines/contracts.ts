import type { DataNature } from "@/domain/types";

export type ConfidenceLevel = "high" | "medium" | "low" | "insufficient";

export interface EngineMetadata {
  engineId: string;
  version: string;
  computedAt: string;
  dataNature: DataNature;
  coverageRatio: number; // 0 a 1
  assumptions: string[];
  limitations: string[];
  traceId: string;
}

export interface EngineResult<T> {
  meta: EngineMetadata;
  data: T;
}

export interface StructuredIntelligenceContract<TFacts = Record<string, unknown>> {
  engineVersion: string;
  facts: TFacts;
  estimates: Record<string, unknown>;
  forecasts: Record<string, unknown>;
  recommendations: Array<Record<string, unknown>>;
  evidence: string[];
  assumptions: string[];
  limitations: string[];
  confidence: ConfidenceLevel;
  calculationBreakdown: Array<{ label: string; value: string }>;
}

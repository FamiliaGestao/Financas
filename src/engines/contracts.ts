import type { DataNature } from "@/domain/types";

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

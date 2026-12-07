import path from "node:path";

export type PersistenceMode = "supabase" | "local";

export class PersistenceConfigurationError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "PersistenceConfigurationError";
    this.code = code;
  }
}

export interface RuntimeEnvLike {
  [key: string]: string | undefined;
  NEXT_PUBLIC_SUPABASE_URL?: string;
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?: string;
  VERCEL?: string;
  VITA_ENV?: string;
  VITA_REQUIRE_REMOTE_DB?: string;
  VITA_DISABLE_LOCAL_DEV_AUTH?: string;
  VITA_TEST_MODE?: string;
  VITEST?: string;
  VITA_DATA_DIR?: string;
  NODE_ENV?: string;
}

export function isRemoteSupabaseConfigured(env: RuntimeEnvLike = process.env): boolean {
  const url = env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const key = env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();
  return Boolean(
    url &&
      key &&
      !url.includes("seu-projeto.supabase.co") &&
      !key.includes("placeholder"),
  );
}

export function isRemoteRuntimeEnvironment(env: RuntimeEnvLike = process.env): boolean {
  return (
    env.VERCEL === "1" ||
    env.VITA_ENV === "production" ||
    env.VITA_REQUIRE_REMOTE_DB === "true"
  );
}

/**
 * Resolve o modo de persistência de forma estrita (Seção 03.1):
 * - Nunca faz fallback silencioso para LocalStore em ambiente remoto/produção.
 */
export function resolvePersistenceMode(env: RuntimeEnvLike = process.env): PersistenceMode {
  if (isRemoteSupabaseConfigured(env)) {
    return "supabase";
  }

  if (isRemoteRuntimeEnvironment(env)) {
    throw new PersistenceConfigurationError(
      "REMOTE_DB_NOT_CONFIGURED",
      "Ambiente remoto/produção exige configuração explícita do Supabase (NEXT_PUBLIC_SUPABASE_URL e NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY). LocalStore em filesystem é proibido em produção.",
    );
  }

  return "local";
}

/**
 * Guarda chamada pelo LocalStore antes de ler/gravar em disco.
 */
export function assertLocalStoreAllowed(env: RuntimeEnvLike = process.env): void {
  const mode = resolvePersistenceMode(env);
  if (mode !== "local") {
    throw new PersistenceConfigurationError(
      "LOCAL_STORE_FORBIDDEN_IN_REMOTE_MODE",
      "LocalStore não pode ser utilizado quando o modo remoto Supabase está ativo.",
    );
  }
}

/**
 * Troca simulada de integrante / impersonação em modo local é permitida apenas
 * fora de produção/remoto e quando não desabilitada explicitamente.
 */
export function isLocalDevAuthAllowed(env: RuntimeEnvLike = process.env): boolean {
  return (
    !isRemoteSupabaseConfigured(env) &&
    !isRemoteRuntimeEnvironment(env) &&
    env.VITA_DISABLE_LOCAL_DEV_AUTH !== "true"
  );
}

export function assertLocalDevAuthAllowed(env: RuntimeEnvLike = process.env): void {
  if (!isLocalDevAuthAllowed(env)) {
    throw new PersistenceConfigurationError(
      "LOCAL_DEV_AUTH_FORBIDDEN",
      "Autenticação simulada ou troca livre de integrantes é proibida em ambiente remoto/produção.",
    );
  }
}

export function isAutomatedTestEnvironment(env: RuntimeEnvLike = process.env): boolean {
  return env.VITEST === "true" || env.VITA_TEST_MODE === "true" || env.NODE_ENV === "test";
}

/**
 * Proteção absoluta de dados locais reais (Seção 05 & Caso D13):
 * rotinas de teste automatizado nunca podem ler, gravar ou excluir `.vita-data`.
 */
export function assertSafeLocalDataPath(
  resolvedDir: string,
  env: RuntimeEnvLike = process.env,
  cwd: string = process.cwd(),
): void {
  const defaultRealDir = path.resolve(cwd, ".vita-data");
  const normalizedTarget = path.resolve(resolvedDir);
  if (isAutomatedTestEnvironment(env) && normalizedTarget.toLowerCase() === defaultRealDir.toLowerCase()) {
    throw new PersistenceConfigurationError(
      "DATA_PROTECTION_ERROR",
      "Rotinas de teste automatizado não podem acessar ou excluir o diretório real .vita-data. Utilize VITA_DATA_DIR isolado.",
    );
  }
}

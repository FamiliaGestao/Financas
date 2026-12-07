import { cookies } from "next/headers";
import { LOCAL_OWNER_ID } from "@/repositories/local-store";
import { resolvePersistenceMode } from "@/repositories/runtime-mode";
import { createSupabaseServerClient } from "@/security/supabase/server";

export const LOCAL_SESSION_COOKIE = "vita_local_session";
export const LOGGED_OUT_SENTINEL = "__logged_out__";

export interface ResolvedSession {
  authenticated: boolean;
  userId: string | null;
  mode: "local" | "supabase";
}

/**
 * Resolve a identidade autenticada da requisição atual (nunca confia em estado global compartilhado).
 */
export async function resolveRequestSession(): Promise<ResolvedSession> {
  const mode = resolvePersistenceMode();

  if (mode === "supabase") {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) {
      return { authenticated: false, userId: null, mode: "supabase" };
    }
    return { authenticated: true, userId: data.user.id, mode: "supabase" };
  }

  try {
    const cookieStore = await cookies();
    const raw = cookieStore.get(LOCAL_SESSION_COOKIE)?.value;
    if (raw === LOGGED_OUT_SENTINEL) {
      return { authenticated: false, userId: null, mode: "local" };
    }
    if (raw && raw.trim().length > 0) {
      return { authenticated: true, userId: raw.trim(), mode: "local" };
    }
  } catch {
    // Fora de contexto de requisição HTTP (ex: testes unitários diretos de serviço)
  }

  return { authenticated: true, userId: LOCAL_OWNER_ID, mode: "local" };
}

/**
 * Exige sessão válida para chamadas de API/serviço autenticadas.
 */
export async function requireAuthenticatedUserId(): Promise<string> {
  const session = await resolveRequestSession();
  if (!session.authenticated || !session.userId) {
    throw new Error("AUTH_UNAUTHENTICATED: sessão ausente ou encerrada. Faça login novamente.");
  }
  return session.userId;
}

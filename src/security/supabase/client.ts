import { createBrowserClient } from "@supabase/ssr";

export function isSupabaseConfigured(): boolean {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  return Boolean(
    url &&
      key &&
      !url.includes("seu-projeto.supabase.co") &&
      !key.includes("placeholder"),
  );
}

/**
 * Cria cliente Supabase no browser usando apenas chave publishable.
 * Nunca expõe service_role no frontend.
 */
export function createSupabaseBrowserClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key || !isSupabaseConfigured()) {
    throw new Error("Supabase remoto não configurado neste ambiente.");
  }
  return createBrowserClient(url, key);
}

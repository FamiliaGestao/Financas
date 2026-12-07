import { NextResponse } from "next/server";

export function apiErrorResponse(err: unknown, fallbackStatus = 400) {
  const message = err instanceof Error ? err.message : "Erro inesperado na operação.";
  let status = fallbackStatus;
  if (message.includes("AUTH_UNAUTHENTICATED")) {
    status = 401;
  } else if (message.includes("AUTH_FORBIDDEN") || message.includes("AUTH_REVOKED")) {
    status = 403;
  }
  return NextResponse.json({ error: message }, { status, headers: { "Cache-Control": "no-store" } });
}

import { NextResponse } from "next/server";
import { resolvePersistenceMode } from "@/repositories/runtime-mode";

export async function GET() {
  let persistenceMode: "local" | "supabase" | "error" = "error";
  try {
    persistenceMode = resolvePersistenceMode();
  } catch {
    persistenceMode = "error";
  }

  return NextResponse.json(
    {
      status: persistenceMode === "error" ? "degraded" : "ok",
      service: "vita-finance",
      version: "1.0.0-rc",
      cycle: "release-v1.0.0",
      persistenceMode,
      timestamp: new Date().toISOString(),
    },
    { status: persistenceMode === "error" ? 503 : 200 },
  );
}

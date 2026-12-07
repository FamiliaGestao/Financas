import { NextRequest, NextResponse } from "next/server";
import { getSerializedDashboard, suggestCategoryForDescription } from "@/services/financial-service";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const today = request.nextUrl.searchParams.get("today") ?? undefined;
    const suggestFor = request.nextUrl.searchParams.get("suggestCategoryFor");
    if (suggestFor !== null) {
      return NextResponse.json(
        { categoryId: suggestCategoryForDescription(suggestFor) },
        { headers: { "Cache-Control": "no-store" } },
      );
    }

    const summary = getSerializedDashboard(today);
    return NextResponse.json(summary, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Erro ao carregar painel financeiro." },
      { status: 500 },
    );
  }
}

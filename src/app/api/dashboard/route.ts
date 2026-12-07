import { NextRequest, NextResponse } from "next/server";
import { runWithHouseholdDataset } from "@/repositories/request-dataset-context";
import { requireAuthenticatedUserId } from "@/security/session";
import { getSerializedDashboard, suggestCategoryForDescription } from "@/services/financial-service";
import { apiErrorResponse } from "../_helpers";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const userId = await requireAuthenticatedUserId();
    const today = request.nextUrl.searchParams.get("today") ?? undefined;
    const suggestFor = request.nextUrl.searchParams.get("suggestCategoryFor");
    return await runWithHouseholdDataset(userId, () => {
      if (suggestFor !== null) {
        return NextResponse.json(
          { categoryId: suggestCategoryForDescription(suggestFor, userId) },
          { headers: { "Cache-Control": "no-store" } },
        );
      }

      const summary = getSerializedDashboard(today, userId);
      return NextResponse.json(summary, {
        headers: { "Cache-Control": "no-store" },
      });
    });
  } catch (err) {
    return apiErrorResponse(err, 500);
  }
}

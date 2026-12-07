import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuthenticatedUserId } from "@/security/session";
import { exportAuthorizedDatasetJson, updatePrivacySettingsService } from "@/services/financial-service";
import { apiErrorResponse } from "../_helpers";

const privacySchema = z.object({
  aiConsentEnabled: z.boolean(),
});

export async function GET() {
  try {
    const sessionUserId = await requireAuthenticatedUserId();
    const json = exportAuthorizedDatasetJson(sessionUserId);
    return new NextResponse(json, {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": 'attachment; filename="vita-finance-export.json"',
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const sessionUserId = await requireAuthenticatedUserId();
    const body = privacySchema.parse(await request.json());
    const res = updatePrivacySettingsService({ ...body, sessionUserId });
    return NextResponse.json(res, { status: 200 });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

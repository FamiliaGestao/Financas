import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { exportAuthorizedDatasetJson, updatePrivacySettingsService } from "@/services/financial-service";

const privacySchema = z.object({
  aiConsentEnabled: z.boolean(),
});

export async function GET() {
  const json = exportAuthorizedDatasetJson();
  return new NextResponse(json, {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": 'attachment; filename="vita-finance-export.json"',
      "Cache-Control": "no-store",
    },
  });
}

export async function PATCH(request: NextRequest) {
  try {
    const body = privacySchema.parse(await request.json());
    const res = updatePrivacySettingsService(body);
    return NextResponse.json(res, { status: 200 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Falha ao atualizar privacidade." },
      { status: 400 },
    );
  }
}

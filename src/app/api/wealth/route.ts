import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { runWithHouseholdDataset } from "@/repositories/request-dataset-context";
import { requireAuthenticatedUserId } from "@/security/session";
import { createAssetService } from "@/services/planning-service";
import { apiErrorResponse } from "../_helpers";

const createAssetSchema = z.object({
  name: z.string().trim().min(1),
  assetType: z.enum(["real_estate", "vehicle", "financial_investment", "equipment", "other"]),
  valuationInput: z.string().min(1),
  valuationDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  valuationSource: z.string().trim().min(1),
  valuationMethod: z.enum(["market_reference", "fipe", "appraisal", "purchase_cost", "manual_informed"]),
  isEstimated: z.boolean(),
  monthlyMaintenanceInput: z.string().optional(),
  visibility: z.enum(["shared", "private"]).optional(),
});

export async function POST(request: NextRequest) {
  try {
    const sessionUserId = await requireAuthenticatedUserId();
    const body = createAssetSchema.parse(await request.json());
    const result = await runWithHouseholdDataset(sessionUserId, () =>
      createAssetService({ ...body, sessionUserId }),
    );
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  buildPortableCsvExport,
  buildPortableJsonBackup,
  executeDisposableBackupRestore,
  serializeBackupBundleJson,
} from "@/engines/backup/portability";
import { loadLocalDataset } from "@/repositories/local-store";
import { runWithHouseholdDataset } from "@/repositories/request-dataset-context";
import { requireAuthenticatedUserId } from "@/security/session";
import {
  updateAiQuotaConfigService,
  validateBackupRestoreDryRunService,
} from "@/services/copilot-service";
import {
  resolveDatasetSecurityContext,
  updatePrivacySettingsService,
} from "@/services/financial-service";
import { apiErrorResponse } from "../_helpers";

const privacyPatchSchema = z.object({
  aiConsentEnabled: z.boolean().optional(),
  familyAiConsentGranted: z.boolean().optional(),
  monthlyCallLimit: z.number().int().min(1).max(10000).optional(),
});

const privacyPostSchema = z.object({
  action: z.enum(["validate_restore_dry_run", "verify_disposable_restore"]),
  backupJson: z.string().min(2),
});

export async function GET(request: NextRequest) {
  try {
    const sessionUserId = await requireAuthenticatedUserId();
    const url = new URL(request.url);
    const format = url.searchParams.get("format") === "csv" ? "csv" : "json";
    return await runWithHouseholdDataset(sessionUserId, () => {
      const dataset = loadLocalDataset();
      const ctx = resolveDatasetSecurityContext(dataset, sessionUserId);

      if (format === "csv") {
        const csv = buildPortableCsvExport({ dataset, ctx });
        return new NextResponse(csv, {
          status: 200,
          headers: {
            "Content-Type": "text/csv; charset=utf-8",
            "Content-Disposition": 'attachment; filename="vita-finance-export.csv"',
            "Cache-Control": "no-store",
          },
        });
      }

      const bundle = buildPortableJsonBackup({ dataset, ctx });
      const json = serializeBackupBundleJson(bundle);
      return new NextResponse(json, {
        status: 200,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Content-Disposition": 'attachment; filename="vita-finance-export.json"',
          "Cache-Control": "no-store",
        },
      });
    });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const sessionUserId = await requireAuthenticatedUserId();
    const body = privacyPatchSchema.parse(await request.json());
    return await runWithHouseholdDataset(sessionUserId, () => {
      let consentResult: { aiConsentEnabled: boolean } | null = null;
      if (body.aiConsentEnabled !== undefined) {
        consentResult = updatePrivacySettingsService({
          aiConsentEnabled: body.aiConsentEnabled,
          sessionUserId,
        });
      }
      let quotaResult = null;
      if (body.familyAiConsentGranted !== undefined || body.monthlyCallLimit !== undefined) {
        quotaResult = updateAiQuotaConfigService({
          sessionUserId,
          familyConsentGranted: body.familyAiConsentGranted,
          monthlyCallLimit: body.monthlyCallLimit,
        });
      }
      return NextResponse.json(
        {
          aiConsentEnabled: consentResult?.aiConsentEnabled ?? quotaResult?.aiConsentEnabled ?? false,
          quota: quotaResult,
        },
        { status: 200 },
      );
    });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export async function POST(request: NextRequest) {
  try {
    const sessionUserId = await requireAuthenticatedUserId();
    const body = privacyPostSchema.parse(await request.json());
    return await runWithHouseholdDataset(sessionUserId, () => {
      if (body.action === "verify_disposable_restore") {
        const result = executeDisposableBackupRestore(body.backupJson);
        return NextResponse.json(result, {
          status: result.valid ? 200 : 400,
          headers: { "Cache-Control": "no-store" },
        });
      }
      const report = validateBackupRestoreDryRunService({
        sessionUserId,
        backupJson: body.backupJson,
      });
      return NextResponse.json(report, {
        status: report.valid ? 200 : 400,
        headers: { "Cache-Control": "no-store" },
      });
    });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

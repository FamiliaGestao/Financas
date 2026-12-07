import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { runWithHouseholdDataset } from "@/repositories/request-dataset-context";
import { requireAuthenticatedUserId } from "@/security/session";
import {
  activateMissionFromRecommendationService,
  completeFinancialMissionService,
  deleteFinancialPreferenceService,
  dismissFinancialMissionService,
  getSerializedIntelligenceOverview,
  respondToDetectedRecurrenceService,
  runSavingsVerificationService,
  saveFinancialPreferenceService,
  saveMerchantCategoryCorrectionService,
  submitRecommendationFeedbackService,
  toggleCategoryProtectionService,
} from "@/services/intelligence-service";
import { apiErrorResponse } from "../_helpers";

export const dynamic = "force-dynamic";

const intelligenceActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("respond_recurrence"),
    patternId: z.string().min(1),
    decision: z.enum(["confirmed", "rejected"]),
  }),
  z.object({
    action: z.literal("recommendation_feedback"),
    recommendationId: z.string().min(1),
    decision: z.enum(["accepted", "rejected", "snoozed", "not_applicable", "review_requested"]),
    reason: z.string().max(400).optional(),
    snoozeDays: z.number().int().min(1).max(90).optional(),
  }),
  z.object({
    action: z.literal("activate_mission"),
    recommendationId: z.string().min(1),
    dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  }),
  z.object({
    action: z.literal("complete_mission"),
    missionId: z.string().min(1),
  }),
  z.object({
    action: z.literal("dismiss_mission"),
    missionId: z.string().min(1),
  }),
  z.object({
    action: z.literal("verify_savings"),
    opportunityId: z.string().min(1),
    missionId: z.string().nullable().optional(),
    baselinePeriodStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    baselinePeriodEnd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    evaluationPeriodStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    evaluationPeriodEnd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    evaluationPeriodComplete: z.boolean(),
    evaluationCoverageRatio: z.number().min(0).max(1).optional(),
  }),
  z.object({
    action: z.literal("correct_merchant_category"),
    description: z.string().trim().min(1),
    categoryId: z.string().min(1),
    visibility: z.enum(["shared", "private"]).optional(),
  }),
  z.object({
    action: z.literal("save_preference"),
    preferenceKey: z.string().trim().min(1),
    preferenceValue: z.string().trim().min(1),
    visibility: z.enum(["shared", "private"]).optional(),
  }),
  z.object({
    action: z.literal("delete_preference"),
    preferenceId: z.string().min(1),
  }),
  z.object({
    action: z.literal("toggle_category_protection"),
    categoryId: z.string().min(1),
    isProtected: z.boolean(),
  }),
]);

export async function GET(request: NextRequest) {
  try {
    const sessionUserId = await requireAuthenticatedUserId();
    const scopeParam = request.nextUrl.searchParams.get("scope");
    const scope = scopeParam === "personal" ? "personal" : "shared";
    const forceRecompute = request.nextUrl.searchParams.get("recompute") === "true";
    const todayOverride = request.nextUrl.searchParams.get("today") ?? undefined;

    const overview = await runWithHouseholdDataset(sessionUserId, () =>
      getSerializedIntelligenceOverview({
        scope,
        sessionUserId,
        todayOverride,
        forceRecompute,
      }),
    );
    return NextResponse.json(overview, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return apiErrorResponse(err, 500);
  }
}

export async function POST(request: NextRequest) {
  try {
    const sessionUserId = await requireAuthenticatedUserId();
    const payload = intelligenceActionSchema.parse(await request.json());

    const result = await runWithHouseholdDataset(sessionUserId, () => {
      switch (payload.action) {
        case "respond_recurrence":
          return respondToDetectedRecurrenceService({
            patternId: payload.patternId,
            action: payload.decision,
            sessionUserId,
          });
        case "recommendation_feedback":
          return submitRecommendationFeedbackService({
            recommendationId: payload.recommendationId,
            action: payload.decision,
            reason: payload.reason,
            snoozeDays: payload.snoozeDays,
            sessionUserId,
          });
        case "activate_mission":
          return activateMissionFromRecommendationService({
            recommendationId: payload.recommendationId,
            dueDate: payload.dueDate,
            sessionUserId,
          });
        case "complete_mission":
          return completeFinancialMissionService({
            missionId: payload.missionId,
            sessionUserId,
          });
        case "dismiss_mission":
          return dismissFinancialMissionService({
            missionId: payload.missionId,
            sessionUserId,
          });
        case "verify_savings":
          return runSavingsVerificationService({
            opportunityId: payload.opportunityId,
            missionId: payload.missionId,
            baselinePeriodStart: payload.baselinePeriodStart,
            baselinePeriodEnd: payload.baselinePeriodEnd,
            evaluationPeriodStart: payload.evaluationPeriodStart,
            evaluationPeriodEnd: payload.evaluationPeriodEnd,
            evaluationPeriodComplete: payload.evaluationPeriodComplete,
            evaluationCoverageRatio: payload.evaluationCoverageRatio,
            sessionUserId,
          });
        case "correct_merchant_category":
          return saveMerchantCategoryCorrectionService({
            description: payload.description,
            categoryId: payload.categoryId,
            visibility: payload.visibility,
            sessionUserId,
          });
        case "save_preference":
          return saveFinancialPreferenceService({
            preferenceKey: payload.preferenceKey,
            preferenceValue: payload.preferenceValue,
            visibility: payload.visibility,
            sessionUserId,
          });
        case "delete_preference":
          return deleteFinancialPreferenceService({
            preferenceId: payload.preferenceId,
            sessionUserId,
          });
        case "toggle_category_protection":
          return toggleCategoryProtectionService({
            categoryId: payload.categoryId,
            isProtected: payload.isProtected,
            sessionUserId,
          });
      }
    });

    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    const message = err instanceof Error ? err.message : "";
    if (message.includes("NOT_FOUND")) {
      return apiErrorResponse(err, 404);
    }
    return apiErrorResponse(err, 400);
  }
}

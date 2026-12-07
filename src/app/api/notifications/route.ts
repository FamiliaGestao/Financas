import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { runWithHouseholdDataset } from "@/repositories/request-dataset-context";
import { requireAuthenticatedUserId } from "@/security/session";
import {
  getNotificationsCenterService,
  markNotificationReadService,
  updateNotificationPreferencesService,
} from "@/services/copilot-service";
import { apiErrorResponse } from "../_helpers";

const eventTypeEnum = z.enum([
  "upcoming_due",
  "overdue_obligation",
  "cash_risk",
  "budget_near_limit",
  "card_statement",
  "goal_milestone",
  "mission_due",
  "savings_opportunity",
  "expense_creep",
  "monthly_closure",
]);

const patchSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("mark_read"),
    dedupKey: z.string().min(1),
  }),
  z.object({
    action: z.literal("update_preferences"),
    quietHoursStart: z.number().int().min(0).max(23).optional(),
    quietHoursEnd: z.number().int().min(0).max(23).optional(),
    frequency: z.enum(["immediate", "daily_digest", "weekly_digest"]).optional(),
    minPriority: z.enum(["critical", "high", "medium", "low"]).optional(),
    hideAmountsOnLockScreen: z.boolean().optional(),
    mutedEventTypes: z.array(eventTypeEnum).optional(),
  }),
]);

export async function GET(request: NextRequest) {
  try {
    const sessionUserId = await requireAuthenticatedUserId();
    const url = new URL(request.url);
    const scope = url.searchParams.get("scope") === "personal" ? "personal" : "shared";
    const todayOverride = url.searchParams.get("today") ?? undefined;
    const hourParam = url.searchParams.get("hour");
    const currentHour = hourParam !== null ? Number(hourParam) : undefined;
    const center = await runWithHouseholdDataset(sessionUserId, () =>
      getNotificationsCenterService({
        sessionUserId,
        scope,
        todayOverride,
        currentHour: Number.isFinite(currentHour) ? currentHour : undefined,
      }),
    );
    return NextResponse.json(center, {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const sessionUserId = await requireAuthenticatedUserId();
    const body = patchSchema.parse(await request.json());

    return await runWithHouseholdDataset(sessionUserId, () => {
      if (body.action === "mark_read") {
        return NextResponse.json(
          markNotificationReadService({
            sessionUserId,
            dedupKey: body.dedupKey,
          }),
          { status: 200 },
        );
      }

      const updated = updateNotificationPreferencesService({
        sessionUserId,
        quietHoursStart: body.quietHoursStart,
        quietHoursEnd: body.quietHoursEnd,
        frequency: body.frequency,
        minPriority: body.minPriority,
        hideAmountsOnLockScreen: body.hideAmountsOnLockScreen,
        mutedEventTypes: body.mutedEventTypes,
      });
      return NextResponse.json(updated, { status: 200 });
    });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

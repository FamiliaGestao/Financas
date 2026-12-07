import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { runWithHouseholdDataset } from "@/repositories/request-dataset-context";
import { requireAuthenticatedUserId } from "@/security/session";
import {
  allocateReserveToGoalService,
  computeReversePlanService,
  createGoalService,
  createReserveService,
  toggleGoalStatusService,
} from "@/services/planning-service";
import { apiErrorResponse } from "../_helpers";

const goalsActionSchema = z.object({
  action: z.enum(["create_reserve", "create_goal", "allocate", "reverse_plan"]),
  name: z.string().trim().min(1).optional(),
  balanceInput: z.string().optional(),
  accountId: z.string().optional(),
  targetInput: z.string().optional(),
  plannedMonthlyInput: z.string().optional(),
  deadlineDate: z.string().optional(),
  priority: z.number().int().min(1).max(99).optional(),
  reserveId: z.string().optional(),
  goalId: z.string().optional(),
  amountInput: z.string().optional(),
  alreadyAccumulatedInput: z.string().optional(),
  desiredMonths: z.number().int().min(1).max(600).optional(),
  visibility: z.enum(["shared", "private"]).optional(),
});

const toggleGoalSchema = z.object({
  goalId: z.string().min(1),
  status: z.enum(["active", "paused"]),
});

export async function POST(request: NextRequest) {
  try {
    const sessionUserId = await requireAuthenticatedUserId();
    const body = goalsActionSchema.parse(await request.json());

    return await runWithHouseholdDataset(sessionUserId, () => {
      if (body.action === "create_reserve") {
        return NextResponse.json(
          createReserveService({
            name: body.name ?? "Reserva",
            balanceInput: body.balanceInput ?? "0",
            accountId: body.accountId,
            visibility: body.visibility,
            sessionUserId,
          }),
          { status: 201 },
        );
      }

      if (body.action === "allocate") {
        return NextResponse.json(
          allocateReserveToGoalService({
            reserveId: body.reserveId ?? "",
            goalId: body.goalId ?? "",
            amountInput: body.amountInput ?? "0",
            sessionUserId,
          }),
          { status: 200 },
        );
      }

      if (body.action === "reverse_plan") {
        return NextResponse.json(
          computeReversePlanService({
            goalName: body.name ?? "Objetivo",
            targetInput: body.targetInput ?? "0",
            alreadyAccumulatedInput: body.alreadyAccumulatedInput,
            desiredMonths: body.desiredMonths ?? 12,
            sessionUserId,
          }),
          { status: 200 },
        );
      }

      return NextResponse.json(
        createGoalService({
          name: body.name ?? "Novo Objetivo",
          targetInput: body.targetInput ?? "0",
          plannedMonthlyInput: body.plannedMonthlyInput,
          deadlineDate: body.deadlineDate,
          priority: body.priority,
          visibility: body.visibility,
          sessionUserId,
        }),
        { status: 201 },
      );
    });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const sessionUserId = await requireAuthenticatedUserId();
    const body = toggleGoalSchema.parse(await request.json());
    const result = await runWithHouseholdDataset(sessionUserId, () =>
      toggleGoalStatusService({ ...body, sessionUserId }),
    );
    return NextResponse.json(result);
  } catch (err) {
    return apiErrorResponse(err);
  }
}

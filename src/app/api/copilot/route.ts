import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { runWithHouseholdDataset } from "@/repositories/request-dataset-context";
import { requireAuthenticatedUserId } from "@/security/session";
import {
  applyDraftActionService,
  askCopilotService,
  deleteCopilotConversationService,
  getCopilotOverviewService,
  rejectDraftActionService,
  toggleCopilotMemoryService,
  updateAiQuotaConfigService,
} from "@/services/copilot-service";
import { apiErrorResponse } from "../_helpers";

const postSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("ask"),
    scope: z.enum(["shared", "personal"]).optional(),
    question: z.string().min(1).max(2000),
    conversationId: z.string().nullable().optional(),
    todayOverride: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    stream: z.boolean().optional(),
  }),
  z.object({
    action: z.literal("apply_draft"),
    draftId: z.string().min(1),
    todayOverride: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  }),
  z.object({
    action: z.literal("reject_draft"),
    draftId: z.string().min(1),
  }),
  z.object({
    action: z.literal("delete_conversation"),
    conversationId: z.string().min(1),
  }),
  z.object({
    action: z.literal("toggle_memory"),
    conversationId: z.string().min(1),
    memoryEnabled: z.boolean(),
  }),
  z.object({
    action: z.literal("update_quota"),
    monthlyCallLimit: z.number().int().min(1).max(10000).optional(),
    familyConsentGranted: z.boolean().optional(),
  }),
]);

export async function GET(request: NextRequest) {
  try {
    const sessionUserId = await requireAuthenticatedUserId();
    const url = new URL(request.url);
    const scope = url.searchParams.get("scope") === "personal" ? "personal" : "shared";
    const todayOverride = url.searchParams.get("today") ?? undefined;
    const overview = await runWithHouseholdDataset(sessionUserId, () =>
      getCopilotOverviewService({
        sessionUserId,
        scope,
        todayOverride,
      }),
    );
    return NextResponse.json(overview, {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export async function POST(request: NextRequest) {
  try {
    const sessionUserId = await requireAuthenticatedUserId();
    const body = postSchema.parse(await request.json());

    if (body.action === "ask") {
      const result = await runWithHouseholdDataset(sessionUserId, () =>
        askCopilotService({
          sessionUserId,
          scope: body.scope ?? "shared",
          question: body.question,
          conversationId: body.conversationId ?? null,
          todayOverride: body.todayOverride,
        }),
      );

      if (body.stream) {
        const encoder = new TextEncoder();
        const stream = new ReadableStream({
          start(controller) {
            const chunks = result.reply.content.split(/(?<=\n)/);
            for (const chunk of chunks) {
              controller.enqueue(
                encoder.encode(`event: token\ndata: ${JSON.stringify({ text: chunk })}\n\n`),
              );
            }
            controller.enqueue(
              encoder.encode(`event: done\ndata: ${JSON.stringify(result)}\n\n`),
            );
            controller.close();
          },
        });
        return new NextResponse(stream, {
          status: 200,
          headers: {
            "Content-Type": "text/event-stream; charset=utf-8",
            "Cache-Control": "no-store",
            Connection: "keep-alive",
          },
        });
      }

      return NextResponse.json(result, {
        status: 200,
        headers: { "Cache-Control": "no-store" },
      });
    }

    return await runWithHouseholdDataset(sessionUserId, () => {
      if (body.action === "apply_draft") {
        const res = applyDraftActionService({
          sessionUserId,
          draftId: body.draftId,
          todayOverride: body.todayOverride,
        });
        return NextResponse.json(res, { status: 200 });
      }

      if (body.action === "reject_draft") {
        const res = rejectDraftActionService({
          sessionUserId,
          draftId: body.draftId,
        });
        return NextResponse.json(res, { status: 200 });
      }

      if (body.action === "delete_conversation") {
        const res = deleteCopilotConversationService({
          sessionUserId,
          conversationId: body.conversationId,
        });
        return NextResponse.json(res, { status: 200 });
      }

      if (body.action === "toggle_memory") {
        const res = toggleCopilotMemoryService({
          sessionUserId,
          conversationId: body.conversationId,
          memoryEnabled: body.memoryEnabled,
        });
        return NextResponse.json(res, { status: 200 });
      }

      const res = updateAiQuotaConfigService({
        sessionUserId,
        monthlyCallLimit: body.monthlyCallLimit,
        familyConsentGranted: body.familyConsentGranted,
      });
      return NextResponse.json(res, { status: 200 });
    });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { loadLocalDataset } from "@/repositories/local-store";
import { runWithHouseholdDataset } from "@/repositories/request-dataset-context";
import { resolvePersistenceMode } from "@/repositories/runtime-mode";
import { canManageHouseholdRole } from "@/security/auth";
import { requireAuthenticatedUserId } from "@/security/session";
import { createSupabaseServerClient } from "@/security/supabase/server";
import {
  addHouseholdMemberService,
  resolveDatasetSecurityContext,
  updateHouseholdMemberRoleService,
} from "@/services/financial-service";
import { apiErrorResponse } from "../_helpers";

export const dynamic = "force-dynamic";

const createInviteOrMemberSchema = z.object({
  action: z.enum(["create_invite", "accept_invite"]).optional(),
  displayName: z.string().trim().min(1).optional(),
  role: z.enum(["partner", "member", "viewer"]).optional(),
  email: z.string().trim().email().optional(),
  inviteCode: z.string().trim().min(4).optional(),
});

const updateRoleSchema = z.object({
  memberId: z.string().min(1),
  role: z.enum(["partner", "member", "viewer"]),
  status: z.enum(["active", "revoked"]).default("active"),
});

export async function GET() {
  try {
    const sessionUserId = await requireAuthenticatedUserId();
    const mode = resolvePersistenceMode();
    return await runWithHouseholdDataset(sessionUserId, async () => {
      const dataset = loadLocalDataset();
      let invitations: Array<{
        id: string;
        inviteCode: string;
        displayName: string;
        role: string;
        status: string;
        expiresAt: string;
      }> = [];

      if (mode === "supabase") {
        const supabase = await createSupabaseServerClient();
        const { data } = await supabase
          .from("household_invitations")
          .select("id, invite_code, display_name, role, status, expires_at")
          .eq("household_id", dataset.householdId)
          .order("created_at", { ascending: false });
        invitations = (data ?? []).map((inv) => ({
          id: String(inv.id),
          inviteCode: String(inv.invite_code),
          displayName: String(inv.display_name),
          role: String(inv.role),
          status: String(inv.status),
          expiresAt: String(inv.expires_at),
        }));
      }

      return NextResponse.json(
        {
          householdId: dataset.householdId,
          householdName: dataset.householdName,
          mode,
          members: dataset.members,
          invitations,
        },
        { headers: { "Cache-Control": "no-store" } },
      );
    });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export async function POST(request: NextRequest) {
  try {
    const sessionUserId = await requireAuthenticatedUserId();
    const mode = resolvePersistenceMode();
    const body = createInviteOrMemberSchema.parse(await request.json());

    if (body.action === "accept_invite") {
      if (!body.inviteCode) {
        return NextResponse.json({ error: "Informe o código do convite." }, { status: 400 });
      }
      if (mode !== "supabase") {
        return NextResponse.json(
          { error: "Aceite de convite por código está disponível no modo remoto Supabase." },
          { status: 400 },
        );
      }
      const supabase = await createSupabaseServerClient();
      const { data: acceptedHh, error } = await supabase.rpc("vita_accept_household_invite", {
        p_invite_code: body.inviteCode,
        p_display_name: body.displayName ?? null,
      });
      if (error) {
        return NextResponse.json({ error: error.message }, { status: 400 });
      }
      return NextResponse.json({ ok: true, householdId: String(acceptedHh) }, { status: 200 });
    }

    const displayName = body.displayName?.trim();
    if (!displayName) {
      return NextResponse.json({ error: "Informe o nome do integrante." }, { status: 400 });
    }
    const role = body.role ?? "partner";

    return await runWithHouseholdDataset(sessionUserId, async () => {
      if (mode === "supabase") {
        if (!body.email) return NextResponse.json({ error: "Informe o e-mail autorizado do integrante." }, { status: 400 });
        const dataset = loadLocalDataset();
        const ctx = resolveDatasetSecurityContext(dataset, sessionUserId);
        if (!canManageHouseholdRole(ctx.role)) {
          return NextResponse.json(
            { error: "AUTH_FORBIDDEN: somente owner ou partner pode gerar convites." },
            { status: 403 },
          );
        }

        const inviteCode = `VITA-${crypto.randomBytes(5).toString("hex").toUpperCase()}`;
        const supabase = await createSupabaseServerClient();
        const { data, error } = await supabase
          .from("household_invitations")
          .insert({
            household_id: dataset.householdId,
            invite_code: inviteCode,
            email: body.email?.toLowerCase(),
            display_name: displayName,
            role,
            invited_by: sessionUserId,
          })
          .select("id, invite_code, display_name, role, status, expires_at")
          .single();

        if (error) {
          return NextResponse.json({ error: error.message }, { status: 400 });
        }

        return NextResponse.json(
          {
            inviteId: String(data.id),
            inviteCode: String(data.invite_code),
            displayName: String(data.display_name),
            role: String(data.role),
            mode: "supabase",
          },
          { status: 201 },
        );
      }

      const result = addHouseholdMemberService({ displayName, role, sessionUserId });
      return NextResponse.json({ ...result, mode: "local" }, { status: 201 });
    });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const sessionUserId = await requireAuthenticatedUserId();
    const mode = resolvePersistenceMode();
    const body = updateRoleSchema.parse(await request.json());

    return await runWithHouseholdDataset(sessionUserId, async () => {
      const dataset = loadLocalDataset();
      if (mode === "supabase") {
        const supabase = await createSupabaseServerClient();
        const { error } = await supabase.rpc("vita_update_member_role", {
          p_household_id: dataset.householdId,
          p_member_id: body.memberId,
          p_role: body.role,
          p_status: body.status,
        });
        if (error) {
          return NextResponse.json({ error: error.message }, { status: 400 });
        }
        return NextResponse.json({ ok: true, memberId: body.memberId, role: body.role, status: body.status });
      }

      const result = updateHouseholdMemberRoleService({
        memberId: body.memberId,
        role: body.role,
        status: body.status,
        sessionUserId,
      });
      return NextResponse.json(result, { status: 200 });
    });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { loadLocalDataset } from "@/repositories/local-store";
import { runWithHouseholdDataset } from "@/repositories/request-dataset-context";
import {
  assertLocalDevAuthAllowed,
  isLocalDevAuthAllowed,
  PersistenceConfigurationError,
  resolvePersistenceMode,
} from "@/repositories/runtime-mode";
import { LOCAL_SESSION_COOKIE, LOGGED_OUT_SENTINEL, resolveRequestSession } from "@/security/session";
import { createSupabaseServerClient } from "@/security/supabase/server";

const loginSchema = z.object({
  userId: z.string().min(1),
});

export async function GET() {
  try {
    const session = await resolveRequestSession();
    const devAuthEnabled = isLocalDevAuthAllowed();
    const dataset =
      session.mode === "local"
        ? loadLocalDataset()
        : session.userId
          ? await runWithHouseholdDataset(session.userId, () => loadLocalDataset())
          : null;
    const member =
      session.userId && dataset
        ? dataset.members.find((m) => m.userId === session.userId) ?? null
        : null;

    return NextResponse.json(
      {
        authenticated: session.authenticated,
        userId: session.userId,
        mode: session.mode,
        devAuthEnabled,
        member,
        availableMembers: devAuthEnabled && dataset ? dataset.members : [],
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Erro ao consultar sessão." },
      { status: 500 },
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    assertLocalDevAuthAllowed();
    const mode = resolvePersistenceMode();
    if (mode === "supabase") {
      return NextResponse.json(
        { error: "Utilize o fluxo OAuth/Auth do Supabase em ambiente remoto." },
        { status: 403 },
      );
    }

    const body = loginSchema.parse(await request.json());
    const dataset = loadLocalDataset();
    const member = dataset.members.find((m) => m.userId === body.userId);
    if (!member) {
      return NextResponse.json({ error: "Integrante não encontrado nesta família." }, { status: 404 });
    }
    if (member.status === "revoked") {
      return NextResponse.json(
        { error: "AUTH_REVOKED: acesso deste integrante foi revogado." },
        { status: 403 },
      );
    }

    const res = NextResponse.json({ ok: true, userId: member.userId, role: member.role });
    res.cookies.set(LOCAL_SESSION_COOKIE, member.userId, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
    });
    return res;
  } catch (err) {
    if (err instanceof PersistenceConfigurationError && err.code === "LOCAL_DEV_AUTH_FORBIDDEN") {
      return NextResponse.json({ error: err.message, code: err.code }, { status: 403 });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Falha na autenticação." },
      { status: 400 },
    );
  }
}

export async function DELETE() {
  const mode = resolvePersistenceMode();
  if (mode === "supabase") {
    const supabase = await createSupabaseServerClient();
    await supabase.auth.signOut();
    return NextResponse.json({ ok: true, authenticated: false });
  }
  const res = NextResponse.json({ ok: true, authenticated: false });
  res.cookies.set(LOCAL_SESSION_COOKIE, LOGGED_OUT_SENTINEL, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
  });
  return res;
}

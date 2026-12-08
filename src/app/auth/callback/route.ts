import type { EmailOtpType } from "@supabase/supabase-js";
import { NextRequest, NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/security/supabase/server";

function sanitizeInternalNext(raw: string | null): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//")) {
    return "/";
  }
  return raw;
}

export async function GET(request: NextRequest) {
  const url = request.nextUrl;
  const code = url.searchParams.get("code");
  const tokenHash = url.searchParams.get("token_hash");
  const type = url.searchParams.get("type") as EmailOtpType | null;
  const rawNext = url.searchParams.get("next");
  const nextPath =
    type === "recovery" ? "/login?mode=recovery" : sanitizeInternalNext(rawNext);

  try {
    const supabase = await createSupabaseServerClient();

    if (code) {
      const { error } = await supabase.auth.exchangeCodeForSession(code);
      if (error) {
        return NextResponse.redirect(
          new URL("/login?error=auth_callback_failed", url.origin),
        );
      }
      return NextResponse.redirect(new URL(nextPath, url.origin));
    }

    if (tokenHash && type) {
      const { error } = await supabase.auth.verifyOtp({
        token_hash: tokenHash,
        type,
      });
      if (error) {
        return NextResponse.redirect(
          new URL("/login?error=auth_callback_failed", url.origin),
        );
      }
      return NextResponse.redirect(new URL(nextPath, url.origin));
    }
  } catch {
    return NextResponse.redirect(
      new URL("/login?error=auth_callback_failed", url.origin),
    );
  }

  return NextResponse.redirect(
    new URL("/login?error=auth_callback_failed", url.origin),
  );
}

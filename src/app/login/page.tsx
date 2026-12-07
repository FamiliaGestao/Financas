import { LoginClient } from "@/features/auth/LoginClient";
import { loadLocalDataset } from "@/repositories/local-store";
import { isLocalDevAuthAllowed } from "@/repositories/runtime-mode";
import { resolveRequestSession } from "@/security/session";

export const dynamic = "force-dynamic";

export default async function LoginPage() {
  const session = await resolveRequestSession();
  const members =
    session.mode === "local" && isLocalDevAuthAllowed() ? loadLocalDataset().members : [];
  return (
    <LoginClient
      authenticated={session.authenticated}
      currentUserId={session.userId}
      mode={session.mode}
      members={members}
    />
  );
}

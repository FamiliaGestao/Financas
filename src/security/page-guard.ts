import { redirect } from "next/navigation";
import { resolveRequestSession } from "./session";

export async function requirePageSessionUserId(): Promise<string> {
  const session = await resolveRequestSession();
  if (!session.authenticated || !session.userId) {
    redirect("/login");
  }
  return session.userId;
}

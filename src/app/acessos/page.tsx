import { requirePageSessionUserId } from "@/security/page-guard";
import { AccessClient } from "@/features/acessos/AccessClient";
export const dynamic = "force-dynamic";
export default async function AccessPage(){
  await requirePageSessionUserId();
  return <AccessClient />;
}

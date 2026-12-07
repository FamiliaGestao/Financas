import { ImportacaoClient } from "@/features/importacao/ImportacaoClient";
import { requirePageSessionUserId } from "@/security/page-guard";
import { getPlanningOverview } from "@/services/planning-service";

export const dynamic = "force-dynamic";

export default async function ImportacaoPage() {
  const userId = await requirePageSessionUserId();
  return <ImportacaoClient initialData={getPlanningOverview({ sessionUserId: userId })} />;
}

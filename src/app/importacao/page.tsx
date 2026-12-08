import { ImportacaoClient } from "@/features/importacao/ImportacaoClient";
import { runWithHouseholdDataset } from "@/repositories/request-dataset-context";
import { requirePageSessionUserId } from "@/security/page-guard";
import { getPlanningOverview } from "@/services/planning-service";

export const dynamic = "force-dynamic";

export default async function ImportacaoPage() {
  const userId = await requirePageSessionUserId();
  const initialData = await runWithHouseholdDataset(userId, () =>
    getPlanningOverview({ sessionUserId: userId }),
  );
  return <ImportacaoClient initialData={initialData} />;
}

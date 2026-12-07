import { PlanejamentoClient } from "@/features/planejamento/PlanejamentoClient";
import { runWithHouseholdDataset } from "@/repositories/request-dataset-context";
import { requirePageSessionUserId } from "@/security/page-guard";
import { getPlanningOverview } from "@/services/planning-service";

export const dynamic = "force-dynamic";

export default async function PlanejamentoPage() {
  const userId = await requirePageSessionUserId();
  const initialData = await runWithHouseholdDataset(userId, () =>
    getPlanningOverview({ sessionUserId: userId }),
  );
  return <PlanejamentoClient initialData={initialData} />;
}

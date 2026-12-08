import { ObjetivosClient } from "@/features/objetivos/ObjetivosClient";
import { runWithHouseholdDataset } from "@/repositories/request-dataset-context";
import { requirePageSessionUserId } from "@/security/page-guard";
import { getPlanningOverview } from "@/services/planning-service";

export const dynamic = "force-dynamic";

export default async function ObjetivosPage() {
  const userId = await requirePageSessionUserId();
  const initialData = await runWithHouseholdDataset(userId, () =>
    getPlanningOverview({ sessionUserId: userId }),
  );
  return <ObjetivosClient initialData={initialData} />;
}

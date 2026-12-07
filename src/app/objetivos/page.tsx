import { ObjetivosClient } from "@/features/objetivos/ObjetivosClient";
import { requirePageSessionUserId } from "@/security/page-guard";
import { getPlanningOverview } from "@/services/planning-service";

export const dynamic = "force-dynamic";

export default async function ObjetivosPage() {
  const userId = await requirePageSessionUserId();
  return <ObjetivosClient initialData={getPlanningOverview({ sessionUserId: userId })} />;
}

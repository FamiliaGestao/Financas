import { FamiliaClient } from "@/features/familia/FamiliaClient";
import { requirePageSessionUserId } from "@/security/page-guard";
import { getSerializedDashboard } from "@/services/financial-service";

export const dynamic = "force-dynamic";

export default async function FamiliaPage() {
  const userId = await requirePageSessionUserId();
  return <FamiliaClient initialData={getSerializedDashboard(undefined, userId)} />;
}

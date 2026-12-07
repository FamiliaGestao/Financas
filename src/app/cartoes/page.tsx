import { CartoesClient } from "@/features/cartoes/CartoesClient";
import { requirePageSessionUserId } from "@/security/page-guard";
import { getSerializedDashboard } from "@/services/financial-service";

export const dynamic = "force-dynamic";

export default async function CartoesPage() {
  const userId = await requirePageSessionUserId();
  return <CartoesClient initialData={getSerializedDashboard(undefined, userId)} />;
}

import { CartoesClient } from "@/features/cartoes/CartoesClient";
import { getSerializedDashboard } from "@/services/financial-service";

export const dynamic = "force-dynamic";

export default function CartoesPage() {
  return <CartoesClient initialData={getSerializedDashboard()} />;
}

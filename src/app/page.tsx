import { VitaDashboardClient } from "@/components/VitaDashboardClient";
import { getSerializedDashboard } from "@/services/financial-service";

export const dynamic = "force-dynamic";

export default function HomePage() {
  const initialData = getSerializedDashboard();
  return <VitaDashboardClient initialData={initialData} />;
}

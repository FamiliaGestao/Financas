import { ContasClient } from "@/features/contas/ContasClient";
import { getSerializedDashboard } from "@/services/financial-service";

export const dynamic = "force-dynamic";

export default function ContasPage() {
  return <ContasClient initialData={getSerializedDashboard()} />;
}

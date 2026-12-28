import { Suspense } from "react";
import { LoadingState } from "@/src/components/factory/patterns";
import { ProductionPendingPackingWorkspace } from "@/src/features/production_pending_packing/production_pending_packing_workspace";
import { requireAuthenticatedFactoryModule } from "@/src/server/auth/server-auth";

async function Content() {
  await requireAuthenticatedFactoryModule("production_pending_packing");
  return <ProductionPendingPackingWorkspace />;
}

export default function Page() {
  return <Suspense fallback={<LoadingState />}><Content /></Suspense>;
}

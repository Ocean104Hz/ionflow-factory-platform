import { Suspense } from "react";
import { LoadingState } from "@/src/components/factory/patterns";
import { EffervescentMaterialLedgerWorkspace } from "@/src/features/effervescent_material_ledger/effervescent_material_ledger_workspace";
import { requireAuthenticatedFactoryModule } from "@/src/server/auth/server-auth";

async function AuthenticatedRouteContent() {
  await requireAuthenticatedFactoryModule("effervescent_material_ledger");
  return <EffervescentMaterialLedgerWorkspace />;
}

export default function Page() {
  return (
    <Suspense fallback={<LoadingState />}>
      <AuthenticatedRouteContent />
    </Suspense>
  );
}

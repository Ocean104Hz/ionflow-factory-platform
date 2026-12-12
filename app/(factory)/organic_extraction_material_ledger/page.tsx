import { Suspense } from "react";
import { LoadingState } from "@/src/components/factory/patterns";
import { OrganicExtractionMaterialLedgerWorkspace } from "@/src/features/organic_extraction_material_ledger/organic_extraction_material_ledger_workspace";
import { requireAuthenticatedFactoryModule } from "@/src/server/auth/server-auth";
import { extractionMaterials } from "@/src/server/organic-documents";

async function AuthenticatedRouteContent() {
  const user = await requireAuthenticatedFactoryModule("organic_extraction_material_ledger");
  return <OrganicExtractionMaterialLedgerWorkspace materials={await extractionMaterials(user)} />;
}

export default function Page() {
  return (
    <Suspense fallback={<LoadingState />}>
      <AuthenticatedRouteContent />
    </Suspense>
  );
}

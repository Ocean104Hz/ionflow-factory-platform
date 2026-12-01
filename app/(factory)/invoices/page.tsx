import { Suspense } from "react";
import { LoadingState } from "@/src/components/factory/patterns";
import { FoliarDocumentList } from "@/src/features/documents/foliar-document-list";
import { requireAuthenticatedFactoryModule } from "@/src/server/auth/server-auth";
async function AuthenticatedRouteContent() {
  await requireAuthenticatedFactoryModule("invoices");
  return <FoliarDocumentList kind="INVOICE" />;
}

export default function Page() {
  return (
    <Suspense fallback={<LoadingState />}>
      <AuthenticatedRouteContent />
    </Suspense>
  );
}

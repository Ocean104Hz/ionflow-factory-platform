import { Suspense } from "react";
import { LoadingState } from "@/src/components/factory/patterns";
import { FoliarDocumentDetail } from "@/src/features/documents/foliar-document-detail";
import { requireAuthenticatedFactoryModule } from "@/src/server/auth/server-auth";

async function AuthenticatedRouteContent({ params }: { params: Promise<{ invoiceId: string }> }) {
  await requireAuthenticatedFactoryModule("invoices");
  return <FoliarDocumentDetail id={(await params).invoiceId} kind="INVOICE" />;
}

export default function Page(props: Parameters<typeof AuthenticatedRouteContent>[0]) {
  return (
    <Suspense fallback={<LoadingState />}>
      <AuthenticatedRouteContent {...props} />
    </Suspense>
  );
}

import { Suspense } from "react";
import { LoadingState } from "@/src/components/factory/patterns";
import { FoliarDocumentDetail } from "@/src/features/documents/foliar-document-detail";
import { requireAuthenticatedFactoryModule } from "@/src/server/auth/server-auth";

async function AuthenticatedRouteContent({ params }: { params: Promise<{ deliveryOrderId: string }> }) {
  await requireAuthenticatedFactoryModule("delivery_orders");
  return <FoliarDocumentDetail id={(await params).deliveryOrderId} kind="DELIVERY_ORDER" />;
}

export default function Page(props: Parameters<typeof AuthenticatedRouteContent>[0]) {
  return (
    <Suspense fallback={<LoadingState />}>
      <AuthenticatedRouteContent {...props} />
    </Suspense>
  );
}

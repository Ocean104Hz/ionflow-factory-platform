import { Suspense } from "react";
import { LoadingState } from "@/src/components/factory/patterns";
import { PurchaseOrdersWorkspace } from "@/src/features/purchase-orders/po-workspace";
import { requireAuthenticatedFactoryModule } from "@/src/server/auth/server-auth";
async function AuthenticatedRouteContent({ searchParams }: { searchParams: Promise<{ pr?: string }> }) {
  await requireAuthenticatedFactoryModule("purchase_orders");
  const params = await searchParams;
  return <PurchaseOrdersWorkspace key={params.pr ?? ""} initialPr={typeof params.pr === "string" ? params.pr : ""} />;
}

export default function Page(props: Parameters<typeof AuthenticatedRouteContent>[0]) {
  return (
    <Suspense fallback={<LoadingState />}>
      <AuthenticatedRouteContent {...props} />
    </Suspense>
  );
}

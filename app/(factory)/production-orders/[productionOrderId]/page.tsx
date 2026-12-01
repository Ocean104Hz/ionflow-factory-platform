import { Suspense } from "react";
import { LoadingState } from "@/src/components/factory/patterns";
import { ProductionOrderDetail } from "@/src/features/production-orders/production-order-detail";
async function AuthenticatedRouteContent({
  params,
}: {
  params: Promise<{ productionOrderId: string }>;
}) {
  const { productionOrderId } = await params;
  return (
    <ProductionOrderDetail key={productionOrderId} id={productionOrderId} />
  );
}

export default function Page(props: Parameters<typeof AuthenticatedRouteContent>[0]) {
  return (
    <Suspense fallback={<LoadingState />}>
      <AuthenticatedRouteContent {...props} />
    </Suspense>
  );
}

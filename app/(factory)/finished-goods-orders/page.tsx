import { Suspense } from "react";
import { LoadingState } from "@/src/components/factory/patterns";
import { FinishedGoodsOrderWorkspace } from "@/src/features/finished-goods-orders/finished-goods-order-workspace";
import { requireAuthenticatedFactoryModule } from "@/src/server/auth/server-auth";

async function Content() {
  await requireAuthenticatedFactoryModule("finished_goods_orders");
  return <FinishedGoodsOrderWorkspace />;
}

export default function Page() {
  return (
    <Suspense fallback={<LoadingState />}>
      <Content />
    </Suspense>
  );
}

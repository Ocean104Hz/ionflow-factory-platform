import { Suspense } from "react";
import { ProductionReceiptV1Workspace } from "@/src/features/production-receipts-v1/production-receipt-v1-workspace";
import { requireAuthenticatedFactoryModule } from "@/src/server/auth/server-auth";

async function ProductionReceiptV1Content() {
  await requireAuthenticatedFactoryModule("production_receipts_v1");

  return <ProductionReceiptV1Workspace />;
}

export default function Page() {
  return (
    <Suspense fallback={null}>
      <ProductionReceiptV1Content />
    </Suspense>
  );
}
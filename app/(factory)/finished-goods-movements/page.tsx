import { Suspense } from "react";
import { LoadingState } from "@/src/components/factory/patterns";
import { MovementReportWorkspace } from "@/src/features/finished-goods-movements/movement-report-workspace";
import { requireAuthenticatedFactoryModule } from "@/src/server/auth/server-auth";

async function Content() {
  await requireAuthenticatedFactoryModule("finished_goods_movements");
  return <MovementReportWorkspace />;
}

export default function Page() {
  return <Suspense fallback={<LoadingState />}><Content /></Suspense>;
}

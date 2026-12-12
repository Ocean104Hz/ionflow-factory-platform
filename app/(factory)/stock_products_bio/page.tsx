import { StockProductsBioPreview } from "@/src/features/stock_products_bio/stock_products_bio_preview";
import { MODULE_KEY } from "@/src/features/stock_products_bio/stock_products_bio_domain";
import { todayInBangkok } from "@/src/lib/date/thai-date";
import { requireAuthenticatedFactoryModule } from "@/src/server/auth/server-auth";

// Authorization reads the current request; do not require instant prerendering.
export const instant = false;

export default async function Page() {
  await requireAuthenticatedFactoryModule(MODULE_KEY);
  return <StockProductsBioPreview initialPeriod={todayInBangkok().slice(0, 7)} />;
}

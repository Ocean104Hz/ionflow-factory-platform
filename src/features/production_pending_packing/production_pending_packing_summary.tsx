
import type { FC } from "react";

import type {
  ProductionPendingPackingRow,
} from "./production_pending_packing_domain";

/**
 * Production Pending Packing: UI only.
 * Summary cards are intentionally not displayed.
 * No stock balances are calculated by this component.
 */

export interface ProductionPendingPackingSummaryProps {
  rows: readonly ProductionPendingPackingRow[];
}

export const ProductionPendingPackingSummary: FC<
  ProductionPendingPackingSummaryProps
> = () => (
  <section
    aria-label="สรุปสินค้ารอบรรจุ"
    className="min-w-0 space-y-4"
  >
    <p className="text-xs leading-relaxed text-muted-foreground">
      ข้อมูลที่แสดงเป็นข้อมูลหน้าบ้าน ยังไม่เชื่อมต่อฐานข้อมูล
      ไม่มีการปรับยอดคงเหลืออัตโนมัติ และช่องว่างไม่ถือเป็นศูนย์
    </p>
  </section>
);

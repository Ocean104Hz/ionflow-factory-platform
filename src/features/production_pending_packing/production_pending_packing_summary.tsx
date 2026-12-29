
import type { FC } from "react";

import type {
  ProductionPendingPackingRow,
} from "./production_pending_packing_domain";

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
      ข้อมูลแสดงยอดรับเข้า ยอดจ่ายสะสม และยอดคงเหลือ
      ตามใบสั่งผลิตในงวดที่เลือก
      โดยยอดคงเหลือคำนวณจากยอดรับเข้าหักยอดจ่ายและยอดโอนทั้งหมด
    </p>
  </section>
);

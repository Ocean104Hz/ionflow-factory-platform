// API contract only. The existing workspace is intentionally unchanged in phase 1.
// pendingItemId: the row was picked from production_pending_packing, so saving also moves that balance:
// เพื่อสต็อก adds to it, any other reason cuts it.
export type FinishedGoodsItem = { id: number; code: string; name: string; quantity: string; unit: string; note: string; pendingItemId?: string };
export type FinishedGoodsSigner = { name: string; date: string };
export type FinishedGoodsOrderDraft = {
  location: string; date: string; documentNumber: string;
  stock: boolean; order: boolean; other: boolean; otherReason: string;
  items: FinishedGoodsItem[]; responsible: FinishedGoodsSigner; approver: FinishedGoodsSigner;
};
// Each row moves one stock page: a pending-packing row moves /stock_products (productPostings),
// a row picked from /stock_products_bio moves that page (stockPostings).
// stock (เพื่อสต็อก) adds via received_in; order (มีออเดอร์) subtracts via issued_customer.
// added: the page did not list the product, so saving added it with no opening balance.
export type FinishedGoodsStockPosting = { code: string; period: string; day: number; field: "received_in" | "issued_customer"; quantity: string; documentId: string; remainingBefore: string; remainingAfter: string; added?: true };
// lineId is the /stock_products sheet line that was changed.
export type FinishedGoodsProductPosting = { code: string; lineId: string; period: string; date: string; field: "received_in" | "issued_customer"; quantity: string; remainingBefore: string; remainingAfter: string; added?: true };
export type FinishedGoodsOrder = Omit<FinishedGoodsOrderDraft, "order"> & {
  order?: boolean; id: string; locationName: string; unitNames: Record<string, string>; reason: string; createdAt: string;
  stockPostings?: FinishedGoodsStockPosting[];
  productPostings?: FinishedGoodsProductPosting[];
};

export const FINISHED_GOODS_FIELD_LABEL = { received_in: "รับเข้า", issued_customer: "จ่ายลูกค้า" } as const;

/** Products the user still has to complete on a stock page after saving: added without an opening balance, or below zero. */
export function finishedGoodsStockWarnings(order: Pick<FinishedGoodsOrder, "stockPostings" | "productPostings">): string[] {
  const pages = [["สต็อกสินค้า", order.productPostings], ["สต็อกสินค้า BIO", order.stockPostings]] as const;
  return pages.flatMap(([page, postings]) => {
    // A code can appear on several rows; its last posting holds the final balance.
    const last = new Map<string, { remaining: string; added: boolean }>();
    for (const posting of postings ?? []) last.set(posting.code, { remaining: posting.remainingAfter, added: Boolean(posting.added || last.get(posting.code)?.added) });
    return [...last].filter(([, entry]) => entry.added || entry.remaining.startsWith("-"))
      .map(([code, entry]) => `${page}: ${code} ${entry.added ? "ไม่มีในหน้านี้ ระบบเพิ่มให้แล้ว" : "ยอดติดลบ"} (คงเหลือ ${entry.remaining})`);
  });
}

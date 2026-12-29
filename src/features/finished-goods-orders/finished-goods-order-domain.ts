// API contract only. The existing workspace is intentionally unchanged in phase 1.
// pendingItemId: the row was picked from production_pending_packing and is cut there, not in stock_products_bio.
export type FinishedGoodsItem = { id: number; code: string; name: string; quantity: string; unit: string; note: string; pendingItemId?: string };
export type FinishedGoodsSigner = { name: string; date: string };
export type FinishedGoodsOrderDraft = {
  location: string; date: string; documentNumber: string;
  stock: boolean; order: boolean; other: boolean; otherReason: string;
  items: FinishedGoodsItem[]; responsible: FinishedGoodsSigner; approver: FinishedGoodsSigner;
};
// stock (เพื่อสต็อก) adds to stock_products_bio received_in; order (มีออเดอร์) subtracts via issued_customer.
export type FinishedGoodsStockPosting = { code: string; period: string; day: number; field: "received_in" | "issued_customer"; quantity: string; documentId: string; remainingBefore: string; remainingAfter: string };
export type FinishedGoodsOrder = Omit<FinishedGoodsOrderDraft, "order"> & {
  order?: boolean; id: string; locationName: string; unitNames: Record<string, string>; reason: string; createdAt: string;
  stockPostings?: FinishedGoodsStockPosting[];
};

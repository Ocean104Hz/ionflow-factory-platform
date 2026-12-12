// API contract only. The existing workspace is intentionally unchanged in phase 1.
export type FinishedGoodsItem = { id: number; code: string; name: string; quantity: string; unit: string; note: string };
export type FinishedGoodsSigner = { name: string; date: string };
export type FinishedGoodsOrderDraft = {
  location: string; date: string; documentNumber: string;
  stock: boolean; other: boolean; otherReason: string;
  items: FinishedGoodsItem[]; responsible: FinishedGoodsSigner; approver: FinishedGoodsSigner;
};
export type FinishedGoodsOrder = FinishedGoodsOrderDraft & {
  id: string; locationName: string; unitNames: Record<string, string>; reason: string; createdAt: string;
};

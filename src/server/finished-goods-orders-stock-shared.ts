import type { PoolClient } from "pg";
import type { FinishedGoodsItem, FinishedGoodsOrder } from "../features/finished-goods-orders/finished-goods-order-domain.ts";

/** A stock page cannot take the order's quantities; the whole save is rolled back. */
export class FinishedGoodsStockError extends Error {}

export type StockOrder = Pick<FinishedGoodsOrder, "documentNumber" | "date" | "stock" | "order" | "items" | "unitNames">;
export type StockField = "received_in" | "issued_customer";

/** เพื่อสต็อก receives, มีออเดอร์ issues to the customer, อื่น ๆ alone moves neither stock page. */
export const stockField = (order: Pick<StockOrder, "stock" | "order">): StockField | null => (order.stock ? "received_in" : order.order ? "issued_customer" : null);

/** Each row moves one page: rows picked from pending packing go to /stock_products, the others stay on /stock_products_bio. */
export const rowsFor = <T extends { items: FinishedGoodsItem[] }>(page: "product" | "bio", order: T): T => ({ ...order, items: order.items.filter(item => Boolean(item.pendingItemId) === (page === "product")) });

const signature = (order: Pick<StockOrder, "stock" | "order" | "items">) =>
  JSON.stringify([stockField(order), order.items.map(item => [item.code, item.pendingItemId ?? "", Number(item.quantity), item.unit])]);
/** An edit that leaves the reason and the quantities alone must not move any stock. */
export const sameStockEffect = (left: Pick<StockOrder, "stock" | "order" | "items">, right: Pick<StockOrder, "stock" | "order" | "items">) => signature(left) === signature(right);

export const sameText = (left: string, right: string) => {
  const norm = (value: string) => value.normalize("NFC").replace(/[\s.]+/g, "").toLowerCase();
  return norm(left) === norm(right);
};
export const codeKey = (code: string) => code.trim().toUpperCase();

const ADDED = "เพิ่มอัตโนมัติจากใบสั่งผลิตสินค้าสำเร็จรูป";
export const addedRemark = (order: StockOrder) => `${ADDED} ${order.documentNumber}`;

/**
 * Stock may not fall below zero, except for a product this module added that still has no opening balance (ยอด):
 * it stays negative until someone enters the balance on the stock page.
 */
export function assertBalance(page: string, code: string, before: string, after: string, row: { remark: string; opening: string }): void {
  if (!after.startsWith("-") || Number(after) >= Number(before.replaceAll(",", "") || 0)) return;
  if (row.remark.startsWith(ADDED) && ["", "-"].includes(row.opening.trim())) return;
  throw new FinishedGoodsStockError(`${page} รหัส ${code} คงเหลือไม่พอ (เดิม ${before || "0"} หลังบันทึกจะเป็น ${after})`);
}

export type StockLookup = { codes(item: FinishedGoodsItem): string[]; checkUnit(page: string, item: FinishedGoodsItem, stockUnit: string): void };

/** The codes an order row may be listed under (a pending-packing item has an old and a new one) and the names of its unit. */
export async function readStockLookup(client: PoolClient, order: StockOrder): Promise<StockLookup> {
  const pendingIds = order.items.flatMap(item => item.pendingItemId ?? []);
  // An order of BIO products only has nothing to look up, and must save even where the pending-packing table does not exist.
  const { rows: pending } = pendingIds.length === 0 ? { rows: [] } : await client.query<{ id: string; code_new: string | null; code_old: string | null }>(
    "SELECT id::text AS id, code_new, code_old FROM foliar_fertilizer.production_pending_packing_items WHERE id=ANY($1::uuid[])",
    [pendingIds],
  );
  const { rows: units } = await client.query<{ id: string; aliases: unknown }>(
    "SELECT id, payload->'aliases' AS aliases FROM foliar_fertilizer.settings_masters WHERE kind='units' AND id=ANY($1::text[])",
    [[...new Set(order.items.map(item => item.unit))]],
  );
  return {
    codes(item) {
      const known = pending.find(row => row.id === item.pendingItemId);
      return [...new Set([item.code, known?.code_new ?? "", known?.code_old ?? ""].map(codeKey).filter(Boolean))];
    },
    checkUnit(page, item, stockUnit) {
      const aliases = units.find(row => row.id === item.unit)?.aliases;
      const name = order.unitNames[item.unit] ?? "";
      const names = [name, ...(Array.isArray(aliases) ? aliases.filter(value => typeof value === "string") : [])];
      if (stockUnit.trim() && !names.some(value => sameText(value, stockUnit)))
        throw new FinishedGoodsStockError(`${page} รหัส ${item.code} ใช้หน่วย ${stockUnit.trim()} แต่เอกสารใช้หน่วย ${name} จึงบันทึกยอดไม่ได้`);
    },
  };
}

/** Codes may repeat on a stock page; the product name then decides. */
export function pickRow<T>(page: string, item: FinishedGoodsItem, rows: readonly T[], name: (row: T) => string): T {
  const matches = rows.length > 1 ? rows.filter(row => sameText(name(row), item.name)) : rows;
  if (matches.length !== 1) throw new FinishedGoodsStockError(`${page} รหัส ${item.code} มีหลายรายการ จึงระบุไม่ได้ว่าต้องบันทึกรายการไหน`);
  return matches[0];
}
export const replacedError = (page: string, code: string) => new FinishedGoodsStockError(`${page} รหัส ${code} ถูกนำเข้าใหม่หรือถูกลบหลังบันทึกเอกสารนี้ จึงแก้ไขจำนวนไม่ได้`);

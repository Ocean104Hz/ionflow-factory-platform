import "server-only";
import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import type { StockWriteQueries } from "../../app/api/stock/_lib/stock-write-database.ts";
import type { FinishedGoodsItem } from "../features/finished-goods-orders/finished-goods-order-domain.ts";
import {
  cancelPendingPackingSource,
  PendingPackingError,
  savePendingPackingMovement,
  type PendingPackingItem,
} from "./production-pending-packing.ts";

const SOURCE_TYPE = "FINISHED_GOODS_ORDER";

// Read-only list of active pending-packing products (production_pending_packing) with their balance as of a date.
// The balance follows readPendingPackingBalance: confirmed movements only, opening and received add, the rest subtract.
export async function readPendingPackingMaterials(db: StockWriteQueries, asOfDate: string) {
  const rows = await db.query(
    `SELECT i.id::text AS id, COALESCE(i.code_new, i.code_old) AS code, i.name, i.unit,
       trim_scale(COALESCE(SUM(CASE WHEN m.movement_type IN ('OPENING_BALANCE','RECEIVED') THEN m.quantity ELSE -m.quantity END), 0))::text AS remaining
     FROM foliar_fertilizer.production_pending_packing_items i
     LEFT JOIN foliar_fertilizer.production_pending_packing_movements m
       ON m.item_id = i.id AND m.status = 'CONFIRMED' AND m.movement_date <= $1::date
     WHERE i.is_active
     GROUP BY i.id, i.code_new, i.code_old, i.name, i.unit
     ORDER BY COALESCE(i.code_new, i.code_old), i.code_old`,
    [asOfDate],
  );
  return rows.map(row => ({
    id: `pending-${String(row.id)}`, pendingItemId: String(row.id), source: "pending" as const, period: "",
    code: String(row.code), name: String(row.name), unit: String(row.unit), remaining: String(row.remaining),
  }));
}

type Order = { id: string; documentNumber: string; date: string; items: readonly FinishedGoodsItem[]; unitNames: Record<string, string> };
type Pending = FinishedGoodsItem & { pendingItemId: string };

const pendingRows = (items: readonly FinishedGoodsItem[]) => items.filter((item): item is Pending => Boolean(item.pendingItemId));
const sameText = (left: string, right: string) => {
  const norm = (value: string) => value.normalize("NFC").replace(/[\s.]+/g, "").toLowerCase();
  return norm(left) === norm(right);
};
const signature = (items: readonly FinishedGoodsItem[]) => JSON.stringify(pendingRows(items).map(item => [item.pendingItemId, Number(item.quantity), item.unit]));

/**
 * Cuts the order's pending-packing rows as USED_FOR_PACKAGING. The caller owns the transaction.
 * Editing cancels the earlier movements and writes new lines, because a cancelled line may never be revived.
 * An edit that leaves these rows unchanged writes nothing.
 */
export async function postFinishedGoodsToPendingPacking(client: PoolClient, actorId: string, order: Order, previousItems?: readonly FinishedGoodsItem[]): Promise<void> {
  if (previousItems) {
    if (signature(previousItems) === signature(order.items)) return;
    if (pendingRows(previousItems).length > 0) await cancelFinishedGoodsPendingPacking(client, actorId, order.id);
  }
  const rows = pendingRows(order.items);
  if (rows.length === 0) return;
  const { rows: found } = await client.query<PendingPackingItem>(
    "SELECT id::text AS id, code_new, code_old, name, unit, is_active FROM foliar_fertilizer.production_pending_packing_items WHERE id=ANY($1::uuid[])",
    [[...new Set(rows.map(row => row.pendingItemId))]],
  );
  for (const row of rows) {
    const item = found.find(entry => entry.id === row.pendingItemId.toLowerCase());
    if (!item || (item.code_new ?? item.code_old) !== row.code) throw new PendingPackingError(`ไม่พบรหัส ${row.code} ในสินค้ารอบรรจุ กรุณาเลือกรายการใหม่`, 409);
    if (!sameText(order.unitNames[row.unit] ?? "", item.unit)) throw new PendingPackingError(`สินค้า ${row.code} ในสินค้ารอบรรจุใช้หน่วย ${item.unit} กรุณาเลือกหน่วยให้ตรงกัน`, 409);
    try {
      await savePendingPackingMovement(client, {
        item: { codeNew: item.code_new, codeOld: item.code_old, name: item.name, unit: item.unit },
        movementDate: order.date, movementType: "USED_FOR_PACKAGING", quantity: row.quantity,
        sourceType: SOURCE_TYPE, sourceDocumentId: order.id, sourceDocumentNo: order.documentNumber, sourceLineId: randomUUID(),
        remark: `บรรจุตามใบสั่งผลิตสินค้าสำเร็จรูป ${order.documentNumber}`, actorId,
      });
    } catch (error) {
      if (error instanceof PendingPackingError) throw new PendingPackingError(`สินค้ารอบรรจุ ${row.code}: ${error.message}`, error.status);
      throw error;
    }
  }
}

/** Gives back everything the order cut. The movements stay as CANCELLED with their history. */
export async function cancelFinishedGoodsPendingPacking(client: PoolClient, actorId: string, orderId: string): Promise<void> {
  await cancelPendingPackingSource(client, { sourceType: SOURCE_TYPE, sourceDocumentId: orderId, actorId });
}

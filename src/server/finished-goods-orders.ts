import "server-only";
import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import { getFactoryDatabasePool } from "./auth/access-repository.ts";
import {
  requireFactoryModule,
  type AuthenticatedFactoryUser,
} from "./auth/auth-service.ts";
import { consumeNumber } from "./document-number/service.ts";
import { validDocumentDate } from "../lib/document-number/contract.ts";
import { syncFinishedGoodsBioStock } from "./finished-goods-orders-bio-stock.ts";
import {
  cancelFinishedGoodsPendingPacking,
  postFinishedGoodsToPendingPacking,
} from "./finished-goods-orders-pending-packing.ts";
import { syncFinishedGoodsProductStock } from "./finished-goods-orders-product-stock.ts";
import { FinishedGoodsStockError } from "./finished-goods-orders-stock-shared.ts";
import { PendingPackingError } from "./production-pending-packing.ts";
import type {
  FinishedGoodsItem,
  FinishedGoodsOrder,
  FinishedGoodsOrderDraft,
  FinishedGoodsSigner,
} from "../features/finished-goods-orders/finished-goods-order-domain.ts";

export class FinishedGoodsOrderError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}
function bad(message: string): never {
  throw new FinishedGoodsOrderError(400, message);
}
function object(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    bad("ข้อมูลเอกสารไม่ถูกต้อง");
  return value as Record<string, unknown>;
}
function text(value: unknown, max: number): string {
  if (typeof value !== "string" || value.length > max)
    bad("ข้อมูลข้อความไม่ถูกต้อง");
  return value.trim();
}
function signer(value: unknown): FinishedGoodsSigner {
  const raw = object(value),
    name = text(raw.name, 200),
    date = text(raw.date, 10);
  if (date && !validDocumentDate(date)) bad("วันที่ผู้ลงนามไม่ถูกต้อง");
  return { name, date };
}
export function parseFinishedGoodsOrder(
  value: unknown,
): FinishedGoodsOrderDraft {
  const raw = object(value);
  const location = text(raw.location, 200),
    date = text(raw.date, 10),
    documentNumber = text(raw.documentNumber, 65);
  if (
    !location ||
    !validDocumentDate(date) ||
    !/^[A-Z0-9/_-]{4,65}$/.test(documentNumber)
  )
    bad("กรุณาระบุสถานที่ วันที่ และสร้างเลขเอกสาร");
  if (
    typeof raw.stock !== "boolean" ||
    typeof raw.order !== "boolean" ||
    typeof raw.other !== "boolean"
  )
    bad("เหตุผลไม่ถูกต้อง");
  if (raw.stock && raw.order)
    bad("เลือกได้อย่างใดอย่างหนึ่งระหว่างเพื่อสต็อกและมีออเดอร์");
  const otherReason = text(raw.otherReason, 1000);
  if (
    (!raw.stock && !raw.order && !raw.other) ||
    (raw.other && !otherReason) ||
    (!raw.other && otherReason)
  )
    bad("กรุณาระบุเหตุผลการสั่งผลิต");
  if (
    !Array.isArray(raw.items) ||
    raw.items.length < 1 ||
    raw.items.length > 100
  )
    bad("จำนวนรายการสินค้าไม่ถูกต้อง");
  const items: FinishedGoodsItem[] = raw.items.map((value: unknown) => {
    const row = object(value);
    if (
      typeof row.id !== "number" ||
      !Number.isSafeInteger(row.id) ||
      row.id < 1
    )
      bad("รหัสแถวไม่ถูกต้อง");
    const pendingItemId =
      row.pendingItemId === undefined
        ? undefined
        : documentId(row.pendingItemId).toLowerCase();
    return {
      id: row.id,
      code: text(row.code, 200),
      name: text(row.name, 500),
      quantity: text(row.quantity, 30),
      unit: text(row.unit, 200),
      note: text(row.note, 1000),
      ...(pendingItemId ? { pendingItemId } : {}),
    };
  });
  if (new Set(items.map((row) => row.id)).size !== items.length)
    bad("รหัสแถวซ้ำ");
  // Existing form starts with seven empty rows. Skip only completely empty rows.
  const used = items.filter(
    (row) => row.code || row.name || row.quantity || row.unit || row.note,
  );
  if (
    !used.length ||
    used.some(
      (row) =>
        !row.code ||
        !row.name ||
        !row.unit ||
        !/^\d{1,9}(?:\.\d{1,3})?$/.test(row.quantity) ||
        Number(row.quantity) <= 0,
    )
  )
    bad("กรุณาระบุรหัส ชื่อ จำนวนมากกว่า 0 และหน่วยของแต่ละรายการ");
  return {
    location,
    date,
    documentNumber,
    stock: raw.stock,
    order: raw.order,
    other: raw.other,
    otherReason,
    items: used,
    responsible: signer(raw.responsible),
    approver: signer(raw.approver),
  };
}

export async function readFinishedGoodsOrders(
  user: AuthenticatedFactoryUser,
  db?: Pick<PoolClient, "query">,
): Promise<FinishedGoodsOrder[]> {
  requireFactoryModule(user, "finished_goods_orders");
  const { rows } = await (db ?? getFactoryDatabasePool()).query<{
    payload: FinishedGoodsOrder;
  }>(
    "SELECT payload FROM foliar_fertilizer.finished_goods_orders ORDER BY document_date DESC, document_no DESC",
  );
  return rows.map((row) => row.payload);
}
export async function createFinishedGoodsOrder(
  user: AuthenticatedFactoryUser,
  input: unknown,
  connect = () => getFactoryDatabasePool().connect(),
): Promise<FinishedGoodsOrder> {
  requireFactoryModule(user, "finished_goods_orders");
  const command = object(input);
  if (command.action !== "save") bad("ไม่รองรับคำสั่งนี้");
  const draft = parseFinishedGoodsOrder(command.document);
  const client = await connect();
  let broken = false;
  try {
    await client.query("BEGIN");

    await client.query(
      "SELECT pg_catalog.pg_advisory_xact_lock_shared(20261125, 1)",
    );

    await client.query(
      "SELECT pg_catalog.pg_advisory_xact_lock(20261125, pg_catalog.hashtext($1))",
      ["finished_goods_orders"],
    );
    const unitIds = [...new Set(draft.items.map((row) => row.unit))];
    const { rows: masters } = await client.query<{
      id: string;
      kind: string;
      name: string;
    }>(
      `SELECT id,kind,payload->>'name' AS name FROM foliar_fertilizer.settings_masters
      WHERE payload->'active'='true'::jsonb AND ((kind='sites' AND id=$1) OR (kind='units' AND id=ANY($2::text[])))`,
      [draft.location, unitIds],
    );
    const location = masters.find(
      (row) => row.kind === "sites" && row.id === draft.location,
    );
    const units = masters.filter((row) => row.kind === "units");
    if (
      !location?.name ||
      unitIds.some((id) => !units.some((row) => row.id === id && row.name))
    )
      bad("สถานที่หรือหน่วยไม่ถูกต้องหรือปิดใช้งานแล้ว");
    const id = randomUUID();
    await consumeNumber(client, user, "finished_goods_orders", {
      reservationId: command.numberReservationId,
      documentNo: draft.documentNumber,
      date: draft.date,
      documentId: id,
    });
    const saved: FinishedGoodsOrder = {
      ...draft,
      id,
      locationName: location.name,
      unitNames: Object.fromEntries(units.map((row) => [row.id, row.name])),
      reason: [
        draft.stock ? "เพื่อสต็อก" : "",
        draft.order ? "มีออเดอร์" : "",
        draft.other ? draft.otherReason : "",
      ]
        .filter(Boolean)
        .join(" / "),
      createdAt: new Date().toISOString(),
    };
    // BIO rows move BIO stock; pending-packing rows move both pending packing and product stock.
    saved.stockPostings = await syncFinishedGoodsBioStock(client, saved);
    await postFinishedGoodsToPendingPacking(client, user.id, saved);
    saved.productPostings = await syncFinishedGoodsProductStock(client, saved);
    await client.query(
      "INSERT INTO foliar_fertilizer.finished_goods_orders(id,document_no,document_date,payload,actor_id) VALUES($1,$2,$3,$4,$5)",
      [id, saved.documentNumber, saved.date, JSON.stringify(saved), user.id],
    );
    await client.query("COMMIT");
    return saved;
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch {
      broken = true;
    }
    if (error instanceof FinishedGoodsStockError)
      throw new FinishedGoodsOrderError(409, error.message);
    if (error instanceof PendingPackingError)
      throw new FinishedGoodsOrderError(error.status, error.message);
    throw error;
  } finally {
    client.release(broken);
  }
}

function documentId(value: unknown): string {
  if (
    typeof value !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      value,
    )
  )
    bad("รหัสเอกสารไม่ถูกต้อง");
  return value;
}
// Edit and delete lock the stored order, undo what it moved in the stock pages, and (for edit) post the new amounts.
// Everything commits or rolls back together. The document number and date stay as first issued.
async function mutateFinishedGoodsOrder<T>(
  user: AuthenticatedFactoryUser,
  id: string,
  connect: () => Promise<PoolClient>,
  work: (client: PoolClient, current: FinishedGoodsOrder) => Promise<T>,
): Promise<T> {
  requireFactoryModule(user, "finished_goods_orders");
  const client = await connect();
  let broken = false;
  try {
    await client.query("BEGIN");

    await client.query(
      "SELECT pg_catalog.pg_advisory_xact_lock_shared(20261125, 1)",
    );

    await client.query(
      "SELECT pg_catalog.pg_advisory_xact_lock(20261125, pg_catalog.hashtext($1))",
      ["finished_goods_orders"],
    );
    const { rows } = await client.query<{ payload: FinishedGoodsOrder }>(
      "SELECT payload FROM foliar_fertilizer.finished_goods_orders WHERE id=$1 FOR UPDATE",
      [id],
    );
    if (!rows[0]) throw new FinishedGoodsOrderError(404, "ไม่พบเอกสาร");
    const current = rows[0].payload;
    const result = await work(client, current);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch {
      broken = true;
    }
    if (error instanceof FinishedGoodsStockError)
      throw new FinishedGoodsOrderError(409, error.message);
    if (error instanceof PendingPackingError)
      throw new FinishedGoodsOrderError(error.status, error.message);
    throw error;
  } finally {
    client.release(broken);
  }
}
export async function updateFinishedGoodsOrder(
  user: AuthenticatedFactoryUser,
  input: unknown,
  connect: () => Promise<PoolClient> = () => getFactoryDatabasePool().connect(),
): Promise<FinishedGoodsOrder> {
  const command = object(input);
  const id = documentId(command.id);
  const draft = parseFinishedGoodsOrder(command.document);
  return mutateFinishedGoodsOrder(
    user,
    id,
    connect,
    async (client, current) => {
      if (
        draft.documentNumber !== current.documentNumber ||
        draft.date !== current.date
      )
        bad("ไม่สามารถเปลี่ยนเลขที่เอกสารหรือวันที่สั่งผลิตได้");
      const unitIds = [...new Set(draft.items.map((row) => row.unit))];
      const { rows: masters } = await client.query<{
        id: string;
        kind: string;
        name: string;
      }>(
        `SELECT id,kind,payload->>'name' AS name FROM foliar_fertilizer.settings_masters
      WHERE (payload->'active'='true'::jsonb OR id=$1 OR id=ANY($2::text[])) AND ((kind='sites' AND id=$1) OR (kind='units' AND id=ANY($2::text[])))`,
        [draft.location, unitIds],
      );
      const location = masters.find(
        (row) => row.kind === "sites" && row.id === draft.location,
      );
      const units = masters.filter((row) => row.kind === "units");
      if (
        !location?.name ||
        unitIds.some(
          (unit) => !units.some((row) => row.id === unit && row.name),
        )
      )
        bad("สถานที่หรือหน่วยไม่ถูกต้อง");
      const saved: FinishedGoodsOrder = {
        ...draft,
        id,
        locationName: location.name,
        unitNames: Object.fromEntries(units.map((row) => [row.id, row.name])),
        reason: [
          draft.stock ? "เพื่อสต็อก" : "",
          draft.order ? "มีออเดอร์" : "",
          draft.other ? draft.otherReason : "",
        ]
          .filter(Boolean)
          .join(" / "),
        createdAt: current.createdAt,
      };
      saved.stockPostings = await syncFinishedGoodsBioStock(
        client,
        saved,
        current,
      );
      await postFinishedGoodsToPendingPacking(
        client,
        user.id,
        saved,
        current,
      );
      saved.productPostings = await syncFinishedGoodsProductStock(
        client,
        saved,
        current,
      );
      await client.query(
        "UPDATE foliar_fertilizer.finished_goods_orders SET payload=$2 WHERE id=$1",
        [id, JSON.stringify(saved)],
      );
      return saved;
    },
  );
}
export async function deleteFinishedGoodsOrder(
  user: AuthenticatedFactoryUser,
  input: unknown,
  connect: () => Promise<PoolClient> = () => getFactoryDatabasePool().connect(),
): Promise<{ id: string }> {
  const id = documentId(object(input).id);
  return mutateFinishedGoodsOrder(user, id, connect, async (client, current) => {
    await syncFinishedGoodsBioStock(client, null, current);
    await cancelFinishedGoodsPendingPacking(client, user.id, id);
    await syncFinishedGoodsProductStock(client, null, current);
    await client.query(
      "DELETE FROM foliar_fertilizer.finished_goods_orders WHERE id=$1",
      [id],
    );
    return { id };
  });
}

import "server-only";
import type { PoolClient } from "pg";
import { todayInBangkok } from "../lib/date/thai-date.ts";
import {
  ageQueue, awaitingReceipt, buildTrend, round, toNumber, topSales, validRange,
  type DashboardData, type DashboardQueue, type DashboardSection, type DateRange, type SalesLine, type TrendEntry,
} from "../features/dashboard/dashboard-domain.ts";
import { packingSizeUnit, tonnesPerSizeUnit } from "../features/packing-summary/packing-summary-domain.ts";
import type { ProductionOrder } from "../lib/mock-data/index.ts";
import { getFactoryDatabasePool } from "./auth/access-repository.ts";
import { requireFactoryModule, type AuthenticatedFactoryUser } from "./auth/auth-service.ts";

export class DashboardError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}
type Database = Pick<PoolClient, "query">;

async function readPurchasing(db: Database, today: string, showPr: boolean, showPo: boolean) {
  const queues: DashboardQueue[] = [];
  if (showPr) {
    const { rows } = await db.query<{ since: string }>(`
      SELECT coalesce(((SELECT max(e->>'at') FROM jsonb_array_elements(payload->'history') e
          WHERE e->>'to'='pending_approval')::timestamptz AT TIME ZONE 'Asia/Bangkok')::date::text, payload->>'date') AS since
      FROM foliar_fertilizer.purchasing_documents
      WHERE kind='pr' AND NOT deleted AND payload->>'status'='pending_approval'`);
    queues.push(ageQueue("pr-approval", rows.map((row) => row.since), today));
  }
  if (showPo) {
    const { rows } = await db.query<{
      status: string; since: string; lines: Parameters<typeof awaitingReceipt>[0]; receipts: Parameters<typeof awaitingReceipt>[1];
    }>(`
      SELECT p.payload->>'status' AS status,
        ((p.payload->>'updated_at')::timestamptz AT TIME ZONE 'Asia/Bangkok')::date::text AS since,
        (SELECT coalesce(jsonb_agg(jsonb_build_object('code',coalesce(i->>'material_code_snapshot',''),
          'name',coalesce(i->>'material_name_snapshot',''),'unit',coalesce(i->>'unit',''),
          'ordered',i->>'ordered_qty','received',i->>'received_qty')),'[]')
          FROM jsonb_array_elements(p.payload->'items') i) AS lines,
        (SELECT coalesce(jsonb_agg(jsonb_build_object('code',coalesce(i->>'materialCode',''),
          'name',coalesce(i->>'description',''),'unit',coalesce(i->>'unit',''),'quantity',i->>'quantity')),'[]')
          FROM foliar_fertilizer.warehouse_receipts r, jsonb_array_elements(r.payload->'items') i
          WHERE r.payload IS NOT NULL AND r.deleted_at IS NULL AND r.payload#>>'{header,poNo}'=p.document_no) AS receipts
      FROM foliar_fertilizer.purchasing_documents p
      WHERE p.kind='po' AND NOT p.deleted AND p.payload->>'status' IN ('pending_approval','approved','partial_received')`);
    const waiting = rows.filter((row) => row.status !== "pending_approval" && awaitingReceipt(row.lines, row.receipts));
    queues.push(
      ageQueue("po-approval",
        rows.filter((row) => row.status === "pending_approval").map((row) => row.since), today),
      ageQueue("po-receipt", waiting.map((row) => row.since), today),
    );
  }
  return queues;
}

async function readQc(db: Database, today: string) {
  const { rows } = await db.query<{ since: string }>(
    "SELECT document_date::text AS since FROM foliar_fertilizer.m_qc_raw_material WHERE archived_at IS NULL AND NOT finalized");
  return [ageQueue("qc-raw", rows.map((row) => row.since), today)];
}

async function readSales(db: Database, range: DateRange) {
  const { rows } = await db.query<{ date: string; total: string; items: Record<string, string | null>[] }>(`
    SELECT payload->>'invoiceDate' AS date, payload->>'grandTotal' AS total, payload->'items' AS items
    FROM foliar_fertilizer.hub_documents
    WHERE kind='INVOICE' AND status='ISSUED' AND payload->>'invoiceDate' BETWEEN $1 AND $2`, [range.from, range.to]);
  return {
    count: rows.length,
    entries: rows.map((row): TrendEntry => ({ date: row.date, key: "sales", value: toNumber(row.total) })),
    lines: rows.flatMap((row) => row.items.map((item): SalesLine => ({
      sku: item.productCodeSnapshot ?? "", name: item.productNameSnapshot ?? "", unit: item.quantityUom ?? "",
      quantity: toNumber(item.quantity), amount: toNumber(item.netAmount),
    }))),
  };
}

async function readHubOrders(db: Database, today: string) {
  const { rows } = await db.query<Pick<ProductionOrder, "date" | "received" | "updated" | "material" | "approval">>(`
    SELECT document->>'date' AS date, document->>'received' AS received, document->>'updated' AS updated,
      document->>'material' AS material, document->>'approval' AS approval
    FROM foliar_fertilizer.hub_orders WHERE document->>'document' IS DISTINCT FROM 'ยกเลิกแล้ว'`);
  // An order waits from arrival until materials are checked, then from its last change until the factory decides.
  const waiting = rows.filter((row) => row.approval === "รอการอนุมัติจากโรงงาน")
    .map((row) => todayInBangkok(new Date(row.material === "รอตรวจสอบวัตถุดิบ" ? row.received : row.updated)));
  return { dates: rows.map((row) => row.date), queue: ageQueue("hub-order", waiting, today) };
}

async function readProductOrders(db: Database, today: string) {
  const { rows } = await db.query<{ date: string; amount: string | null; produced: string }>(`
    SELECT o.document_date::text AS date, coalesce(o.payload#>>'{sheet,lines,0,plannedQuantity}', o.payload->>'amount') AS amount,
      (SELECT coalesce(sum((r.payload->>'goodQuantity')::numeric),0)::text FROM foliar_fertilizer.production_v1_documents r
        WHERE r.kind='report' AND r.order_id=o.id AND r.payload->>'status'='RECORDED') AS produced
    FROM foliar_fertilizer.production_v1_documents o WHERE o.kind='order' AND NOT o.payload ? 'deletedAt'`);
  const pending = rows.filter((row) => toNumber(row.produced) < toNumber(row.amount)).map((row) => row.date);
  return { dates: rows.map((row) => row.date), queue: ageQueue("production", pending, today) };
}

async function readFinishedOrders(db: Database, range: DateRange) {
  const { rows } = await db.query<{ date: string }>(`
    SELECT document_date::text AS date FROM foliar_fertilizer.finished_goods_orders
    WHERE document_date BETWEEN $1 AND $2`, [range.from, range.to]);
  return rows.map((row) => row.date);
}

async function readProduced(db: Database, range: DateRange) {
  const { rows } = await db.query<{ date: string; quantity: string | null; unit: string | null }>(`
    SELECT document_date::text AS date, payload->>'goodQuantity' AS quantity, payload->>'unit' AS unit FROM foliar_fertilizer.production_v1_documents
    WHERE kind='report' AND payload->>'status'='RECORDED' AND document_date BETWEEN $1 AND $2`, [range.from, range.to]);
  // Tonnes cannot be added to litres without a density, so reports in another unit are counted but not summed.
  const litres = rows.filter((row) => row.unit === "ลิตร");
  return {
    entries: litres.map((row): TrendEntry => ({ date: row.date, key: "producedLitres", value: toNumber(row.quantity) })),
    reports: rows.length,
    otherUnitReports: rows.length - litres.length,
  };
}

async function readPacking(db: Database, range: DateRange, today: string) {
  const [packed, reports] = [
    await db.query<{ items: { sizeKg: string; sizeUnit?: string; quantity: string }[] }>(`
      SELECT payload->'items' AS items FROM foliar_fertilizer.packing_summaries
      WHERE NOT payload ? 'deletedAt' AND payload->>'date' BETWEEN $1 AND $2`, [range.from, range.to]),
    await db.query<{ since: string }>(`
      SELECT payload->>'documentDate' AS since FROM foliar_fertilizer.packaging_reports r
      WHERE deleted_at IS NULL AND payload->>'status'='RECORDED'
        AND NOT EXISTS (SELECT 1 FROM foliar_fertilizer.packing_summary_reports s WHERE s.report_id=r.id)`),
  ];
  return {
    // Sizes in litres or other non-weight units cannot be added to tonnes.
    packedTon: round(packed.rows.flatMap((row) => row.items)
      .reduce((sum, item) => sum + toNumber(item.sizeKg) * toNumber(item.quantity) * (tonnesPerSizeUnit(packingSizeUnit(item)) ?? 0), 0)),
    queues: [ageQueue("packing", reports.rows.map((row) => row.since), today)],
  };
}

async function readDelivery(db: Database, today: string) {
  const { rows } = await db.query<{ since: string }>(`
    SELECT (created_at AT TIME ZONE 'Asia/Bangkok')::date::text AS since FROM foliar_fertilizer.hub_documents
    WHERE kind='DELIVERY_ORDER' AND status='DRAFT'`);
  return [ageQueue("delivery", rows.map((row) => row.since), today)];
}

/** Read-only summary. Every figure needs the same module as the page it comes from, and one broken section never hides the rest. */
export async function readDashboard(
  user: AuthenticatedFactoryUser, range: DateRange, db: Database = getFactoryDatabasePool(), now = new Date(),
): Promise<DashboardData> {
  requireFactoryModule(user, "dashboard");
  if (!validRange(range)) throw new DashboardError(400, "ช่วงวันที่ไม่ถูกต้อง หรือยาวเกิน 366 วัน");
  const can = (key: string) => user.modules.includes(key);
  const today = todayInBangkok(now);
  const failed: DashboardSection[] = [];
  async function section<T>(name: DashboardSection, visible: boolean, read: () => Promise<T>): Promise<T | null> {
    if (!visible) return null;
    try { return await read(); } catch (error) {
      console.error("DASHBOARD_SECTION_FAILED", name, error instanceof Error ? error.message : "unknown");
      if (!failed.includes(name)) failed.push(name);
      return null;
    }
  }
  const showHub = can("production_orders"), showProduct = can("product_production_orders_v1"), showFinished = can("finished_goods_orders");
  const [purchasing, qc, sales, hub, product, finished, produced, packing, delivery] = await Promise.all([
    section("purchasing", can("pr") || can("purchase_orders"), () => readPurchasing(db, today, can("pr"), can("purchase_orders"))),
    section("qc", can("qc_raw_material"), () => readQc(db, today)),
    section("sales", can("invoices"), () => readSales(db, range)),
    section("orders", showHub, () => readHubOrders(db, today)),
    section("orders", showProduct, () => readProductOrders(db, today)),
    section("orders", showFinished, () => readFinishedOrders(db, range)),
    section("production", showProduct || can("production_reports"), () => readProduced(db, range)),
    section("packing", can("packing_summary"), () => readPacking(db, range, today)),
    section("delivery", can("delivery_orders"), () => readDelivery(db, today)),
  ]);

  // A partial order count would look like a real, lower total, so any failed source hides the combined figure.
  const showOrders = (showHub || showProduct || showFinished) && !failed.includes("orders");
  const orderEntries = showOrders
    ? [...(hub?.dates ?? []), ...(product?.dates ?? []), ...(finished ?? [])]
        .filter((date) => date >= range.from && date <= range.to)
        .map((date): TrendEntry => ({ date, key: "orders", value: 1 }))
    : [];
  const sum = (entries: TrendEntry[]) => round(entries.reduce((total, entry) => total + entry.value, 0));

  return {
    today, range, updatedAt: now.toISOString(),
    rows: buildTrend(range, [...(sales?.entries ?? []), ...orderEntries, ...(produced?.entries ?? [])]),
    totals: {
      sales: sales ? sum(sales.entries) : null,
      invoices: sales?.count ?? null,
      orders: showOrders ? orderEntries.length : null,
      producedLitres: produced ? sum(produced.entries) : null,
      productionReports: produced?.reports ?? null,
      otherUnitReports: produced?.otherUnitReports ?? null,
      packedTon: packing?.packedTon ?? null,
    },
    topSales: sales ? topSales(sales.lines) : null,
    queues: [
      ...(purchasing ?? []), ...(qc ?? []), ...(hub ? [hub.queue] : []), ...(product ? [product.queue] : []),
      ...(packing?.queues ?? []), ...(delivery ?? []),
    ],
    failed,
  };
}

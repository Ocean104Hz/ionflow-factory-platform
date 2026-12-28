import "server-only";
import type { ReadSource as Database } from "./factory-runtime/read.ts";
import { todayInBangkok } from "../lib/date/thai-date.ts";
import {
  ageQueue, awaitingReceipt, buildTrend, round, toNumber, topSales, validRange,
  type DashboardData, type DashboardQueue, type DashboardSection, type DateRange, type SalesLine, type SeriesKey, type TrendEntry,
} from "../features/dashboard/dashboard-domain.ts";
import {
  measureTotals, newestPerItem, packagingRefill, previousRange, productSize, rawRefill, salesOrders, sizeOf, stockPosition,
} from "../features/dashboard/dashboard-stock.ts";
import { packingSizeUnit, type PackingItem } from "../features/packing-summary/packing-summary-domain.ts";
import type { ProductionOrder } from "../lib/mock-data/index.ts";
import { requireFactoryModule, type AuthenticatedFactoryUser } from "./auth/auth-service.ts";
import {
  readBioProductsIn, readBioStock, readCustomerMaterialStock, readPackagingStock, readProductsIn, readProductStock,
  readRawStock, readRawUsage, readRawUsed, readSalesOrders, readWipStock,
} from "./dashboard-stock.ts";

export class DashboardError extends Error {
  readonly status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}


async function readPurchasing(db: Database, today: string, showPr: boolean, showPo: boolean) {
  const queues: DashboardQueue[] = [];
  if (showPr) {
    const { rows } = await db.client.query<{ since: string }>(`
      SELECT coalesce(((SELECT max(e->>'at') FROM jsonb_array_elements(payload->'history') e
          WHERE e->>'to'='pending_approval')::timestamptz AT TIME ZONE 'Asia/Bangkok')::date::text, payload->>'date') AS since
      FROM "${db.schema}".purchasing_documents
      WHERE kind='pr' AND NOT deleted AND payload->>'status'='pending_approval'`);
    queues.push(ageQueue("pr-approval", rows.map((row) => row.since), today));
  }
  if (showPo) {
    const { rows } = await db.client.query<{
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
          FROM "${db.schema}".warehouse_receipts r, jsonb_array_elements(r.payload->'items') i
          WHERE r.payload IS NOT NULL AND r.deleted_at IS NULL AND r.payload#>>'{header,poNo}'=p.document_no) AS receipts
      FROM "${db.schema}".purchasing_documents p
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
  const { rows } = await db.client.query<{ since: string }>(
    `SELECT document_date::text AS since FROM "${db.schema}".m_qc_raw_material WHERE archived_at IS NULL AND NOT finalized`);
  return [ageQueue("qc-raw", rows.map((row) => row.since), today)];
}

async function readSales(db: Database, wide: DateRange, range: DateRange, today: string) {
  const { rows } = await db.client.query<{ date: string; total: string; items: Record<string, string | null>[] }>(`
    SELECT payload->>'invoiceDate' AS date, payload->>'grandTotal' AS total, payload->'items' AS items
    FROM "${db.schema}".hub_documents
    WHERE kind='INVOICE' AND status='ISSUED' AND payload->>'invoiceDate' BETWEEN $1 AND $2`, [wide.from, wide.to]);
  const { rows: [last] } = await db.client.query<{ latest: string | null }>(`
    SELECT max(payload->>'invoiceDate') AS latest FROM "${db.schema}".hub_documents
    WHERE kind='INVOICE' AND status='ISSUED' AND payload->>'invoiceDate'<=$1`, [today]);
  const current = rows.filter((row) => row.date >= range.from && row.date <= range.to);
  return {
    count: current.length, latest: last?.latest ?? null,
    entries: rows.map((row): TrendEntry => ({ date: row.date, key: "sales", value: toNumber(row.total) })),
    lines: current.flatMap((row) => row.items.map((item): SalesLine => ({
      sku: item.productCodeSnapshot ?? "", name: item.productNameSnapshot ?? "", unit: item.quantityUom ?? "",
      quantity: toNumber(item.quantity), amount: toNumber(item.netAmount),
    }))),
  };
}

async function readHubOrders(db: Database, today: string) {
  const { rows } = await db.client.query<Pick<ProductionOrder, "date" | "received" | "updated" | "material" | "approval">>(`
    SELECT document->>'date' AS date, document->>'received' AS received, document->>'updated' AS updated,
      document->>'material' AS material, document->>'approval' AS approval
    FROM "${db.schema}".hub_orders WHERE document->>'document' IS DISTINCT FROM 'ยกเลิกแล้ว'`);
  // An order waits from arrival until materials are checked, then from its last change until the factory decides.
  const waiting = rows.filter((row) => row.approval === "รอการอนุมัติจากโรงงาน")
    .map((row) => todayInBangkok(new Date(row.material === "รอตรวจสอบวัตถุดิบ" ? row.received : row.updated)));
  return { dates: rows.map((row) => row.date), queue: ageQueue("hub-order", waiting, today) };
}

async function readProductOrders(db: Database, today: string) {
  const { rows } = await db.client.query<{ date: string; amount: string | null; produced: string }>(`
    SELECT o.document_date::text AS date,
      coalesce(o.payload#>>'{sheet,lines,0,plannedQuantity}', o.payload->>'amount') AS amount,
      (SELECT coalesce(sum((r.payload->>'goodQuantity')::numeric),0)::text FROM "${db.schema}".production_v1_documents r
        WHERE r.kind='report' AND r.order_id=o.id AND r.payload->>'status'='RECORDED') AS produced
    FROM "${db.schema}".production_v1_documents o WHERE o.kind='order' AND NOT o.payload ? 'deletedAt'`);
  const pending = rows.filter((row) => toNumber(row.produced) < toNumber(row.amount)).map((row) => row.date);
  return { dates: rows.map((row) => row.date), queue: ageQueue("production", pending, today) };
}

async function readFinishedOrders(db: Database) {
  const { rows } = await db.client.query<{ date: string }>(`
    SELECT document_date::text AS date FROM "${db.schema}".finished_goods_orders`);
  return rows.map((row) => row.date);
}

async function readPacking(db: Database, range: DateRange, today: string) {
  const [packed, reports] = [
    await db.client.query<{ items: PackingItem[] }>(`
      SELECT payload->'items' AS items FROM "${db.schema}".packing_summaries
      WHERE NOT payload ? 'deletedAt' AND payload->>'date' BETWEEN $1 AND $2`, [range.from, range.to]),
    await db.client.query<{ since: string }>(`
      SELECT payload->>'documentDate' AS since FROM "${db.schema}".packaging_reports r
      WHERE deleted_at IS NULL AND payload->>'status'='RECORDED'
        AND NOT EXISTS (SELECT 1 FROM "${db.schema}".packing_summary_reports s WHERE s.report_id=r.id)`),
  ];
  return {
    // The size typed on the form comes first; most rows leave it blank and only say it in the product name.
    packed: measureTotals(packed.rows.flatMap((row) => row.items).map((item) => ({
      quantity: item.quantity,
      size: sizeOf(item.sizeKg, packingSizeUnit(item)) ?? productSize(item.productName, item.unit),
    }))),
    queues: [ageQueue("packing", reports.rows.map((row) => row.since), today)],
  };
}

async function readDelivery(db: Database, today: string) {
  const { rows } = await db.client.query<{ since: string }>(`
    SELECT (created_at AT TIME ZONE 'Asia/Bangkok')::date::text AS since FROM "${db.schema}".hub_documents
    WHERE kind='DELIVERY_ORDER' AND status='DRAFT'`);
  return [ageQueue("delivery", rows.map((row) => row.since), today)];
}

/** Read-only summary. Each figure requires access to its source module. */
export async function readDashboard(
  user: AuthenticatedFactoryUser, range: DateRange, db: Database, now = new Date(),
): Promise<DashboardData> {
  requireFactoryModule(user, "dashboard");
  if (!/^[a-z_][a-z0-9_]{0,62}$/.test(db.schema)) throw new Error("INVALID_DASHBOARD_SCHEMA");
  if (!validRange(range)) throw new DashboardError(400, "ช่วงวันที่ไม่ถูกต้อง หรือยาวเกิน 366 วัน");
  const can = (key: string) => user.modules.includes(key);
  const today = todayInBangkok(now);
  const failed: DashboardSection[] = [];
  // The tenant transaction has one client. Serialize its reads and abort on
  // any database error. Independent legacy pool reads can still run in parallel.
  let pending = Promise.resolve();
  async function section<T>(name: DashboardSection, visible: boolean, read: () => Promise<T>): Promise<T | null> {
    if (!visible) return null;
    if (db.transactional) {
      const result = pending.then(read);
      pending = result.then(() => undefined);
      return result;
    }
    try { return await read(); } catch {
      console.error("DASHBOARD_SECTION_FAILED", name);
      if (!failed.includes(name)) failed.push(name);
      return null;
    }
  }
  const previous = previousRange(range, today);
  // One read covers both periods, so the comparison never uses a different source.
  const wide = previous ? { from: previous.from, to: range.to } : range;
  const showHub = can("production_orders"), showProduct = can("product_production_orders_v1"), showFinished = can("finished_goods_orders");
  const [purchasing, qc, sales, hub, product, finished, packing, delivery, so, rawUsed, goodsIn, bioIn, raw, rawUsage, wip, goods, bio, packaging, customer] = await Promise.all([
    section("purchasing", can("pr") || can("purchase_orders"), () => readPurchasing(db, today, can("pr"), can("purchase_orders"))),
    section("qc", can("qc_raw_material"), () => readQc(db, today)),
    section("sales", can("invoices"), () => readSales(db, wide, range, today)),
    section("orders", showHub, () => readHubOrders(db, today)),
    section("orders", showProduct, () => readProductOrders(db, today)),
    section("orders", showFinished, () => readFinishedOrders(db)),
    section("packing", can("packing_summary"), () => readPacking(db, range, today)),
    section("delivery", can("delivery_orders"), () => readDelivery(db, today)),
    section("salesOrders", can("stock_products"), () => readSalesOrders(db, wide, today)),
    section("rawUse", can("stock_rm_ff"), () => readRawUsed(db, wide, today)),
    section("production", can("stock_products"), () => readProductsIn(db, wide, today)),
    section("production", can("stock_products_bio"), () => readBioProductsIn(db, wide, today)),
    section("stock", can("stock_rm_ff"), () => readRawStock(db, today)),
    section("stock", can("stock_rm_ff"), () => readRawUsage(db, today)),
    section("stock", can("stock_wip_ff"), () => readWipStock(db, today)),
    section("stock", can("stock_products"), () => readProductStock(db, today)),
    section("stock", can("stock_products_bio"), () => readBioStock(db, today)),
    section("stock", can("stock_remaining_materials_ff"), () => readPackagingStock(db, today)),
    section("stock", can("stock_customer_materials"), () => readCustomerMaterialStock(db, today)),
    pending,
  ]);

  // A partial count would look like a real, lower total, so any failed source hides the combined figure.
  const showOrders = (showHub || showProduct || showFinished) && !failed.includes("orders");
  const showProduced = (goodsIn || bioIn) && !failed.includes("production");
  const inside = (period: DateRange) => ({ date }: { date: string }) => date >= period.from && date <= period.to;
  const inRange = inside(range), inPrevious = previous ? inside(previous) : () => false;

  const orderDates = showOrders ? [...(hub?.dates ?? []), ...(product?.dates ?? []), ...(finished ?? [])] : [];
  const received = showProduced
    ? [...(goodsIn?.rows ?? []), ...(bioIn?.rows ?? [])].map((row) => ({ ...row, size: productSize(row.name, row.unit) }))
    : [];
  const produced = showProduced ? measureTotals(received.filter(inRange)) : null;
  const soRange = so && salesOrders(so.rows.filter(inRange));
  const soPrevious = so && salesOrders(so.rows.filter(inPrevious));
  const entries: Record<SeriesKey, TrendEntry[] | null> = {
    sales: sales?.entries ?? null,
    orders: showOrders ? orderDates.map((date) => ({ date, key: "orders", value: 1 })) : null,
    producedLitres: showProduced
      ? received.flatMap((row) => row.size?.measure === "litre"
        ? [{ date: row.date, key: "producedLitres" as const, value: toNumber(row.quantity) * row.size.amount }] : [])
      : null,
    rawUsedKg: rawUsed?.rows.map((row) => ({ date: row.date, key: "rawUsedKg", value: toNumber(row.quantity) })) ?? null,
    salesOrders: soRange && soPrevious
      ? [...soRange.dates, ...soPrevious.dates].map((date) => ({ date, key: "salesOrders", value: 1 })) : null,
  };
  const keys = Object.keys(entries) as SeriesKey[];
  const sum = (key: SeriesKey, within: (entry: TrendEntry) => boolean) => {
    const found = entries[key];
    return found && round(found.filter(within).reduce((total, entry) => total + entry.value, 0));
  };
  const newestDay = (days: (string | null | undefined)[]) =>
    days.reduce<string | null>((last, value) => (value && value <= today && value > (last ?? "") ? value : last), null);
  const latest: Record<SeriesKey, string | null> = {
    sales: sales?.latest ?? null, orders: newestDay(orderDates), salesOrders: so?.latest ?? null,
    producedLitres: newestDay([goodsIn?.latest, bioIn?.latest]), rawUsedKg: rawUsed?.latest ?? null,
  };
  const visible = <T,>(read: (key: SeriesKey) => T) =>
    Object.fromEntries(keys.filter((key) => entries[key]).map((key) => [key, read(key)])) as Partial<Record<SeriesKey, T>>;

  return {
    today, range, updatedAt: now.toISOString(),
    rows: buildTrend(range, keys.flatMap((key) => entries[key]?.filter(inRange) ?? [])),
    totals: {
      sales: sum("sales", inRange), invoices: sales?.count ?? null,
      orders: sum("orders", inRange),
      salesOrders: sum("salesOrders", inRange), undatedSalesOrders: so?.undated ?? null, salesCustomers: soRange?.customerCount ?? null,
      producedLitres: produced?.litre ?? null, producedKg: produced?.kg ?? null, producedUnknown: produced?.unknown ?? null,
      rawUsedKg: sum("rawUsedKg", inRange),
      packedLitres: packing?.packed.litre ?? null, packedKg: packing?.packed.kg ?? null,
    },
    previousRange: previous,
    previous: previous ? visible((key) => sum(key, inPrevious) ?? 0) : {},
    latest: visible((key) => latest[key]),
    topSales: sales ? topSales(sales.lines) : null,
    orderedProducts: soRange?.products ?? null,
    stock: [
      ...(raw ? [stockPosition("raw", raw)] : []), ...(wip ? [stockPosition("wip", wip)] : []),
      ...(goods ? [stockPosition("products", goods)] : []), ...(bio ? [stockPosition("products-bio", newestPerItem(bio))] : []),
      ...(packaging ? [stockPosition("packaging", packaging)] : []), ...(customer ? [stockPosition("customer-materials", customer)] : []),
    ],
    refill: { raw: raw && rawUsage ? rawRefill(raw, rawUsage, today) : null, packaging: packaging && packagingRefill(packaging) },
    queues: [
      ...(purchasing ?? []), ...(qc ?? []), ...(hub ? [hub.queue] : []), ...(product ? [product.queue] : []),
      ...(packing?.queues ?? []), ...(delivery ?? []),
    ],
    failed,
  };
}

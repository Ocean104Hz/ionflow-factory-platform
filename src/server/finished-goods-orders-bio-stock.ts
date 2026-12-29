import "server-only";
import type { PoolClient } from "pg";
import type { StockWriteQueries } from "../../app/api/stock/_lib/stock-write-database.ts";
import { STOCK_SHEET, stockGroup, validPeriod, type PreviewRow, type StockRow } from "../features/stock_products_bio/stock_products_bio_domain.ts";
import { parseStoredRows } from "../features/stock_products_bio/stock_products_bio_client.ts";
import { newDraftRow } from "../features/stock_products_bio/stock_products_bio_draft.ts";
import { addToStockCell, isStockTotalRow, recalcStockRow } from "../features/stock_products_bio/stock_products_bio_totals.ts";
import type { FinishedGoodsItem, FinishedGoodsOrder, FinishedGoodsStockPosting } from "../features/finished-goods-orders/finished-goods-order-domain.ts";
import {
  addedRemark, assertBalance, codeKey, FinishedGoodsStockError, pickRow, readStockLookup, replacedError, rowsFor, sameStockEffect, stockField,
  type StockField, type StockOrder,
} from "./finished-goods-orders-stock-shared.ts";
import { readBioReport } from "./stock-products-bio/repository.ts";

const PAGE = "สต็อกสินค้า BIO";
type Entry = { id: string; period: string; row: StockRow; before: string; changed: boolean };
type Report = { all: PreviewRow[]; stock: Entry[] };

// Edited cells become plain values, as in the BIO editor. คงเหลือ is recalculated from the amounts.
function move(entry: Entry, code: string, field: StockField, day: number, delta: string): void {
  const { row } = entry;
  const daily = day === 0 ? undefined : row.daily.find(value => value.day === day);
  const dailyValue = daily ? addToStockCell(daily.values[field], delta) : null;
  const summaryValue = addToStockCell(row.summary[field], delta);
  if ((day !== 0 && dailyValue === null) || summaryValue === null) throw new FinishedGoodsStockError(`ยอดใน${PAGE} รหัส ${code} ไม่ใช่ตัวเลข กรุณาตรวจสอบหน้า${PAGE}`);
  if (summaryValue.startsWith("-") || dailyValue?.startsWith("-")) throw new FinishedGoodsStockError(`ยอดใน${PAGE} รหัส ${code} น้อยกว่าจำนวนที่ต้องคืน กรุณาตรวจสอบหน้า${PAGE}`);
  entry.row = recalcStockRow({
    ...row,
    summary: { ...row.summary, [field]: { text: summaryValue } },
    daily: dailyValue === null ? row.daily : row.daily.map(value => value.day === day ? { ...value, values: { ...value.values, [field]: { text: dailyValue } } } : value),
  });
  if (addToStockCell(entry.row.summary.remaining_quantity, "0") === null) throw new FinishedGoodsStockError(`ยอดคงเหลือใน${PAGE} รหัส ${code} ไม่ใช่ตัวเลข กรุณาตรวจสอบหน้า${PAGE}`);
  entry.changed = true;
}

/**
 * Moves the order's "bio" rows on /stock_products_bio and undoes what its earlier save moved. `full` null means delete.
 * Stock is continuous: a product is posted to the newest month that lists it, or added to the newest month when none does.
 * Day 0 in a posting means no daily column was touched (order date outside that month).
 * The caller owns the transaction, so the order and the stock change commit together.
 */
export async function syncFinishedGoodsBioStock(client: PoolClient, full: StockOrder | null, previous?: FinishedGoodsOrder): Promise<FinishedGoodsStockPosting[]> {
  const order = full && rowsFor("bio", full);
  const old = previous?.stockPostings ?? [];
  if (order && previous && sameStockEffect(rowsFor("bio", previous), order)) return old;
  const field = order && order.items.length > 0 ? stockField(order) : null;
  if (!field && old.length === 0) return [];

  const db: StockWriteQueries = { query: async (sql, values) => (await client.query(sql, values ? [...values] : undefined)).rows };
  const periods = (await db.query(
    `SELECT DISTINCT to_char(d.document_date,'YYYY-MM') AS period FROM foliar_fertilizer.m_stock_documents d
     WHERE d.document_type='SNAPSHOT' AND d.status='CONFIRMED' AND d.customer_id IS NULL AND d.source_group_code LIKE 'stock_products_bio:stock:%'
     ORDER BY period`,
  )).map(row => row.period).filter((period): period is string => typeof period === "string" && validPeriod(period));
  // Same lock as BIO imports and draft saves, oldest month first.
  for (const period of periods) await db.query("SELECT pg_advisory_xact_lock(hashtext($1::text), $2::integer)", ["stock_products_bio", Number(period.replace("-", ""))]);
  periods.reverse();

  const reports = new Map<string, Report>();
  const report = async (period: string): Promise<Report> => {
    const known = reports.get(period);
    if (known) return known;
    const stored = await readBioReport(db, period);
    const all = parseStoredRows({ ok: true, rows: stored }, period);
    const stock = all.flatMap((row, index) => row.kind === "stock" && !isStockTotalRow(row)
      ? [{ id: stored[index].id, period, row, before: row.summary.remaining_quantity.text.trim(), changed: false }] : []);
    const loaded = { all, stock };
    reports.set(period, loaded);
    return loaded;
  };

  for (const posting of old) {
    const entry = periods.includes(posting.period) ? (await report(posting.period)).stock.find(value => value.id === posting.documentId) : undefined;
    if (entry) move(entry, posting.code, posting.field, posting.day, `-${posting.quantity}`);
    else if (order) throw replacedError(PAGE, posting.code);
  }

  const postings: FinishedGoodsStockPosting[] = [];
  if (order && field) {
    if (periods.length === 0) throw new FinishedGoodsStockError(`ยังไม่มีข้อมูล${PAGE}`);
    const lookup = await readStockLookup(client, order);
    for (const item of order.items) {
      const codes = lookup.codes(item);
      let entry: Entry | undefined;
      for (const period of periods) {
        const matches = (await report(period)).stock.filter(value => codes.includes(codeKey(value.row.item.code.text)));
        if (matches.length > 0) { entry = pickRow(PAGE, item, matches, value => value.row.item.name.text); break; }
      }
      const added = !entry;
      entry ??= await addRow(db, order, item, periods[0], await report(periods[0]));
      lookup.checkUnit(PAGE, item, entry.row.item.unit.text);
      const day = order.date.slice(0, 7) === entry.period ? Number(order.date.slice(8, 10)) : 0;
      const remainingBefore = entry.row.summary.remaining_quantity.text;
      move(entry, item.code, field, day, item.quantity);
      postings.push({ code: item.code, period: entry.period, day, field, quantity: item.quantity, documentId: entry.id, remainingBefore, remainingAfter: entry.row.summary.remaining_quantity.text, ...(added ? { added: true as const } : {}) });
    }
  }

  for (const entry of [...reports.values()].flatMap(value => value.stock).filter(value => value.changed)) {
    const { row } = entry;
    assertBalance(PAGE, row.item.code.text.trim(), entry.before, row.summary.remaining_quantity.text, { remark: row.remark.text, opening: row.summary.balance_quantity.text });
    const updated = await db.query(
      `UPDATE foliar_fertilizer.r_stock_document_lines l SET source_data=$2::json, updated_at=now()
       FROM foliar_fertilizer.m_stock_documents d
       WHERE l.document_id=d.id AND d.id=$1::bigint AND d.source_group_code=$3 AND d.document_type='SNAPSHOT'
         AND d.status='CONFIRMED' AND d.customer_id IS NULL AND l.line_no=1 AND l.item_id IS NULL AND l.owner_kind='UNKNOWN'
       RETURNING l.id::text AS id`,
      [entry.id, JSON.stringify(row), stockGroup(entry.period)],
    );
    if (updated.length !== 1) throw new Error("FG_BIO_STOCK_WRITE_MISMATCH");
  }
  return postings;
}

// Same shape as a product typed into the BIO page by hand.
async function addRow(db: StockWriteQueries, order: StockOrder, item: FinishedGoodsItem, period: string, report: Report): Promise<Entry> {
  const blank = newDraftRow(STOCK_SHEET, report.all);
  if (blank.kind !== "stock") throw new Error("FG_BIO_STOCK_WRITE_MISMATCH");
  const row: StockRow = {
    ...blank,
    item: { ...blank.item, code: { text: item.code }, name: { text: item.name }, unit: { text: order.unitNames[item.unit] ?? "" } },
    remark: { text: addedRemark(order) },
  };
  const saved = await db.query(
    `WITH added AS (INSERT INTO foliar_fertilizer.m_stock_documents(document_type,document_date,source_group_code,status) VALUES('SNAPSHOT',$1::date,$2,'CONFIRMED') RETURNING id)
     INSERT INTO foliar_fertilizer.r_stock_document_lines(document_id,line_no,item_id,owner_kind,owner_customer_id,source_sheet_name,source_data,note)
     SELECT id,1,NULL,'UNKNOWN',NULL,$3,$4::json,$5 FROM added RETURNING document_id::text AS id`,
    [`${period}-01`, stockGroup(period), STOCK_SHEET, JSON.stringify(row), row.remark.text],
  );
  const id = saved[0]?.id;
  if (saved.length !== 1 || typeof id !== "string") throw new Error("FG_BIO_STOCK_WRITE_MISMATCH");
  const entry: Entry = { id, period, row, before: "", changed: false };
  report.all.push(row);
  report.stock.push(entry);
  return entry;
}

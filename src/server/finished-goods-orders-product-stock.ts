import type { PoolClient } from "pg";
import {
  blankStockProductsDaily, blankStockProductsSummary,
  type StockProductsDailyEntry, type StockProductsSummaryField,
} from "../features/stock_products/stock_products_domain.ts";
import { addToStockCell } from "../features/stock_products_bio/stock_products_bio_totals.ts";
import type { FinishedGoodsItem, FinishedGoodsOrder, FinishedGoodsProductPosting } from "../features/finished-goods-orders/finished-goods-order-domain.ts";
import {
  addedRemark, assertBalance, FinishedGoodsStockError, pickRow, readStockLookup, replacedError, rowsFor, sameStockEffect, stockField,
  type StockField, type StockOrder,
} from "./finished-goods-orders-stock-shared.ts";

const PAGE = "สต็อกสินค้า";
type Source = Record<string, unknown> & { daily?: StockProductsDailyEntry[] };
type LineRow = { id: string; period: string; code: string; name: string; unit: string; remark: string; source_data: Source };
type Line = LineRow & { before: string };

// The company finished products listed on /stock_products. An Excel import cancels the earlier snapshots of its month.
const LINES = `FROM foliar_fertilizer.m_stock_documents d
  JOIN foliar_fertilizer.r_stock_document_lines l ON l.document_id=d.id
  JOIN foliar_fertilizer.m_stock_items i ON i.id=l.item_id
  WHERE d.document_type='SNAPSHOT' AND d.status='CONFIRMED' AND i.item_type='FG' AND i.is_active AND l.owner_kind='COMPANY' AND d.document_date IS NOT NULL`;
const COLUMNS = "l.id::text AS id, to_char(d.document_date,'YYYY-MM') AS period, btrim(COALESCE(i.item_code,'')) AS code, i.name, btrim(i.stock_unit) AS unit, COALESCE(l.note,'') AS remark, l.source_data";

function plus(value: unknown, delta: string, code: string): string {
  const cell = typeof value === "string" ? value.trim() : "";
  const sum = addToStockCell({ text: cell === "-" ? "" : cell }, delta);
  if (sum === null) throw new FinishedGoodsStockError(`ยอดใน${PAGE} รหัส ${code} ไม่ใช่ตัวเลข กรุณาตรวจสอบหน้า${PAGE}`);
  return sum;
}
const negate = (value: string) => (value.startsWith("-") ? value.slice(1) : `-${value}`);
const cellText = (source: Source, field: StockProductsSummaryField) => { const value = source[field]; return typeof value === "string" ? value.trim() : ""; };

// The sheet keeps summary and daily cells separately and never recalculates one from the other, so both move by the same amount.
function move({ source_data: source, period }: Line, code: string, field: StockField, date: string, delta: string): void {
  // A blank คงเหลือ is worked out from the other cells first; a filled one only moves by the order's amount.
  if (["", "-"].includes(cellText(source, "remaining_quantity"))) {
    let remaining = "0";
    for (const key of ["balance_quantity", "received_in", "received_return"] as const) remaining = plus(source[key], remaining, code);
    for (const key of ["issued_customer", "issued_promotion", "issued_office_sample", "issued_other"] as const) remaining = plus(remaining, negate(plus(source[key], "0", code)), code);
    source.remaining_quantity = remaining;
  }
  source[field] = plus(source[field], delta, code);
  source.remaining_quantity = plus(source.remaining_quantity, field === "received_in" ? delta : negate(delta), code);
  if (cellText(source, field).startsWith("-")) throw new FinishedGoodsStockError(`ยอดใน${PAGE} รหัส ${code} น้อยกว่าจำนวนที่ต้องคืน กรุณาตรวจสอบหน้า${PAGE}`);
  // A daily column exists only for the days of the sheet's own month.
  if (date.slice(0, 7) !== period) return;
  const daily = Array.isArray(source.daily) ? source.daily : [];
  const values = { ...(daily.find(entry => entry.date === date)?.values ?? blankStockProductsDaily()) };
  const amount = plus(values[field], delta, code);
  values[field] = amount === "0" ? "" : amount;
  source.daily = [...daily.filter(entry => entry.date !== date), ...(Object.values(values).some(value => value.trim() !== "") ? [{ date, values }] : [])]
    .sort((left, right) => left.date.localeCompare(right.date));
}

/**
 * Moves the order's "product" rows on /stock_products and undoes what its earlier save moved. `full` null means delete.
 * A product is posted to the newest month that lists it, or added to the newest month when none does.
 * The caller owns the transaction.
 */
export async function syncFinishedGoodsProductStock(client: PoolClient, full: StockOrder | null, previous?: FinishedGoodsOrder): Promise<FinishedGoodsProductPosting[]> {
  const order = full && rowsFor("product", full);
  const old = previous?.productPostings ?? [];
  if (order && previous && sameStockEffect(rowsFor("product", previous), order)) return old;
  const field = order && order.items.length > 0 ? stockField(order) : null;
  if (!field && old.length === 0) return [];

  // Same lock as the /stock_products writers, oldest month first.
  const { rows: periods } = await client.query<{ key: number; first: string }>(`SELECT DISTINCT to_char(d.document_date,'YYYYMM')::integer AS key, to_char(d.document_date,'YYYY-MM-01') AS first ${LINES} ORDER BY key`);
  for (const { key } of periods) await client.query("SELECT pg_advisory_xact_lock(hashtext($1::text), $2::integer)", ["stock_products", key]);

  const lines = new Map<string, Line>();
  const load = (row: LineRow): Line => {
    const known = lines.get(row.id);
    if (known) return known;
    const line = { ...row, before: cellText(row.source_data, "remaining_quantity") };
    lines.set(row.id, line);
    return line;
  };

  for (const posting of old) {
    const { rows: [row] } = await client.query<LineRow>(`SELECT ${COLUMNS} ${LINES} AND l.id=$1::bigint FOR UPDATE OF l`, [posting.lineId]);
    if (row) move(load(row), posting.code, posting.field, posting.date, `-${posting.quantity}`);
    else if (order) throw replacedError(PAGE, posting.code);
  }

  const postings: FinishedGoodsProductPosting[] = [];
  if (order && field) {
    const newest = periods.at(-1);
    if (!newest) throw new FinishedGoodsStockError(`ยังไม่มีข้อมูล${PAGE}`);
    const lookup = await readStockLookup(client, order);
    for (const item of order.items) {
      const { rows } = await client.query<LineRow>(`SELECT ${COLUMNS} ${LINES} AND upper(btrim(i.item_code))=ANY($1::text[]) ORDER BY d.document_date DESC, l.id FOR UPDATE OF l`, [lookup.codes(item)]);
      const added = rows.length === 0;
      const line = load(added ? await addLine(client, order, item, newest.first) : pickRow(PAGE, item, rows.filter(row => row.period === rows[0].period), row => row.name));
      lookup.checkUnit(PAGE, item, line.unit);
      const remainingBefore = cellText(line.source_data, "remaining_quantity");
      move(line, item.code, field, order.date, item.quantity);
      postings.push({ code: item.code, lineId: line.id, period: line.period, date: order.date, field, quantity: item.quantity, remainingBefore, remainingAfter: cellText(line.source_data, "remaining_quantity"), ...(added ? { added: true as const } : {}) });
    }
  }

  for (const line of lines.values()) {
    assertBalance(PAGE, line.code, line.before, cellText(line.source_data, "remaining_quantity"), { remark: line.remark, opening: cellText(line.source_data, "balance_quantity") });
    const { rowCount } = await client.query("UPDATE foliar_fertilizer.r_stock_document_lines SET source_data=$2::json, updated_at=now() WHERE id=$1::bigint", [line.id, JSON.stringify(line.source_data)]);
    if (rowCount !== 1) throw new Error("FG_PRODUCT_STOCK_WRITE_MISMATCH");
  }
  return postings;
}

// Same records as a product added on the /stock_products page: one item, one snapshot, one line.
async function addLine(client: PoolClient, order: StockOrder, item: FinishedGoodsItem, periodDate: string): Promise<LineRow> {
  const unit = order.unitNames[item.unit] ?? "";
  const source: Source = { ...blankStockProductsSummary(), daily: [] };
  const { rows: [saved] } = await client.query<{ id: string }>(
    `WITH item AS (INSERT INTO foliar_fertilizer.m_stock_items(item_code,name,added_date,stock_unit,item_type) VALUES($1,$2,$3::date,$4,'FG') RETURNING id),
       added AS (INSERT INTO foliar_fertilizer.m_stock_documents(document_type,document_date,status) VALUES('SNAPSHOT',$5::date,'CONFIRMED') RETURNING id)
     INSERT INTO foliar_fertilizer.r_stock_document_lines(document_id,line_no,item_id,owner_kind,source_data,note)
     SELECT added.id,1,item.id,'COMPANY',$6::json,$7 FROM added,item RETURNING id::text AS id`,
    [item.code, item.name, order.date, unit, periodDate, JSON.stringify(source), addedRemark(order)],
  );
  if (!saved) throw new Error("FG_PRODUCT_STOCK_WRITE_MISMATCH");
  return { id: saved.id, period: periodDate.slice(0, 7), code: item.code, name: item.name, unit, remark: addedRemark(order), source_data: source };
}

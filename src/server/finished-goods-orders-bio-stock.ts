import "server-only";
import type { StockWriteQueries } from "../../app/api/stock/_lib/stock-write-database.ts";
import { stockGroup, validPeriod, type StockRow } from "../features/stock_products_bio/stock_products_bio_domain.ts";
import { parseStoredRows } from "../features/stock_products_bio/stock_products_bio_client.ts";
import { addToStockCell, isStockTotalRow, recalcStockRow } from "../features/stock_products_bio/stock_products_bio_totals.ts";
import type { FinishedGoodsItem, FinishedGoodsStockPosting } from "../features/finished-goods-orders/finished-goods-order-domain.ts";
import { readBioReport } from "./stock-products-bio/repository.ts";

export class BioStockPostingError extends Error {}

type Direction = 1 | -1;
type Target = { period: string; day: number | null; field: "received_in" | "issued_customer"; items: readonly { code: string; quantity: string }[] };

// Stock is continuous: periods only group the BIO screen. A product is posted to the most recent period that has its code.
async function periodsByCode(db: StockWriteQueries, codes: readonly string[]): Promise<Map<string, string>> {
  const periods = await db.query(
    `SELECT DISTINCT to_char(d.document_date,'YYYY-MM') AS period FROM foliar_fertilizer.m_stock_documents d
     WHERE d.document_type='SNAPSHOT' AND d.status='CONFIRMED' AND d.customer_id IS NULL AND d.source_group_code LIKE 'stock_products_bio:stock:%'
     ORDER BY period DESC`,
    [],
  );
  const found = new Map<string, string>();
  for (const entry of periods) {
    const period = entry.period;
    if (typeof period !== "string" || !validPeriod(period)) continue;
    const stored = await readBioReport(db, period);
    const present = new Set(parseStoredRows({ ok: true, rows: stored }, period).flatMap(row => row.kind === "stock" ? [row.item.code.text.trim()] : []));
    for (const code of codes) if (!found.has(code) && present.has(code)) found.set(code, period);
    if (found.size === codes.length) break;
  }
  if (periods.length === 0) throw new BioStockPostingError("ยังไม่มีข้อมูลสต็อกสินค้า BIO");
  return found;
}

// direction 1 adds the quantity to the field, -1 takes it back out (used when an order is edited or deleted).
// Stock may never go negative.
async function applyToBioStock(db: StockWriteQueries, target: Target, direction: Direction): Promise<FinishedGoodsStockPosting[]> {
  const { period, day, field } = target;
  // Same lock as BIO imports and draft saves.
  await db.query("SELECT pg_advisory_xact_lock(hashtext($1::text), $2::integer)", ["stock_products_bio", Number(period.replace("-", ""))]);
  const stored = await readBioReport(db, period);
  const rows = parseStoredRows({ ok: true, rows: stored }, period);
  const stock = rows.map((row, index) => ({ row, id: stored[index].id })).filter((entry): entry is { row: StockRow; id: string } => entry.row.kind === "stock" && !isStockTotalRow(entry.row));
  if (stock.length === 0) throw new BioStockPostingError("ยังไม่มีข้อมูลสต็อกสินค้า BIO");

  const totals = new Map<string, string>();
  for (const item of target.items) {
    const sum = addToStockCell({ text: totals.get(item.code) ?? "0" }, item.quantity);
    if (sum === null) throw new BioStockPostingError(`จำนวนของรหัส ${item.code} ไม่ถูกต้อง`);
    totals.set(item.code, sum);
  }

  const postings: FinishedGoodsStockPosting[] = [];
  for (const [code, quantity] of totals) {
    const matches = stock.filter(entry => entry.row.item.code.text.trim() === code);
    if (matches.length === 0) throw new BioStockPostingError(`ไม่พบรหัส ${code} ในสต็อกสินค้า BIO`);
    if (matches.length > 1) throw new BioStockPostingError(`รหัส ${code} ซ้ำกันในสต็อกสินค้า BIO`);
    const { row, id } = matches[0];
    const delta = direction === 1 ? quantity : `-${quantity}`;
    const daily = day === null ? undefined : row.daily.find(entry => entry.day === day);
    const dailyValue = daily ? addToStockCell(daily.values[field], delta) : null;
    const summaryValue = addToStockCell(row.summary[field], delta);
    if ((day !== null && (!daily || dailyValue === null)) || summaryValue === null) throw new BioStockPostingError(`ยอดในสต็อกสินค้า BIO ของรหัส ${code} ไม่ใช่ตัวเลข กรุณาตรวจสอบหน้าสต็อกสินค้า BIO`);
    if (summaryValue.startsWith("-") || (dailyValue !== null && dailyValue.startsWith("-"))) throw new BioStockPostingError(`ยอดในสต็อกสินค้า BIO ของรหัส ${code} น้อยกว่าจำนวนที่ต้องคืน กรุณาตรวจสอบหน้าสต็อกสินค้า BIO`);
    // Edited cells become plain values, as in the BIO editor. คงเหลือ is recalculated from the amounts.
    const next: StockRow = recalcStockRow({
      ...row,
      summary: { ...row.summary, [field]: { text: summaryValue } },
      daily: dailyValue === null ? row.daily : row.daily.map(entry => entry.day === day ? { ...entry, values: { ...entry.values, [field]: { text: dailyValue } } } : entry),
    });
    const remaining = next.summary.remaining_quantity.text;
    if (remaining.startsWith("-") || addToStockCell(next.summary.remaining_quantity, "0") === null) throw new BioStockPostingError(`สต็อกสินค้า BIO รหัส ${code} คงเหลือ ${row.summary.remaining_quantity.text || "0"} ไม่พอสำหรับ ${quantity}`);
    const updated = await db.query(
      `UPDATE foliar_fertilizer.r_stock_document_lines l SET source_data=$2::json, updated_at=now()
       FROM foliar_fertilizer.m_stock_documents d
       WHERE l.document_id=d.id AND d.id=$1::bigint AND d.source_group_code=$3 AND d.document_type='SNAPSHOT'
         AND d.status='CONFIRMED' AND d.customer_id IS NULL AND l.line_no=1 AND l.item_id IS NULL AND l.owner_kind='UNKNOWN'
       RETURNING l.id::text AS id`,
      [id, JSON.stringify(next), stockGroup(period)],
    );
    if (updated.length !== 1) throw new Error("FG_BIO_STOCK_WRITE_MISMATCH");
    postings.push({ code, period, day: day ?? 0, field, quantity, documentId: id, remainingBefore: row.summary.remaining_quantity.text, remainingAfter: remaining });
  }
  return postings;
}

// Posts a finished goods order to the stock_products_bio snapshot that holds each product.
// "stock" adds the quantity as received_in; "order" removes it as issued_customer.
// Day 0 in a posting means no daily column was touched (order date outside that period).
// The caller owns the transaction, so the order and the stock change commit together.
export async function postFinishedGoodsToBioStock(db: StockWriteQueries, input: { date: string; mode: "stock" | "order"; items: readonly FinishedGoodsItem[] }): Promise<FinishedGoodsStockPosting[]> {
  const codes = [...new Set(input.items.map(item => item.code))];
  const periods = await periodsByCode(db, codes);
  const missing = codes.find(code => !periods.has(code));
  if (missing !== undefined) throw new BioStockPostingError(`ไม่พบรหัส ${missing} ในสต็อกสินค้า BIO`);
  const byPeriod = new Map<string, FinishedGoodsItem[]>();
  for (const item of input.items) { const period = periods.get(item.code)!; byPeriod.set(period, [...(byPeriod.get(period) ?? []), item]); }
  const postings: FinishedGoodsStockPosting[] = [];
  for (const [period, items] of byPeriod) {
    // The daily column is only meaningful when the order date falls in that period's month.
    const day = input.date.slice(0, 7) === period ? Number(input.date.slice(8, 10)) : null;
    postings.push(...await applyToBioStock(db, { period, day, field: input.mode === "stock" ? "received_in" : "issued_customer", items }, 1));
  }
  return postings;
}

// Undoes earlier postings (same period, field and day) when an order is edited or deleted.
export async function reverseFinishedGoodsBioPostings(db: StockWriteQueries, postings: readonly FinishedGoodsStockPosting[]): Promise<void> {
  const groups = new Map<string, FinishedGoodsStockPosting[]>();
  for (const posting of postings) { const key = `${posting.period}|${posting.field}|${posting.day}`; groups.set(key, [...(groups.get(key) ?? []), posting]); }
  for (const group of groups.values()) {
    const first = group[0];
    await applyToBioStock(db, { period: first.period, day: first.day === 0 ? null : first.day, field: first.field, items: group.map(p => ({ code: p.code, quantity: p.quantity })) }, -1);
  }
}

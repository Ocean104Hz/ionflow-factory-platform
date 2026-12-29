import "server-only";
import type { PoolClient } from "pg";
import { isManualMaterial } from "../features/product-production-orders-v1/order-materials.ts";
import type { MaterialStockPosting, MaterialStockResult } from "../features/product-production-orders-v1/types";
import type { FormulaMaterialSnapshot } from "../features/production-flow/production-flow-domain.ts";
import { addToStockCell } from "../features/stock_products_bio/stock_products_bio_totals.ts";
import { blankStockRmMovement, type StockRmRow } from "../features/stock_rm_ff/stock_rm_ff_domain.ts";

export class MaterialStockError extends Error {}

type SourceData = Pick<StockRmRow, "summary" | "daily"> & Record<string, unknown>;
type StockLine = { id: string; code: string; data: SourceData; changed: boolean };

// The code list writes RM-1001 where the Stock RM FF workbook writes 1001.
const codeKey = (code: string) => code.trim().toUpperCase().replace(/^RM-/, "");

// The workbook keeps raw materials by weight, in kilograms.
const kilograms: Record<string, number> = {
  "กก": 1, "กิโลกรัม": 1, "กิโล": 1, kg: 1, kgs: 1, kilogram: 1,
  "กรัม": 0.001, "ก": 0.001, g: 0.001, gram: 0.001,
  "มก": 0.000001, "มิลลิกรัม": 0.000001, mg: 0.000001,
  "ตัน": 1000, ton: 1000, tonne: 1000,
};

/** Kilograms as plain decimal text (to the milligram), or null when the unit is not a weight. */
export function stockWeight(quantity: number, unit: string): string | null {
  const factor = kilograms[unit.trim().toLowerCase().replace(/\./g, "")];
  return factor === undefined ? null : (quantity * factor).toFixed(6).replace(/\.?0+$/, "");
}

function move(line: StockLine, date: string, quantity: string, direction: 1 | -1): string {
  const issued = direction === 1 ? quantity : `-${quantity}`;
  const returned = direction === 1 ? `-${quantity}` : quantity;
  const add = (text: string, delta: string) => {
    const next = addToStockCell({ text }, delta);
    if (next === null) throw new MaterialStockError(`ยอดในสต๊อก RM ของรหัส ${line.code} ไม่ใช่ตัวเลข กรุณาตรวจสอบหน้าสต๊อก RM`);
    return next;
  };
  const { summary, daily } = line.data;
  const entry = daily.find((item) => item.date === date) ?? { date, values: blankStockRmMovement() };
  const dayIssued = add(entry.values.issued_for_production, issued);
  if (dayIssued.startsWith("-"))
    throw new MaterialStockError(`ยอดจ่ายผลิตในสต๊อก RM ของรหัส ${line.code} น้อยกว่าจำนวนที่ต้องคืน กรุณาตรวจสอบหน้าสต๊อก RM`);
  const closing = add(summary.closing_weight, returned);
  line.data = {
    ...line.data,
    summary: {
      ...summary,
      issued_weight: add(summary.issued_weight, issued),
      total_issued_for_production: add(summary.total_issued_for_production, issued),
      total_issued_weight: add(summary.total_issued_weight, issued),
      closing_weight: closing,
    },
    daily: [...daily.filter((item) => item.date !== date), { date, values: { ...entry.values, issued_for_production: dayIssued } }]
      .sort((left, right) => left.date.localeCompare(right.date)),
  };
  line.changed = true;
  return closing;
}

/**
 * Gives back what the order took before, then issues its current raw materials from the monthly Stock RM FF sheet.
 * The caller owns the transaction, so the order and the stock change are saved together or not at all.
 */
export async function moveMaterialStock(
  client: PoolClient,
  date: string,
  materials: readonly FormulaMaterialSnapshot[],
  earlier: readonly MaterialStockPosting[] = [],
): Promise<MaterialStockResult> {
  const result: MaterialStockResult = { stockPostings: [], stockSkipped: [], stockShort: [] };
  const wanted = new Map<string, { name: string; quantity: string }>();
  for (const item of materials) {
    // Packaging stores, pending-packing products and typed rows such as water are not raw material stock.
    if (isManualMaterial(item.materialId) || /^(?:cust-mat|rem-mat|pend-pack):/.test(item.materialId) || !item.code.trim()) {
      result.stockSkipped.push({ name: item.name, reason: "ไม่ใช่รายการในสต๊อก RM" });
      continue;
    }
    const quantity = stockWeight(item.quantity, item.unit);
    if (quantity === null || quantity === "0") {
      result.stockSkipped.push({ name: item.name, reason: quantity === null ? `หน่วย ${item.unit} แปลงเป็นกิโลกรัมไม่ได้` : "ปริมาณน้อยเกินไป" });
      continue;
    }
    const key = codeKey(item.code);
    wanted.set(key, { name: item.name, quantity: addToStockCell({ text: wanted.get(key)?.quantity ?? "0" }, quantity)! });
  }
  if (!wanted.size && !earlier.length) return result;

  const month = date.slice(0, 7);
  // Same lock as saving and importing on the Stock RM FF page.
  await client.query("SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext($1::text), $2::integer)",
    ["stock_rm_ff_month", (Number(month.slice(0, 4)) + 543) * 100 + Number(month.slice(5))]);
  const { rows } = await client.query<{ id: string; code: string; data: SourceData }>(`
    SELECT l.id::text AS id, i.item_code AS code, l.source_data AS data
    FROM foliar_fertilizer.m_stock_documents d
    JOIN foliar_fertilizer.r_stock_document_lines l ON l.document_id = d.id
    JOIN foliar_fertilizer.m_stock_items i ON i.id = l.item_id
    WHERE d.document_type = 'SNAPSHOT' AND d.source_group_code = 'stock_rm_ff_month'
      AND d.document_date = $1::date AND d.status = 'CONFIRMED'
      AND i.item_type = 'RM' AND i.is_active = true AND l.owner_kind = 'COMPANY'
    ORDER BY l.id FOR UPDATE OF l`, [`${month}-01`]);
  const lines: StockLine[] = rows.map((row) => ({ ...row, changed: false }));

  for (const posting of earlier) {
    // An Excel import replaces the sheet's lines, and the earlier issue went with the old ones.
    const line = lines.find((item) => item.id === posting.lineId);
    if (line) move(line, posting.date, posting.quantity, -1);
  }
  for (const [key, { name, quantity }] of wanted) {
    const matches = lines.filter((line) => codeKey(line.code) === key);
    if (matches.length !== 1) {
      result.stockSkipped.push({ name, reason: matches.length ? `รหัส ${key} ซ้ำในสต๊อก RM` : `ไม่พบรหัส ${key} ในสต๊อก RM เดือนนี้` });
      continue;
    }
    const [line] = matches;
    const available = line.data.summary.closing_weight.trim() || "0";
    // A shortage only warns: the order is saved and the balance goes below zero.
    if (move(line, date, quantity, 1).startsWith("-")) result.stockShort.push(`${name} ต้องใช้ ${quantity} กก. คงเหลือ ${available} กก.`);
    result.stockPostings.push({ lineId: line.id, code: line.code, name, date, quantity });
  }

  for (const line of lines) {
    if (!line.changed) continue;
    const saved = await client.query(`UPDATE foliar_fertilizer.r_stock_document_lines
      SET source_data = $2::json, updated_at = clock_timestamp() WHERE id = $1::bigint`, [line.id, JSON.stringify(line.data)]);
    if (saved.rowCount !== 1) throw new Error("RM_STOCK_WRITE_MISMATCH");
  }
  return result;
}

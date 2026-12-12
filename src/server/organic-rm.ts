import "server-only";
import type { PoolClient } from "pg";
import type { EffervescentMaterialLedgerSheet } from "../features/effervescent_material_ledger/effervescent_material_ledger_domain.ts";
import type { OrganicExtractionMaterialLedgerSheet } from "../features/organic_extraction_material_ledger/organic_extraction_material_ledger_domain.ts";
import {
  blankStockRmMovement, sumStockRmCells, type StockRmRow,
} from "../features/stock_rm_ff/stock_rm_ff_domain.ts";

export type RmLedger = EffervescentMaterialLedgerSheet | OrganicExtractionMaterialLedgerSheet;
export class RmPostingError extends Error {}

function sum(...cells: string[]) {
  const result = sumStockRmCells(cells, false);
  if (!result) throw new RmPostingError("ตรวจสอบรูปแบบจำนวนใน Stock RM");
  return result;
}

function quantity(value: string) {
  return sum(value.trim().replaceAll(",", "").replace(/^-/, "").replace(/^0+(?=\d)/, ""));
}

function movements(sheet?: RmLedger) {
  if (!sheet) return [];
  const date = ("record_date" in sheet ? sheet.record_date : sheet.document_date).trim();
  return sheet.rows.flatMap((row) => {
    const code = "code" in row ? row.code : row.material_code;
    if (code === "WIP-PDAM-01") return [];
    const values = {
      received_weight: quantity(row.received),
      issued_for_production: quantity("production_use" in row ? row.production_use : row.issued_for_production),
      issued_adjustment: quantity("adjustment" in row ? row.adjustment : row.issued_adjustment),
      issued_discarded: quantity("discarded" in row ? row.discarded : row.issued_waste),
    };
    if (Object.values(values).every((value) => value === "0")) return [];
    if (!/^(kg\.?|กก\.?|กิโลกรัม)$/i.test(row.unit.trim()))
      throw new RmPostingError(`กรุณาระบุหน่วยของ ${code} เป็นกิโลกรัมก่อนลง Stock RM`);
    return [{ date, code, row: "no" in row ? row.no : row.row_number, values }];
  });
}

type Movement = ReturnType<typeof movements>[number];
type Source = Pick<StockRmRow, "daily" | "summary"> & {
  organic_postings?: Record<string, Movement & { kind: string }>;
};

function applyMovement(data: Source, movement: Movement, reverse: boolean) {
  const { date, values } = movement;
  let day = data.daily.find((entry) => entry.date === date);
  if (!day) {
    if (reverse) throw new RmPostingError(`ไม่พบยอดเดิมของ ${movement.code} วันที่ ${date}`);
    day = { date, values: blankStockRmMovement() };
    data.daily.push(day);
    data.daily.sort((a, b) => a.date.localeCompare(b.date));
  }
  const signed = (value: string) => reverse ? "-" + value : value;
  const received = signed(values.received_weight);
  const issued = signed(sum(values.issued_for_production, values.issued_adjustment, values.issued_discarded));
  const s = data.summary;
  // Imported summary cells can have independent balances. Only fill gaps from daily data.
  const baseline = (field: keyof typeof values) => sum(...data.daily.map((entry) => entry.values[field]));
  const oldReceived = s.received_weight || s.total_received_weight || baseline("received_weight");
  const oldIssued = s.issued_weight || s.total_issued_weight || sum(
    s.total_issued_for_production || baseline("issued_for_production"),
    s.total_issued_adjustment || baseline("issued_adjustment"),
    s.total_issued_discarded || baseline("issued_discarded"),
  );
  const combined = s.combined_weight || sum(s.opening_weight, oldReceived);
  if (values.received_weight !== "0") {
    s.received_weight = sum(oldReceived, received);
    s.combined_weight = sum(combined, received);
  }
  if (issued !== "0" && issued !== "-0") {
    s.issued_weight = sum(oldIssued, issued);
    s.total_issued_weight = sum(s.total_issued_weight || oldIssued, issued);
  }
  s.closing_weight = sum(s.closing_weight || sum(combined, oldIssued.startsWith("-") ? oldIssued.slice(1) : "-" + oldIssued),
    received, reverse ? issued.slice(1) : "-" + issued);
  for (const field of Object.keys(values) as (keyof typeof values)[]) {
    if (values[field] === "0") continue;
    const total = `total_${field}` as const;
    const delta = signed(values[field]);
    s[total] = sum(s[total] || (field === "received_weight" ? oldReceived : baseline(field)), delta);
    day.values[field] = sum(day.values[field], delta);
  }
}

// Called inside the organic document transaction, with the same period lock as Stock RM.
export async function postOrganicRm(client: PoolClient, kind: string, id: string, previous?: RmLedger, next?: RmLedger) {
  const changes = [
    ...movements(previous).map((movement) => ({ movement, reverse: true })),
    ...movements(next).map((movement) => ({ movement, reverse: false })),
  ];
  const months = [...new Set(changes.map(({ movement }) => movement.date.slice(0, 7)))].sort();
  for (const month of months) {
    const [year, number] = month.split("-").map(Number);
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1::text), $2::integer)",
      ["stock_rm_ff_month", (year + 543) * 100 + number]);
  }
  for (const month of months) {
    const entries = changes.filter(({ movement }) => movement.date.startsWith(month));
    const codes = entries.flatMap(({ movement }) => [movement.code, movement.code.replace(/^RM-/, "")]);
    const { rows } = await client.query<{ id: string; code: string; source_data: Source }>(
      `SELECT l.id::text AS id, btrim(i.item_code) AS code, l.source_data
       FROM foliar_fertilizer.m_stock_documents d
       JOIN foliar_fertilizer.r_stock_document_lines l ON l.document_id = d.id
       JOIN foliar_fertilizer.m_stock_items i ON i.id = l.item_id
       WHERE d.document_type='SNAPSHOT' AND d.source_group_code='stock_rm_ff_month'
         AND d.document_date=$1::date AND d.status='CONFIRMED'
         AND i.item_type='RM' AND i.is_active=true AND l.owner_kind='COMPANY'
         AND btrim(i.item_code)=ANY($2::text[])
       ORDER BY l.id FOR UPDATE OF d,l,i`, [month + "-01", codes]);
    for (const { movement, reverse } of entries) {
      const matches = rows.filter(({ code }) => code === movement.code || "RM-" + code === movement.code);
      if (matches.length !== 1)
        throw new RmPostingError(`${matches.length ? "พบรหัสซ้ำ" : "ไม่พบรหัส"} ${movement.code} ใน Stock RM งวด ${month}`);
      const data = matches[0].source_data;
      const links = data.organic_postings ??= {};
      if (reverse) {
        if (!links[id] || links[id].kind !== kind)
          throw new RmPostingError(`ไม่พบรายการอ้างอิงเดิมของ ${movement.code} ใน Stock RM งวด ${month}`);
        applyMovement(data, links[id], true);
        delete links[id];
      } else {
        if (links[id]) throw new RmPostingError("เอกสารนี้ลง Stock RM แล้ว กรุณาโหลดประวัติใหม่");
        applyMovement(data, movement, false);
        links[id] = { kind, ...movement };
      }
    }
    for (const row of rows) {
      const result = await client.query(
        `UPDATE foliar_fertilizer.r_stock_document_lines
         SET source_data=$2::json, updated_at=clock_timestamp() WHERE id=$1::bigint`,
        [row.id, JSON.stringify(row.source_data)]);
      if (result.rowCount !== 1) throw new RmPostingError("ปรับ Stock RM ไม่สำเร็จ กรุณาโหลดข้อมูลใหม่");
    }
  }
}

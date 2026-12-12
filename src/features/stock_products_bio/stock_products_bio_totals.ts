import {
  ITEM_FIELDS, SUMMARY_FIELDS, STOCK_SHEET,
  type PreviewRow, type SourceCell, type StockRow,
} from "./stock_products_bio_domain.ts";

export type StockSummaryField = typeof SUMMARY_FIELDS[number];
export type StockTotals = Record<StockSummaryField, string | null>;

// An unnumbered product with a description is NOT a footer. Retain it for review.
// The source BIO total has no identity fields and formulas across F:P.
// No fixed source row number, and never classify a manually added row as a footer.
export function isStockTotalRow(row: PreviewRow): boolean {
  return row.kind === "stock" && row.source_sheet_name === STOCK_SHEET && row.origin !== "manual" &&
    ITEM_FIELDS.every(key => emptyCell(row.item[key])) && emptyCell(row.remark) &&
    row.unmapped.every(entry => emptyCell(entry.cell)) &&
    SUMMARY_FIELDS.every(key => Boolean(row.summary[key].formula?.trim()));
}
function emptyCell(cell: SourceCell): boolean {
  return cell.text.trim() === "" && cell.formula === undefined && cell.error === undefined;
}

type Decimal = { coefficient: bigint; scale: number };
const zero: Decimal = { coefficient: BigInt(0), scale: 0 };

// Exact decimal arithmetic over source text. Do not use parseFloat (partial parsing)
// or silently coerce nonnumeric data, formula errors, or a missing cache to zero.
function decimal(cell: SourceCell): Decimal | null {
  if (cell.error !== undefined) return null;
  const raw = cell.text.trim();
  if (raw === "") return cell.formula === undefined ? zero : null;
  if (raw.length > 400) return null;
  const match = /^([+-]?)(?:(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d*))?|\.(\d+))(?:[eE]([+-]?\d+))?$/.exec(raw);
  if (!match) return null;
  const whole = (match[2] ?? "0").replace(/,/g, "");
  const fraction = match[3] ?? match[4] ?? "";
  const exponent = Number(match[5] ?? 0);
  if (!Number.isSafeInteger(exponent) || Math.abs(exponent) > 400) return null;
  const scale = fraction.length - exponent;
  const coefficient = BigInt(`${match[1] === "-" ? "-" : ""}${whole}${fraction}`);
  return scale < 0 ? { coefficient: coefficient * BigInt(10) ** BigInt(-scale), scale: 0 } : { coefficient, scale };
}
function add(left: Decimal, right: Decimal): Decimal {
  const scale = Math.max(left.scale, right.scale);
  return { coefficient: left.coefficient * BigInt(10) ** BigInt(scale - left.scale) + right.coefficient * BigInt(10) ** BigInt(scale - right.scale), scale };
}
function text(value: Decimal): string {
  const negative = value.coefficient < BigInt(0);
  const digits = (negative ? -value.coefficient : value.coefficient).toString().padStart(value.scale + 1, "0");
  const whole = value.scale ? digits.slice(0, -value.scale) : digits;
  const fraction = value.scale ? digits.slice(-value.scale).replace(/0+$/, "") : "";
  return `${negative ? "-" : ""}${whole}${fraction ? `.${fraction}` : ""}`;
}
function summaryRecord(read: (key: StockSummaryField) => string | null): StockTotals {
  return Object.fromEntries(SUMMARY_FIELDS.map(key => [key, read(key)])) as StockTotals;
}

// Caller passes all rows for the intended total (whole report or all filtered rows, never just one page).
// SO rows and source footer rows must not be counted as products.
export function calculateStockTotals(rows: readonly PreviewRow[]): StockTotals {
  const items = rows.filter((row): row is StockRow => row.kind === "stock" && !isStockTotalRow(row));
  return summaryRecord(key => {
    let total = zero;
    for (const row of items) {
      const value = decimal(row.summary[key]);
      if (value === null) return null;
      total = add(total, value);
    }
    return text(total);
  });
}
export function sourceStockTotals(row: StockRow): StockTotals {
  return summaryRecord(key => {
    const value = decimal(row.summary[key]);
    return value === null ? null : text(value);
  });
}
export function compareStockTotals(actual: StockTotals, expected: StockTotals): "match" | "different" | "unverified" {
  if (SUMMARY_FIELDS.some(key => actual[key] === null || expected[key] === null)) return "unverified";
  return SUMMARY_FIELDS.every(key => actual[key] === expected[key]) ? "match" : "different";
}
export function formatStockTotal(value: string | null): string {
  if (value === null) return "ตรวจสอบ";
  const [whole, fraction] = value.split(".");
  return `${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}${fraction ? `.${fraction}` : ""}`;
}
// Exact decimal add for stock postings. Returns null when the cell is not a plain number.
export function addToStockCell(cell: SourceCell, delta: string): string | null {
  const base = decimal(cell); const change = decimal({ text: delta });
  return base === null || change === null ? null : text(add(base, change));
}

// Automatic stock arithmetic, so users never calculate by hand:
//   daily columns -> summary received/issued (only when that field has daily entries)
//   คงเหลือ = (ยอด + รับเข้า + รับคืน) - (จ่ายลูกค้า + ส่งเสริมการขาย + ออฟฟิศตัวอย่าง + อื่น ๆ)
//   ชำรุด is recorded on its own and is not part of คงเหลือ.
//   ผลต่าง  = ตรวจนับ - คงเหลือ (blank until ตรวจนับ is entered)
const DAILY_TO_SUMMARY = ["received_in", "received_return", "issued_customer", "issued_promotion", "issued_office_sample", "issued_other", "damaged"] as const;
const PLUS: readonly StockSummaryField[] = ["balance_quantity", "received_in", "received_return"];
const MINUS: readonly StockSummaryField[] = ["issued_customer", "issued_promotion", "issued_office_sample", "issued_other"];
function negate(value: Decimal): Decimal { return { coefficient: -value.coefficient, scale: value.scale }; }
function keep(previous: SourceCell, next: string | null): SourceCell {
  if (next === null) return previous;
  const current = decimal(previous);
  return current !== null && text(current) === next && previous.formula === undefined ? previous : { text: next };
}
// A typed "-" means empty (as in the Excel sheet), but it stays invalid in the strict totals above.
function amount(cell: SourceCell): Decimal | null { return decimal(cell.text.trim() === "-" ? { text: "" } : cell); }
// When `previous` is given (an edit), a changed daily cell moves its summary field by the same difference,
// so amounts typed straight into the summary are never lost. Without it only คงเหลือ/ผลต่าง are derived.
export function recalcStockRow(row: StockRow, previous?: StockRow): StockRow {
  const summary = { ...row.summary };
  if (previous && previous.kind === "stock") {
    for (const key of DAILY_TO_SUMMARY) {
      let change: Decimal | null = zero;
      for (const entry of row.daily) {
        const before = previous.daily.find(old => old.day === entry.day)?.values[key];
        if (before === undefined || before.text === entry.values[key].text) continue;
        const now = amount(entry.values[key]); const was = amount(before);
        change = change && now && was ? add(change, add(now, negate(was))) : null;
      }
      if (change === null || change.coefficient === BigInt(0)) continue;
      const base = amount(summary[key]);
      if (base) summary[key] = { text: text(add(base, change)) };
    }
  }
  let remaining: Decimal | null = zero;
  for (const key of PLUS) { const value = amount(summary[key]); remaining = remaining && value && add(remaining, value); }
  for (const key of MINUS) { const value = amount(summary[key]); remaining = remaining && value && add(remaining, negate(value)); }
  if (remaining) {
    summary.remaining_quantity = keep(summary.remaining_quantity, text(remaining));
    if (summary.physical_count.text.trim() === "") summary.count_difference = keep(summary.count_difference, "");
    else { const counted = amount(summary.physical_count); if (counted) summary.count_difference = keep(summary.count_difference, text(add(counted, negate(remaining)))); }
  }
  return { ...row, summary };
}

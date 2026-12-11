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

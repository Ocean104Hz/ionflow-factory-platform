import {
  isValidStockMaterialNumber,
  type StockMaterialRow,
  type StockMaterialSummaryField,
} from "./stock_remaining_materials_ff_domain";

/**
 * Remaining Materials FF: UI MOCK ONLY.
 *
 * Read the stored Excel snapshot for the currently displayed month/rows.
 * No recalculation, subtotal lines, merged units or database writes.
 * Unit prices are intentionally excluded from any summation.
 */
export interface StockRemainingMaterialsFfAmount {
  /** Null means all cells are blank, or at least one source value is invalid. */
  value: number | null;
  invalidCount: number;
}

export interface StockRemainingMaterialsFfUnitSummary {
  unit: string | null;
  itemCount: number;
  opening: StockRemainingMaterialsFfAmount;
  purchased: StockRemainingMaterialsFfAmount;
  transferred: StockRemainingMaterialsFfAmount;
  issued: StockRemainingMaterialsFfAmount;
  closing: StockRemainingMaterialsFfAmount;
  purchasedValue: StockRemainingMaterialsFfAmount;
  transferredValue: StockRemainingMaterialsFfAmount;
  issuedProduction: StockRemainingMaterialsFfAmount;
  issuedDamaged: StockRemainingMaterialsFfAmount;
  issuedBio: StockRemainingMaterialsFfAmount;
  issuedOther: StockRemainingMaterialsFfAmount;
}


const UNIT_COMPARATOR = new Intl.Collator("th-TH", {
  numeric: true,
  sensitivity: "variant",
});

/** Refuse partial totals instead of silently ignoring invalid cells. */
export function sumStockRemainingMaterialsFfColumn(
  rows: readonly StockMaterialRow[],
  field: StockMaterialSummaryField,
): StockRemainingMaterialsFfAmount {
  let total = 0;
  let hasValue = false;
  let invalidCount = 0;

  for (const row of rows) {
    const raw: unknown = row.summary[field];

    if (typeof raw !== "string") {
      invalidCount += 1;
      continue;
    }

    const value = raw.trim();
    if (value === "") {
      continue;
    }

    const numericValue = Number(value);
    if (!isValidStockMaterialNumber(value) || !Number.isFinite(numericValue)) {
      invalidCount += 1;
      continue;
    }

    total += numericValue;
    hasValue = true;
  }

  if (!Number.isFinite(total)) {
    invalidCount += 1;
  }

  return {
    value: invalidCount > 0 || !hasValue ? null : total,
    invalidCount,
  };
}

/**
 * Group by the Excel unit exactly, without silently merging e.g. กก. / ก.ก.
 * Missing unit cells are grouped as null, never counted with known units.
 */
export function summarizeStockRemainingMaterialsFfRows(
  rows: readonly StockMaterialRow[],
): StockRemainingMaterialsFfUnitSummary[] {
  const grouped = new Map<string | null, StockMaterialRow[]>();

  for (const row of rows) {
    const unit = row.item.unit?.trim() ? row.item.unit : null;
    const group = grouped.get(unit) ?? [];
    group.push(row);
    grouped.set(unit, group);
  }

  return Array.from(grouped, ([unit, unitRows]) => ({
    unit,
    itemCount: unitRows.length,
    opening: sumStockRemainingMaterialsFfColumn(unitRows, "opening_quantity"),
    purchased: sumStockRemainingMaterialsFfColumn(unitRows, "purchased_quantity"),
    transferred: sumStockRemainingMaterialsFfColumn(
      unitRows,
      "transfer_received_quantity",
    ),
    issued: sumStockRemainingMaterialsFfColumn(unitRows, "total_issued_quantity"),
    closing: sumStockRemainingMaterialsFfColumn(unitRows, "closing_quantity"),
    purchasedValue: sumStockRemainingMaterialsFfColumn(unitRows, "purchased_value"),
    transferredValue: sumStockRemainingMaterialsFfColumn(
      unitRows,
      "transfer_received_value",
    ),
    issuedProduction: sumStockRemainingMaterialsFfColumn(
      unitRows,
      "issued_for_production",
    ),
    issuedDamaged: sumStockRemainingMaterialsFfColumn(unitRows, "issued_damaged"),
    issuedBio: sumStockRemainingMaterialsFfColumn(unitRows, "issued_to_bio"),
    issuedOther: sumStockRemainingMaterialsFfColumn(unitRows, "issued_other"),
  })).sort((left, right) => {
    if (left.unit === null) return 1;
    if (right.unit === null) return -1;
    return UNIT_COMPARATOR.compare(left.unit, right.unit);
  });
}

export function StockRemainingMaterialsFfSummary() {
  return <section aria-label="สรุปวัสดุคงเหลือ FF" className="min-w-0 space-y-4" />;
}

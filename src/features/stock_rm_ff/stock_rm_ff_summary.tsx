import {
  isValidStockRmNumber,
  type StockRmRow,
  type StockRmSummaryField,
} from "./stock_rm_ff_domain";

/**
 * Stock RM FF: UI MOCK ONLY.
 *
 * Each total reads its own saved Excel column from the currently visible rows.
 * It does not recalculate balances, sum average prices, or combine source
 * columns that merely look equivalent (such as the main and Sum sections).
 * Blank cells are not interpreted as entered zeroes.
 */

export interface StockRmSummaryAmount {
  /** null = no populated cells, or a populated cell was invalid. */
  value: number | null;
  invalidCount: number;
}

export interface StockRmSummaryPair {
  weight: StockRmSummaryAmount;
  value: StockRmSummaryAmount;
}

type MainGroup = "opening" | "received" | "combined" | "issued" | "closing";

export interface StockRmSummaryTotals {
  itemCount: number;
  main: Record<MainGroup, StockRmSummaryPair>;
  sumReceived: StockRmSummaryPair;
  sumIssuedProduction: StockRmSummaryAmount;
  sumIssuedAdjustment: StockRmSummaryAmount;
  sumIssuedDiscarded: StockRmSummaryAmount;
  sumIssuedTotal: StockRmSummaryAmount;
}

/** Never show a partial total if any source cell is invalid. */
export function sumStockRmColumns(
  rows: readonly StockRmRow[],
  fields: readonly StockRmSummaryField[],
): StockRmSummaryAmount {
  let total = 0;
  let hasNumber = false;
  let invalidCount = 0;

  for (const row of rows) {
    for (const field of fields) {
      const raw = row.summary[field];

      if (typeof raw !== "string") {
        invalidCount += 1;
        continue;
      }

      const text = raw.trim();
      if (text === "") {
        continue;
      }

      const number = Number(text);
      if (!isValidStockRmNumber(text) || !Number.isFinite(number)) {
        invalidCount += 1;
        continue;
      }

      total += number;
      hasNumber = true;
    }
  }

  if (!Number.isFinite(total)) {
    invalidCount += 1;
  }

  return {
    value: invalidCount > 0 || !hasNumber ? null : total,
    invalidCount,
  };
}

function sumPair(
  rows: readonly StockRmRow[],
  weightField: StockRmSummaryField,
  valueField: StockRmSummaryField,
): StockRmSummaryPair {
  return {
    weight: sumStockRmColumns(rows, [weightField]),
    value: sumStockRmColumns(rows, [valueField]),
  };
}

/** Only rows after the active search filter should be passed in. */
export function summarizeStockRmRows(
  rows: readonly StockRmRow[],
): StockRmSummaryTotals {
  return {
    itemCount: rows.length,
    main: {
      opening: sumPair(rows, "opening_weight", "opening_value"),
      received: sumPair(rows, "received_weight", "received_value"),
      combined: sumPair(rows, "combined_weight", "combined_value"),
      issued: sumPair(rows, "issued_weight", "issued_value"),
      closing: sumPair(rows, "closing_weight", "closing_value"),
    },
    // The separate Sum columns are shown independently, not added to main.
    sumReceived: sumPair(rows, "total_received_weight", "total_received_value"),
    sumIssuedProduction: sumStockRmColumns(rows, ["total_issued_for_production"]),
    sumIssuedAdjustment: sumStockRmColumns(rows, ["total_issued_adjustment"]),
    sumIssuedDiscarded: sumStockRmColumns(rows, ["total_issued_discarded"]),
    sumIssuedTotal: sumStockRmColumns(rows, ["total_issued_weight"]),
  };
}

export function StockRmSummary() {
  return <section aria-label="สรุป Stock RM FF" className="min-w-0 space-y-4" />;
}

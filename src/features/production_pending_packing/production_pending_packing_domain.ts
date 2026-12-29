
/**
 * Production Pending Packing
 * Frontend domain types and helpers.
 * No API or database integration.
 */

/* -------------------------------------------------------------------------- */
/* Period configuration                                                       */
/* -------------------------------------------------------------------------- */

export const PRODUCTION_PENDING_PACKING_MONTHS = [
  1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12,
] as const;

export type ProductionPendingPackingMonth =
  (typeof PRODUCTION_PENDING_PACKING_MONTHS)[number];

export const PRODUCTION_PENDING_PACKING_ANNUAL_YEARS = [
  2568, 2569,
] as const;

export const PRODUCTION_PENDING_PACKING_MONTHLY_YEAR = 2569;

export const PRODUCTION_PENDING_PACKING_OPENING_DATE =
  "2026-01-01";

export type ProductionPendingPackingPeriod =
  | {
      view: "YEAR";
      year_be:
        (typeof PRODUCTION_PENDING_PACKING_ANNUAL_YEARS)[number];
    }
  | {
      view: "MONTH";
      year_be: typeof PRODUCTION_PENDING_PACKING_MONTHLY_YEAR;
      month: ProductionPendingPackingMonth;
    };

/* -------------------------------------------------------------------------- */
/* Month labels                                                               */
/* -------------------------------------------------------------------------- */

export const PRODUCTION_PENDING_PACKING_MONTH_LABELS: Record<
  ProductionPendingPackingMonth,
  string
> = {
  1: "มกราคม",
  2: "กุมภาพันธ์",
  3: "มีนาคม",
  4: "เมษายน",
  5: "พฤษภาคม",
  6: "มิถุนายน",
  7: "กรกฎาคม",
  8: "สิงหาคม",
  9: "กันยายน",
  10: "ตุลาคม",
  11: "พฤศจิกายน",
  12: "ธันวาคม",
};

/* -------------------------------------------------------------------------- */
/* Usage fields                                                               */
/* -------------------------------------------------------------------------- */

export const PRODUCTION_PENDING_PACKING_USAGE_FIELDS = [
  "used_for_production",
  "used_for_packaging",
  "other_issues",
  "transfer_kan_1",
  "transfer_kan_3",
  "transfer_ico",
  "transfer_bio",
] as const;

export type ProductionPendingPackingUsageField =
  (typeof PRODUCTION_PENDING_PACKING_USAGE_FIELDS)[number];

export const PRODUCTION_PENDING_PACKING_SUMMARY_FIELDS = [
  "received_quantity",
  ...PRODUCTION_PENDING_PACKING_USAGE_FIELDS,
  "closing_balance",
] as const;

export type ProductionPendingPackingSummaryField =
  (typeof PRODUCTION_PENDING_PACKING_SUMMARY_FIELDS)[number];

/* -------------------------------------------------------------------------- */
/* Field labels                                                               */
/* -------------------------------------------------------------------------- */

export const PRODUCTION_PENDING_PACKING_FIELD_LABELS: Record<
  ProductionPendingPackingSummaryField,
  string
> = {
  received_quantity: "รับเข้า (+)",
  used_for_production: "ใช้ผลิต",
  used_for_packaging: "บรรจุสินค้า",
  other_issues: "อื่น ๆ",
  transfer_kan_1: "โอน กาญ 1",
  transfer_kan_3: "โอน กาญ 3",
  transfer_ico: "โอน ICO",
  transfer_bio: "โอน BIO",
  closing_balance: "ยอดคงเหลือ",
};

/* -------------------------------------------------------------------------- */
/* Data types                                                                 */
/* -------------------------------------------------------------------------- */

export type ProductionPendingPackingUsageValues = Record<
  ProductionPendingPackingUsageField,
  string
>;

export type ProductionPendingPackingSummaryValues =
  ProductionPendingPackingUsageValues & {
    received_quantity: string;
    closing_balance: string;
  };

export interface ProductionPendingPackingRecord
  extends ProductionPendingPackingSummaryValues {
  id: string;

  production_order_id: string;
  document_no: string;
  production_date: string;

  code_new: string | null;
  code_old: string | null;

  product_name: string;
  unit: string;

  created_at: string;
  updated_at: string;
}

export interface ProductionPendingPackingRow
  extends ProductionPendingPackingRecord {
  no: number;
}

export interface ProductionPendingPackingSheet {
  id: string;
  period: ProductionPendingPackingPeriod;
  rows: ProductionPendingPackingRow[];
}

/* -------------------------------------------------------------------------- */
/* API types                                                                  */
/* -------------------------------------------------------------------------- */

export interface ProductionPendingPackingDateRange {
  start_date: string;
  end_date: string;
}

export interface ProductionPendingPackingGetResponse {
  ok: true;
  opening_date: string;
  period: ProductionPendingPackingDateRange;
  records: ProductionPendingPackingRecord[];
  count: number;
}

export interface ProductionPendingPackingUsageInput
  extends ProductionPendingPackingUsageValues {
  production_order_id: string;
}

export interface ProductionPendingPackingUpdateResponse {
  ok: true;
  message: string;
  record: ProductionPendingPackingRecord;
}

export interface ProductionPendingPackingErrorResponse {
  ok: false;
  message: string;
}

/* -------------------------------------------------------------------------- */
/* Filters                                                                    */
/* -------------------------------------------------------------------------- */

export interface ProductionPendingPackingFilters {
  period: ProductionPendingPackingPeriod;
  search: string;
}

export type ProductionPendingPackingValidationErrors = Record<
  string,
  string
>;

export const DEFAULT_PRODUCTION_PENDING_PACKING_FILTERS:
  ProductionPendingPackingFilters = {
    period: {
      view: "MONTH",
      year_be: PRODUCTION_PENDING_PACKING_MONTHLY_YEAR,
      month: 1,
    },
    search: "",
  };

/* -------------------------------------------------------------------------- */
/* Blank values                                                               */
/* -------------------------------------------------------------------------- */

export function blankProductionPendingPackingUsage():
  ProductionPendingPackingUsageValues {
  return {
    used_for_production: "0",
    used_for_packaging: "0",
    other_issues: "0",
    transfer_kan_1: "0",
    transfer_kan_3: "0",
    transfer_ico: "0",
    transfer_bio: "0",
  };
}

export function blankProductionPendingPackingSummary():
  ProductionPendingPackingSummaryValues {
  return {
    received_quantity: "0",
    ...blankProductionPendingPackingUsage(),
    closing_balance: "0",
  };
}

export function blankProductionPendingPackingUsageInput(
  productionOrderId = "",
): ProductionPendingPackingUsageInput {
  return {
    production_order_id: productionOrderId,
    ...blankProductionPendingPackingUsage(),
  };
}

/* -------------------------------------------------------------------------- */
/* Period helpers                                                             */
/* -------------------------------------------------------------------------- */

export function productionPendingPackingPeriodKey(
  period: ProductionPendingPackingPeriod,
): string {
  if (period.view === "YEAR") {
    return `YEAR-${period.year_be}`;
  }

  return `MONTH-${period.year_be}-${String(period.month).padStart(2, "0")}`;
}

export function productionPendingPackingPeriodLabel(
  period: ProductionPendingPackingPeriod,
): string {
  if (period.view === "YEAR") {
    return `ปี ${period.year_be}`;
  }

  return `${PRODUCTION_PENDING_PACKING_MONTH_LABELS[period.month]} ${period.year_be}`;
}

export function productionPendingPackingDateRange(
  period: ProductionPendingPackingPeriod,
): ProductionPendingPackingDateRange {
  const year = period.year_be - 543;

  if (period.view === "YEAR") {
    return {
      start_date: `${year}-01-01`,
      end_date: `${year}-12-31`,
    };
  }

  const month = String(period.month).padStart(2, "0");

  const lastDay = new Date(
    Date.UTC(year, period.month, 0),
  ).getUTCDate();

  return {
    start_date: `${year}-${month}-01`,
    end_date: `${year}-${month}-${String(lastDay).padStart(2, "0")}`,
  };
}

/* -------------------------------------------------------------------------- */
/* Sheet helpers                                                              */
/* -------------------------------------------------------------------------- */

export function blankProductionPendingPackingSheet(
  period: ProductionPendingPackingPeriod,
): ProductionPendingPackingSheet {
  return {
    id: productionPendingPackingPeriodKey(period),
    period: { ...period },
    rows: [],
  };
}

export function createProductionPendingPackingSheet(
  period: ProductionPendingPackingPeriod,
  records: readonly ProductionPendingPackingRecord[],
): ProductionPendingPackingSheet {
  return {
    id: productionPendingPackingPeriodKey(period),
    period: { ...period },

    rows: records.map((record, index) => ({
      ...record,
      no: index + 1,
    })),
  };
}

/* -------------------------------------------------------------------------- */
/* Usage input helpers                                                        */
/* -------------------------------------------------------------------------- */

export function createProductionPendingPackingUsageInput(
  record: ProductionPendingPackingRecord,
): ProductionPendingPackingUsageInput {
  return {
    production_order_id: record.production_order_id,

    used_for_production: record.used_for_production,
    used_for_packaging: record.used_for_packaging,
    other_issues: record.other_issues,

    transfer_kan_1: record.transfer_kan_1,
    transfer_kan_3: record.transfer_kan_3,
    transfer_ico: record.transfer_ico,
    transfer_bio: record.transfer_bio,
  };
}

/* -------------------------------------------------------------------------- */
/* Search helpers                                                             */
/* -------------------------------------------------------------------------- */

export function filterProductionPendingPackingRows(
  rows: readonly ProductionPendingPackingRow[],
  search: string,
): ProductionPendingPackingRow[] {
  const keyword = search.trim().toLowerCase();

  const filtered = keyword
    ? rows.filter((row) => {
        const searchableValues = [
          row.document_no,
          row.code_new,
          row.code_old,
          row.product_name,
          row.unit,
          row.production_date,
        ];

        return searchableValues.some((value) =>
          (value ?? "").toLowerCase().includes(keyword),
        );
      })
    : rows;

  return filtered.map((row, index) => ({
    ...row,
    no: index + 1,
  }));
}

/* -------------------------------------------------------------------------- */
/* Usage validation                                                           */
/* -------------------------------------------------------------------------- */

export function validateProductionPendingPackingUsage(
  input: ProductionPendingPackingUsageInput,
): ProductionPendingPackingValidationErrors {
  const errors: ProductionPendingPackingValidationErrors = {};

  if (!input.production_order_id.trim()) {
    errors.production_order_id =
      "กรุณาเลือกใบสั่งผลิต";
  }

  for (const field of PRODUCTION_PENDING_PACKING_USAGE_FIELDS) {
    const value = input[field].trim();

    if (
      value.length > 100 ||
      !/^\d+(?:\.\d+)?$/.test(value)
    ) {
      errors[field] =
        "กรุณาระบุจำนวนที่ไม่ติดลบ";
    }
  }

  return errors;
}

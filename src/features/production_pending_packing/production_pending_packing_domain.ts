
/**
 * Production Pending Packing
 * Frontend domain types and helpers.
 * No API or database integration.
 */

export const PRODUCTION_PENDING_PACKING_MONTHS = [
  1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12,
] as const;

export type ProductionPendingPackingMonth =
  (typeof PRODUCTION_PENDING_PACKING_MONTHS)[number];

export const PRODUCTION_PENDING_PACKING_ANNUAL_YEARS = [
  2568, 2569,
] as const;

export const PRODUCTION_PENDING_PACKING_MONTHLY_YEAR = 2569;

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
/* Months                                                                     */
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
/* Movement fields                                                            */
/* -------------------------------------------------------------------------- */

export const PRODUCTION_PENDING_PACKING_MOVEMENT_FIELDS = [
  "received",
  "used_for_production",
  "used_for_packaging",
  "other_issues",
  "transfer_kan_1",
  "transfer_kan_3",
  "transfer_ico",
  "transfer_bio",
] as const;

export type ProductionPendingPackingMovementField =
  (typeof PRODUCTION_PENDING_PACKING_MOVEMENT_FIELDS)[number];


export const PRODUCTION_PENDING_PACKING_OPENING_DATE =
  "2026-01-01";

export const PRODUCTION_PENDING_PACKING_MANUAL_FIELDS = [
  "used_for_production",
  "used_for_packaging",
  "other_issues",
  "transfer_kan_1",
  "transfer_kan_3",
  "transfer_ico",
  "transfer_bio",
] as const satisfies readonly ProductionPendingPackingMovementField[];

export type ProductionPendingPackingManualField =
  (typeof PRODUCTION_PENDING_PACKING_MANUAL_FIELDS)[number];

export type ProductionPendingPackingManualMovementType =
  | "OPENING_BALANCE"
  | Uppercase<ProductionPendingPackingManualField>;

export const PRODUCTION_PENDING_PACKING_MANUAL_TYPE_MAP: Record<
  ProductionPendingPackingManualField,
  ProductionPendingPackingManualMovementType
> = {
  used_for_production: "USED_FOR_PRODUCTION",
  used_for_packaging: "USED_FOR_PACKAGING",
  other_issues: "OTHER_ISSUES",
  transfer_kan_1: "TRANSFER_KAN_1",
  transfer_kan_3: "TRANSFER_KAN_3",
  transfer_ico: "TRANSFER_ICO",
  transfer_bio: "TRANSFER_BIO",
};


export const PRODUCTION_PENDING_PACKING_SUMMARY_FIELDS = [
  "opening_balance",
  ...PRODUCTION_PENDING_PACKING_MOVEMENT_FIELDS,
  "closing_balance",
] as const;

export type ProductionPendingPackingSummaryField =
  (typeof PRODUCTION_PENDING_PACKING_SUMMARY_FIELDS)[number];

export const PRODUCTION_PENDING_PACKING_FIELD_LABELS: Record<
  ProductionPendingPackingSummaryField,
  string
> = {
  opening_balance: "ยอดยกมา",
  received: "รับเข้า (+)",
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

export type ProductionPendingPackingMovementValues = Record<
  ProductionPendingPackingMovementField,
  string
>;

export type ProductionPendingPackingSummaryValues =
  ProductionPendingPackingMovementValues & {
    opening_balance: string;
    closing_balance: string;
  };

export interface ProductionPendingPackingItem {
  no: number;
  code_new: string;
  code_old: string | null;
  name: string;
}

export interface ProductionPendingPackingDailyEntry {
  date: string;
  values: ProductionPendingPackingMovementValues;
}

export interface ProductionPendingPackingYearMonthEntry {
  month: ProductionPendingPackingMonth;
  values: ProductionPendingPackingMovementValues;
}

export interface ProductionPendingPackingRow {
  item: ProductionPendingPackingItem;
  summary: ProductionPendingPackingSummaryValues;
  daily: ProductionPendingPackingDailyEntry[];
  year_months: ProductionPendingPackingYearMonthEntry[];
  remark: string;
}

export interface ProductionPendingPackingSheet {
  id: string;
  period: ProductionPendingPackingPeriod;
  rows: ProductionPendingPackingRow[];
}


export interface ProductionPendingPackingCreateInput {
  code_new: string;
  code_old: string;
  name: string;
  daily: ProductionPendingPackingDailyEntry[];
}

export interface ProductionPendingPackingManualCreateInput
  extends ProductionPendingPackingCreateInput {
  unit: string;
  opening_balance: string;
}

export interface ProductionPendingPackingMasterItem {
  id: string;
  code_new: string;
  code_old: string | null;
  name: string;
  unit: string;
  is_active: boolean;
}

export interface ProductionPendingPackingManualMovementInput {
  document_id: string;
  code_new: string;
  code_old: string | null;
  name: string;
  unit: string;
  movement_date: string;
  movement_type: ProductionPendingPackingManualMovementType;
  quantity: string;
  remark: string;
}

export interface ProductionPendingPackingBatchCreateInput {
  movements: ProductionPendingPackingManualMovementInput[];
}


export interface ProductionPendingPackingFilters {
  period: ProductionPendingPackingPeriod;
  search: string;
}

export type ProductionPendingPackingValidationErrors = Record<
  string,
  string
>;

/* -------------------------------------------------------------------------- */
/* Default values                                                             */
/* -------------------------------------------------------------------------- */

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

export function blankProductionPendingPackingMovement():
  ProductionPendingPackingMovementValues {
  return {
    received: "",
    used_for_production: "",
    used_for_packaging: "",
    other_issues: "",
    transfer_kan_1: "",
    transfer_kan_3: "",
    transfer_ico: "",
    transfer_bio: "",
  };
}

export function blankProductionPendingPackingSummary():
  ProductionPendingPackingSummaryValues {
  return {
    opening_balance: "",
    ...blankProductionPendingPackingMovement(),
    closing_balance: "",
  };
}

export function blankProductionPendingPackingCreateInput():
  ProductionPendingPackingCreateInput {
  return {
    code_new: "",
    code_old: "",
    name: "",
    daily: [],
  };
}

export function blankProductionPendingPackingManualCreateInput():
  ProductionPendingPackingManualCreateInput {
  return {
    ...blankProductionPendingPackingCreateInput(),
    unit: "",
    opening_balance: "",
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

/* -------------------------------------------------------------------------- */
/* Blank sheet                                                                */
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

/* -------------------------------------------------------------------------- */
/* Daily and monthly entries                                                  */
/* -------------------------------------------------------------------------- */

export function createProductionPendingPackingDailyEntries(
  yearBe: number,
  month: ProductionPendingPackingMonth,
): ProductionPendingPackingDailyEntry[] {
  const year = yearBe - 543;
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate();

  return Array.from({ length: days }, (_, index) => {
    const day = String(index + 1).padStart(2, "0");
    const monthText = String(month).padStart(2, "0");

    return {
      date: `${year}-${monthText}-${day}`,
      values: blankProductionPendingPackingMovement(),
    };
  });
}

export function createProductionPendingPackingYearMonths():
  ProductionPendingPackingYearMonthEntry[] {
  return PRODUCTION_PENDING_PACKING_MONTHS.map((month) => ({
    month,
    values: blankProductionPendingPackingMovement(),
  }));
}

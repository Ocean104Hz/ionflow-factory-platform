/* ---------------- Constants ---------------- */

export const STOCK_RAW_MATERIAL_CODES_FIELDS = [
  "code",
  "name",
  "category_code",
  "category_name",
] as const;

export const STOCK_RAW_MATERIAL_CODES_INITIAL_SHEET = "รหัส 69";

export const STOCK_RAW_MATERIAL_CODES_IMPORT_ACTIONS = [
  "insert",
  "update",
  "unchanged",
] as const;

/* ---------------- Types ---------------- */

export type StockRawMaterialCodeField =
  (typeof STOCK_RAW_MATERIAL_CODES_FIELDS)[number];

export type StockRawMaterialCodeImportAction =
  (typeof STOCK_RAW_MATERIAL_CODES_IMPORT_ACTIONS)[number];

export type StockRawMaterialCodeInput = {
  code: string;
  name: string;
  category_code: string;
  category_name: string;
};

export type StockRawMaterialCode = StockRawMaterialCodeInput & {
  is_active: boolean;
  created_at: string;
  updated_at: string;
};

export type StockRawMaterialCodeImportRow = StockRawMaterialCodeInput & {
  source_row: number;
  sheet_name: string;
};

export type StockRawMaterialCodeValidationErrors = Partial<
  Record<StockRawMaterialCodeField, string>
>;

/* ---------------- Import types ---------------- */

export type StockRawMaterialCodeImportIssue = {
  severity: "error" | "warning";
  code: string;
  message: string;
  source_row?: number;
  sheet_name?: string;
  cell?: string;
};

export type StockRawMaterialCodeImportPlanEntry = {
  row: StockRawMaterialCodeImportRow;
  action: StockRawMaterialCodeImportAction;
  existing: StockRawMaterialCode | null;
};

export type StockRawMaterialCodeImportSummary = {
  total_rows: number;
  insert_count: number;
  update_count: number;
  unchanged_count: number;
  warning_count: number;
  error_count: number;
};

export type StockRawMaterialCodeImportPreview = {
  file_name: string;
  sheet_name: string;
  summary: StockRawMaterialCodeImportSummary;
  entries: StockRawMaterialCodeImportPlanEntry[];
  issues: StockRawMaterialCodeImportIssue[];
  can_confirm: boolean;
  preview_token: string | null;
};

/* ---------------- Labels ---------------- */

export const STOCK_RAW_MATERIAL_CODES_FIELD_LABELS: Record<
  StockRawMaterialCodeField,
  string
> = {
  code: "รหัสวัตถุดิบ",
  name: "ชื่อวัตถุดิบ",
  category_code: "รหัสกลุ่มวัตถุดิบ",
  category_name: "ชื่อกลุ่มวัตถุดิบ",
};

export const STOCK_RAW_MATERIAL_CODES_ACTION_LABELS: Record<
  StockRawMaterialCodeImportAction,
  string
> = {
  insert: "เพิ่มใหม่",
  update: "อัปเดตข้อมูล",
  unchanged: "ข้อมูลไม่เปลี่ยนแปลง",
};

/* ---------------- Default values ---------------- */

export function blankStockRawMaterialCode(): StockRawMaterialCodeInput {
  return {
    code: "",
    name: "",
    category_code: "",
    category_name: "",
  };
}

export function blankStockRawMaterialCodeImportSummary(): StockRawMaterialCodeImportSummary {
  return {
    total_rows: 0,
    insert_count: 0,
    update_count: 0,
    unchanged_count: 0,
    warning_count: 0,
    error_count: 0,
  };
}

/* ---------------- Common validation ---------------- */

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isStockRawMaterialCodeText(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.trim() !== "" &&
    !value.includes("\0") &&
    !/[\uD800-\uDFFF]/u.test(value)
  );
}

function isDateTime(value: unknown): value is string {
  return typeof value === "string" && Number.isFinite(Date.parse(value));
}

/* ---------------- Input validation ---------------- */

export function isStockRawMaterialCodeInput(
  value: unknown,
): value is StockRawMaterialCodeInput {
  if (!isRecord(value)) {
    return false;
  }

  return STOCK_RAW_MATERIAL_CODES_FIELDS.every((field) =>
    isStockRawMaterialCodeText(value[field]),
  );
}

export function validateStockRawMaterialCodeInput(
  value: unknown,
): StockRawMaterialCodeValidationErrors {
  const errors: StockRawMaterialCodeValidationErrors = {};

  const input = isRecord(value) ? value : {};

  for (const field of STOCK_RAW_MATERIAL_CODES_FIELDS) {
    if (!isStockRawMaterialCodeText(input[field])) {
      errors[field] =
        `กรุณาระบุ${STOCK_RAW_MATERIAL_CODES_FIELD_LABELS[field]}ให้ถูกต้อง`;
    }
  }

  return errors;
}

/* ---------------- Database row validation ---------------- */

export function isStockRawMaterialCode(
  value: unknown,
): value is StockRawMaterialCode {
  if (!isRecord(value)) {
    return false;
  }

  return (
    typeof value.is_active === "boolean" &&
    isDateTime(value.created_at) &&
    isDateTime(value.updated_at) &&
    isStockRawMaterialCodeInput(value)
  );
}

/* ---------------- Excel row validation ---------------- */

export function isStockRawMaterialCodeImportRow(
  value: unknown,
): value is StockRawMaterialCodeImportRow {
  if (!isRecord(value)) {
    return false;
  }

  const sourceRow = value.source_row;

  return (
    typeof sourceRow === "number" &&
    Number.isSafeInteger(sourceRow) &&
    sourceRow > 0 &&
    isStockRawMaterialCodeText(value.sheet_name) &&
    isStockRawMaterialCodeInput(value)
  );
}

/* ---------------- Comparison ---------------- */

export function sameStockRawMaterialCode(
  left: StockRawMaterialCodeInput,
  right: StockRawMaterialCodeInput,
): boolean {
  return STOCK_RAW_MATERIAL_CODES_FIELDS.every(
    (field) => left[field] === right[field],
  );
}

export function resolveStockRawMaterialCodeImportAction(
  row: StockRawMaterialCodeInput,
  existing: ReadonlyMap<string, StockRawMaterialCode>,
): StockRawMaterialCodeImportAction {
  const current = existing.get(row.code);

  if (!current) {
    return "insert";
  }

  if (sameStockRawMaterialCode(row, current)) {
    return "unchanged";
  }

  return "update";
}

/* ---------------- Duplicate code detection ---------------- */

export function findDuplicateStockRawMaterialCodes(
  rows: readonly StockRawMaterialCodeInput[],
): string[] {
  const seen = new Set<string>();
  const duplicates = new Set<string>();

  for (const row of rows) {
    if (seen.has(row.code)) {
      duplicates.add(row.code);
    }

    seen.add(row.code);
  }

  return [...duplicates];
}
 
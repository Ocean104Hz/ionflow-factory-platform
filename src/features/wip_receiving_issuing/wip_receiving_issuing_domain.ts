import { formatThaiDate } from "../../lib/date/thai-date.ts";

/**
 * ข้อมูลและกฎพื้นฐานสำหรับบันทึกการรับ-จ่าย WIP รายวัน
 * Multiple documents may share a date; new forms use the date-effective registry.
 * The locked server transaction owns document order and authoritative openings.
 * คงรูปแบบเดิมไว้ระหว่างเปลี่ยนระบบและสำหรับเอกสารย้อนหลัง
 */

export const WIP_FORM_CODE = "FR-P2-14/Rev.00";

export type WipMasterItem = {
  readonly id: string;
  readonly name: string | null;
  readonly unit: "ลิตร" | "กก.";
};

/** Historical item order, used only for existing 11-row documents. */
export const WIP_LEGACY_MASTER_ITEMS = [
  { id: "wip-01", name: "อะซิโทน", unit: "ลิตร" },
  { id: "wip-02", name: "ปุ๋ยน้ำ", unit: "ลิตร" },
  { id: "wip-03", name: "B เงิน", unit: "ลิตร" },
  { id: "wip-04", name: "B ส้ม", unit: "ลิตร" },
  { id: "wip-05", name: "B แดง", unit: "ลิตร" },
  { id: "wip-06", name: "ไอเอส", unit: "ลิตร" },
  { id: "wip-07", name: "ไอเอสไรซ์", unit: "ลิตร" },
  { id: "wip-08", name: "พารา", unit: "ลิตร" },
  { id: "wip-09", name: "ไอเอ็มโอ", unit: "ลิตร" },
  { id: "wip-10", name: "ไบโอเอ็ม", unit: "ลิตร" },
  { id: "wip-11", name: "ไบโออาร์", unit: "ลิตร" },
] as const satisfies readonly WipMasterItem[];

/** Historical seven-row document layout. */
export const WIP_PREVIOUS_MASTER_ITEMS = [
  { id: "wip-12", name: "อะมิโน", unit: "ลิตร" },
  WIP_LEGACY_MASTER_ITEMS[2],
  WIP_LEGACY_MASTER_ITEMS[3],
  WIP_LEGACY_MASTER_ITEMS[4],
  WIP_LEGACY_MASTER_ITEMS[5],
  WIP_LEGACY_MASTER_ITEMS[6],
  { id: "wip-13", name: "มาคา", unit: "ลิตร" },
] as const satisfies readonly WipMasterItem[];

/** Compatibility layout only; dynamic documents use the database registry. */
export const WIP_MASTER_ITEMS = [
  ...WIP_PREVIOUS_MASTER_ITEMS,
  { id: "wip-14", name: "ผงอะมิโน", unit: "กก." },
] as const satisfies readonly WipMasterItem[];

type WipKnownMasterItem =
  | (typeof WIP_MASTER_ITEMS)[number]
  | (typeof WIP_LEGACY_MASTER_ITEMS)[number];

export type WipLegacyItemId = WipKnownMasterItem["id"];
export type WipItemId = WipLegacyItemId | `wip-db-${string}`;

export type WipSheetMasterItem = WipMasterItem & {
  readonly id: WipItemId;
};

/** A frozen identity/name/unit from the registry, not a mutable stock balance. */
export type WipRegisteredMasterItem = WipSheetMasterItem & {
  readonly name: string;
  readonly stock_item_id: string;
  readonly code_new: string;
  readonly code_old: string | null;
  readonly opening_date: string;
  readonly ledger_line_no: number;
};
export type WipSheetLayout = "current" | "previous" | "legacy";

// Existing form, paper and server templates still use these required fields.
// Keep this compatibility list until all callers support the expanded fields.
export const WIP_QUANTITY_FIELDS = [
  "opening_balance",
  "received",
  "issued_for_production",
  "issued_as_product",
  "transferred_out",
] as const;

/** Field names match the Stock WIP FF movement contract. */
export const WIP_TRANSFER_FIELDS = [
  "transfer_kan_1",
  "transfer_kan_3",
  "transfer_ico",
  "transfer_bio",
] as const;

export const WIP_ADDITIONAL_ISSUE_FIELDS = [
  ...WIP_TRANSFER_FIELDS,
  "other_issues",
] as const;

/** Full list for calculation, validation and upgraded callers. */
export const WIP_ALL_QUANTITY_FIELDS = [
  ...WIP_QUANTITY_FIELDS,
  ...WIP_ADDITIONAL_ISSUE_FIELDS,
] as const;

export type WipQuantityField = (typeof WIP_QUANTITY_FIELDS)[number];
export type WipRowField = WipQuantityField | "remark";
export type WipTransferField = (typeof WIP_TRANSFER_FIELDS)[number];
export type WipAdditionalIssueField =
  (typeof WIP_ADDITIONAL_ISSUE_FIELDS)[number];
export type WipAdditionalIssueValues = Record<WipAdditionalIssueField, string>;
export type WipAllQuantityField = (typeof WIP_ALL_QUANTITY_FIELDS)[number];
export type WipAllRowField = WipAllQuantityField | "remark";

export interface WipReceivingIssuingRow
  extends Record<WipRowField, string>, Partial<WipAdditionalIssueValues> {
  item_id: WipItemId;
}

/** Explicit opt-in for the expanded row format after its callers are updated. */
export function blankWipAdditionalIssues(): WipAdditionalIssueValues {
  return {
    transfer_kan_1: "",
    transfer_kan_3: "",
    transfer_ico: "",
    transfer_bio: "",
    other_issues: "",
  };
}

/** Missing optional fields belong to older documents, not to any destination. */
export function getWipQuantityValue(
  row: WipReceivingIssuingRow,
  field: WipAllQuantityField,
): string {
  const value = row[field];
  return typeof value === "string" ? value : "";
}

/** รูปแบบวันที่และเวลาใช้ string เหมือน Domain ของ Lab */
export interface WipReceivingIssuingSheet {
  id: string;
  // Missing on legacy documents created before number generation.
  doc_no?: string;
  document_date: string;
  prepared_by: string;
  checked_by: string;
  rows: WipReceivingIssuingRow[];
  // Absent on historical documents. The server must validate against the
  // authoritative registry, or the stored document for historical edits.
  master_items?: readonly WipRegisteredMasterItem[];
  created_at: string;
  updated_at: string;
}

export type WipErrors = Record<string, string>;

export interface WipHistoryFilters {
  search: string;
  from: string;
  to: string;
}

export const emptyWipFilters: WipHistoryFilters = {
  search: "",
  from: "",
  to: "",
};

/* ---------------- registry / document layout ---------------- */

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isDatabaseItemId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[1-9]\d{0,18}$/.test(value) &&
    (value.length < 19 || value <= "9223372036854775807")
  );
}

function isRegistryItemId(
  value: unknown,
  stockItemId: string,
): value is WipItemId {
  return (
    WIP_MASTER_ITEMS.some((item) => item.id === value) ||
    value === `wip-db-${stockItemId}`
  );
}

function isRegistryText(value: unknown, max: number): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= max &&
    value === value.trim() &&
    !value.includes("\0") &&
    !/[\r\n\t]/.test(value)
  );
}

function readRegisteredMasterItem(value: unknown): WipRegisteredMasterItem {
  if (!isRecord(value)) throw new Error("WIP_REGISTRY_INVALID_ITEM");
  const {
    id,
    stock_item_id,
    code_new,
    code_old,
    name,
    unit,
    opening_date,
    ledger_line_no,
  } = value;
  if (
    !isDatabaseItemId(stock_item_id) ||
    !isRegistryItemId(id, stock_item_id) ||
    !isRegistryText(code_new, 100) ||
    (code_old !== null && !isRegistryText(code_old, 100)) ||
    !isRegistryText(name, 300) ||
    (unit !== "ลิตร" && unit !== "กก.") ||
    typeof opening_date !== "string" ||
    opening_date < "0001-01-01" ||
    !isValidWipDate(opening_date) ||
    typeof ledger_line_no !== "number" ||
    !Number.isSafeInteger(ledger_line_no) ||
    ledger_line_no < 1 ||
    ledger_line_no > 2147483647
  ) {
    throw new Error("WIP_REGISTRY_INVALID_ITEM");
  }
  return {
    id,
    stock_item_id,
    code_new,
    code_old,
    name,
    unit,
    opening_date,
    ledger_line_no,
  };
}

/** Parse saved metadata; reject duplicates and unstable ordering. */
export function readWipDocumentMasterItems(
  value: unknown,
): WipRegisteredMasterItem[] {
  if (!Array.isArray(value)) throw new Error("WIP_REGISTRY_INVALID_LAYOUT");
  const items = (value as unknown[]).map(readRegisteredMasterItem);
  const ids = new Set<string>();
  const stockIds = new Set<string>();
  const codes = new Set<string>();
  let previousLineNo = 0;
  for (const item of items) {
    const code = item.code_new.toUpperCase();
    if (
      ids.has(item.id) ||
      stockIds.has(item.stock_item_id) ||
      codes.has(code) ||
      item.ledger_line_no <= previousLineNo
    ) {
      throw new Error("WIP_REGISTRY_DUPLICATE_OR_UNORDERED_ITEM");
    }
    ids.add(item.id);
    stockIds.add(item.stock_item_id);
    codes.add(code);
    previousLineNo = item.ledger_line_no;
  }
  return items;
}

/**
 * Accept the existing GET ?view=REGISTRY contract. Only items already opened
 * on the selected date belong to a new daily document. Never copy the
 * registry's original opening quantity into a later document's daily opening.
 */
export function readWipRegistryMasterItems(
  value: unknown,
  documentDate: string,
): WipRegisteredMasterItem[] {
  if (!isValidWipDate(documentDate) || !Array.isArray(value)) {
    throw new Error("WIP_REGISTRY_INVALID_RESPONSE");
  }
  const items = (value as unknown[]).map((entry) => {
    if (!isRecord(entry)) throw new Error("WIP_REGISTRY_INVALID_ITEM");
    return readRegisteredMasterItem({
      id: entry.wip_item_id,
      stock_item_id: entry.stock_item_id,
      code_new: entry.code_new,
      code_old: entry.code_old,
      name: entry.name,
      unit: entry.unit,
      opening_date: entry.opening_date,
      ledger_line_no: entry.ledger_line_no,
    });
  });
  items.sort((left, right) => left.ledger_line_no - right.ledger_line_no);
  // Validate every item, including those whose opening is in the future.
  return readWipDocumentMasterItems(items).filter(
    (item) => item.opening_date <= documentDate,
  );
}

function hasSameRowOrder(
  rows: readonly WipReceivingIssuingRow[],
  items: readonly WipSheetMasterItem[],
): boolean {
  return (
    rows.length === items.length &&
    items.every((item, index) => rows[index]?.item_id === item.id)
  );
}

function sameRegistryItems(left: unknown, right: unknown): boolean {
  try {
    return (
      JSON.stringify(readWipDocumentMasterItems(left)) ===
      JSON.stringify(readWipDocumentMasterItems(right))
    );
  } catch {
    return false;
  }
}

/** Existing documents retain their original identities, not today's list. */
export function getWipSheetMasterItems(
  sheet: Pick<WipReceivingIssuingSheet, "id" | "rows" | "master_items">,
): readonly WipSheetMasterItem[] {
  if (sheet.master_items !== undefined) {
    try {
      return readWipDocumentMasterItems(sheet.master_items);
    } catch {
      return [];
    }
  }
  if (sheet.id) {
    if (hasSameRowOrder(sheet.rows, WIP_LEGACY_MASTER_ITEMS)) {
      return WIP_LEGACY_MASTER_ITEMS;
    }
    if (hasSameRowOrder(sheet.rows, WIP_PREVIOUS_MASTER_ITEMS)) {
      return WIP_PREVIOUS_MASTER_ITEMS;
    }
  }
  return WIP_MASTER_ITEMS;
}

export function getWipItemDisplayName(
  itemId: WipItemId,
  items: readonly WipSheetMasterItem[] = [],
): string {
  const item =
    items.find((entry) => entry.id === itemId) ??
    WIP_MASTER_ITEMS.find((entry) => entry.id === itemId) ??
    WIP_LEGACY_MASTER_ITEMS.find((entry) => entry.id === itemId);
  return item?.name ?? "ไม่พบรายการ WIP";
}

export function getUnconfirmedWipItems(
  items: readonly WipSheetMasterItem[] = WIP_MASTER_ITEMS,
): WipItemId[] {
  return items.filter((item) => item.name === null).map((item) => item.id);
}

function blankWipRow(itemId: WipItemId): WipReceivingIssuingRow {
  // The existing server parser derives its required keys from this template.
  // Do not add optional issue keys here until that parser accepts older rows.
  return {
    item_id: itemId,
    opening_balance: "",
    received: "",
    issued_for_production: "",
    issued_as_product: "",
    transferred_out: "",
    remark: "",
  };
}

/** Compatibility factory for existing callers; no automatic balance copying. */
export function blankWipSheet(
  layout: WipSheetLayout = "current",
): WipReceivingIssuingSheet {
  const items =
    layout === "legacy"
      ? WIP_LEGACY_MASTER_ITEMS
      : layout === "previous"
        ? WIP_PREVIOUS_MASTER_ITEMS
        : WIP_MASTER_ITEMS;
  return {
    id: "",
    doc_no: "",
    document_date: "",
    prepared_by: "",
    checked_by: "",
    rows: items.map((item) => blankWipRow(item.id)),
    created_at: "",
    updated_at: "",
  };
}

/** New dynamic draft; the balances API must supply the daily opening later. */
export function blankWipSheetFromRegistry(
  registry: unknown,
  documentDate: string,
): WipReceivingIssuingSheet {
  const items = readWipRegistryMasterItems(registry, documentDate);
  return {
    ...blankWipSheet(),
    document_date: documentDate,
    master_items: items,
    rows: items.map((item) => blankWipRow(item.id)),
  };
}

/* ---------------- dates ---------------- */

export function isValidWipDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const date = new Date(`${value}T00:00:00Z`);

  return (
    Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
  );
}

export function formatWipDate(value: string): string {
  return isValidWipDate(value) ? formatThaiDate(value) : "";
}

export function wipSavedDateKey(value: string): string {
  if (!value || !Number.isFinite(Date.parse(value))) {
    return "";
  }

  const parts = new Intl.DateTimeFormat("en-GB", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    timeZone: "Asia/Bangkok",
  }).formatToParts(new Date(value));

  const find = (type: "year" | "month" | "day") =>
    parts.find((part) => part.type === type)?.value ?? "";

  return `${find("year")}-${find("month")}-${find("day")}`;
}

export function formatWipDateTime(value: string): string {
  return formatWipDate(wipSavedDateKey(value)) || "-";
}

/* ---------------- amounts ---------------- */

const QUANTITY_PATTERN = /^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/;

type DecimalParts = {
  units: bigint;
  decimalPlaces: number;
};

/** ช่องว่างมีค่าเป็น 0, รับเลขจำนวนบวกและทศนิยมตามที่ผู้ใช้กรอก */
function parseWipQuantity(value: unknown): DecimalParts | null {
  if (typeof value !== "string") return null;

  const text = value.trim();

  if (!text) {
    return { units: BigInt(0), decimalPlaces: 0 };
  }

  if (!QUANTITY_PATTERN.test(text)) {
    return null;
  }

  const [whole, fraction = ""] = text.replaceAll(",", "").split(".");

  return {
    units: BigInt(`${whole}${fraction}`),
    decimalPlaces: fraction.length,
  };
}

export function isValidWipQuantity(value: string): boolean {
  return parseWipQuantity(value) !== null;
}

function parseWipRowQuantity(
  row: WipReceivingIssuingRow,
  field: WipAllQuantityField,
): DecimalParts | null {
  const value = row[field];
  // Only the new optional keys may be absent. Null and invalid values fail.
  if (
    value === undefined &&
    WIP_ADDITIONAL_ISSUE_FIELDS.some((additional) => additional === field)
  ) {
    return parseWipQuantity("");
  }
  return parseWipQuantity(value);
}

function hasPositiveWipQuantity(
  row: WipReceivingIssuingRow,
  field: WipAllQuantityField,
): boolean {
  const amount = parseWipRowQuantity(row, field);
  return amount !== null && amount.units > BigInt(0);
}

/** An unknown historical transfer must not be counted again as a split one. */
export function hasMixedWipTransfers(row: WipReceivingIssuingRow): boolean {
  return (
    hasPositiveWipQuantity(row, "transferred_out") &&
    WIP_TRANSFER_FIELDS.some((field) => hasPositiveWipQuantity(row, field))
  );
}

function decimalToString(units: bigint, decimalPlaces: number): string {
  const negative = units < BigInt(0);
  const digits = (negative ? -units : units)
    .toString()
    .padStart(decimalPlaces + 1, "0");

  if (decimalPlaces === 0) {
    return `${negative ? "-" : ""}${digits}`;
  }

  const whole = digits.slice(0, -decimalPlaces);
  const fraction = digits.slice(-decimalPlaces).replace(/0+$/, "");

  return `${negative ? "-" : ""}${whole}${fraction ? `.${fraction}` : ""}`;
}

/**
 * คงเหลือ = ยอดยกมา + รับ - ผลิต - สินค้า - โอน - จ่ายอื่นๆ
 * ยอดโอนเก่าหรือยอดโอนแยกปลายทางต้องไม่ถูกหักซ้ำในแถวเดียวกัน
 * ใช้ bigint เพื่อคำนวณทศนิยมตรงค่า โดยไม่เกิด floating point error
 */
export function calculateWipClosingBalance(
  row: WipReceivingIssuingRow,
): string | null {
  const amounts = WIP_ALL_QUANTITY_FIELDS.map((field) =>
    parseWipRowQuantity(row, field),
  );

  if (amounts.some((amount) => amount === null) || hasMixedWipTransfers(row)) {
    return null;
  }

  // ตรวจ null แล้วด้านบน แต่ TypeScript ยังต้องการ type guard
  const validAmounts = amounts.filter(
    (amount): amount is DecimalParts => amount !== null,
  );
  const decimalPlaces = Math.max(
    ...validAmounts.map((amount) => amount.decimalPlaces),
  );
  const values = validAmounts.map(
    (amount) =>
      amount.units * BigInt(10) ** BigInt(decimalPlaces - amount.decimalPlaces),
  );

  const totalIssued = values
    .slice(2)
    .reduce((sum, value) => sum + value, BigInt(0));
  const remaining = values[0] + values[1] - totalIssued;

  return decimalToString(remaining, decimalPlaces);
}

/* ---------------- validation ---------------- */

export function validateWipSheet(
  sheet: WipReceivingIssuingSheet,
  expectedMasterItems?: readonly WipRegisteredMasterItem[],
): WipErrors {
  const errors: WipErrors = {};

  const hasValidDate = isValidWipDate(sheet.document_date);
  if (!hasValidDate) {
    errors.document_date = "กรุณาระบุวันที่เอกสารให้ถูกต้อง";
  }

  if (typeof sheet.prepared_by !== "string") {
    errors.prepared_by = "ชื่อผู้จัดทำไม่ถูกต้อง";
  }

  if (typeof sheet.checked_by !== "string") {
    errors.checked_by = "ชื่อผู้ตรวจสอบไม่ถูกต้อง";
  }

  const masterItems = getWipSheetMasterItems(sheet);
  const dynamic = sheet.master_items !== undefined;
  if (dynamic) {
    try {
      const registered = readWipDocumentMasterItems(sheet.master_items);
      if (
        registered.length === 0 ||
        (hasValidDate &&
          registered.some((item) => item.opening_date > sheet.document_date))
      ) {
        errors.rows = "ไม่พบรายการ WIP ที่เปิดใช้งานในวันที่เอกสาร";
      }
    } catch {
      errors.rows = "ข้อมูลทะเบียน WIP ไม่ถูกต้อง";
    }
  }

  if (
    !errors.rows &&
    expectedMasterItems !== undefined &&
    !sameRegistryItems(sheet.master_items, expectedMasterItems)
  ) {
    errors.rows = "รายการ WIP ไม่ตรงกับทะเบียนที่ระบบยืนยัน กรุณาโหลดใหม่";
  }

  if (!errors.rows && sheet.rows.length !== masterItems.length) {
    errors.rows = `รายการ WIP ต้องตรงกับแบบฟอร์ม ${masterItems.length} แถว`;
  }

  masterItems.forEach((masterItem, index) => {
    const row = sheet.rows[index];

    if (!row || row.item_id !== masterItem.id) {
      errors[`rows.${index}.item_id`] = "ลำดับรายการ WIP ไม่ตรงกับเอกสารต้นแบบ";
      return;
    }

    WIP_ALL_QUANTITY_FIELDS.forEach((field) => {
      if (parseWipRowQuantity(row, field) === null) {
        errors[`rows.${index}.${field}`] =
          "กรุณากรอกจำนวนที่ไม่ติดลบให้ถูกต้อง";
      }
    });

    if (hasMixedWipTransfers(row)) {
      errors[`rows.${index}.transferred_out`] =
        "ไม่สามารถใช้ยอดโอนเดิมร่วมกับยอดโอนแยกปลายทางในแถวเดียวกันได้";
    }

    // An upgraded new document must not use the undifferentiated transfer.
    // Legacy-shaped requests keep their existing behavior during this step.
    if (
      !sheet.id &&
      WIP_ADDITIONAL_ISSUE_FIELDS.some((field) => row[field] !== undefined) &&
      hasPositiveWipQuantity(row, "transferred_out")
    ) {
      errors[`rows.${index}.transferred_out`] =
        "เอกสารใหม่กรุณาระบุยอดโอนตามปลายทาง";
    }

    if (
      dynamic &&
      typeof row.opening_balance === "string" &&
      !row.opening_balance.trim()
    ) {
      errors[`rows.${index}.opening_balance`] = "กรุณาโหลดยอดยกมาจากฐานข้อมูล";
    }
    if (typeof row.remark !== "string") {
      errors[`rows.${index}.remark`] = "หมายเหตุไม่ถูกต้อง";
    }
    const remaining = calculateWipClosingBalance(row);

    if (remaining?.startsWith("-")) {
      errors[`rows.${index}.closing_balance`] = "ยอดคงเหลือติดลบ";
    }
  });

  return errors;
}

/* ---------------- save/delete ---------------- */

function trimWipAdditionalIssues(
  row: WipReceivingIssuingRow,
): Partial<WipAdditionalIssueValues> {
  const values: Partial<WipAdditionalIssueValues> = {};
  for (const field of WIP_ADDITIONAL_ISSUE_FIELDS) {
    const value = row[field];
    if (typeof value === "string") {
      values[field] = value.trim();
    }
  }
  return values;
}

export function saveWipSheet(
  records: readonly WipReceivingIssuingSheet[],
  draft: WipReceivingIssuingSheet,
  newId: string,
  savedAt: string,
  // New dynamic saves require server-provided authoritative metadata. For
  // edits the caller may pass the validated metadata from the stored sheet.
  expectedMasterItems?: readonly WipRegisteredMasterItem[],
): {
  saved: WipReceivingIssuingSheet;
  records: WipReceivingIssuingSheet[];
} {
  if (
    draft.master_items !== undefined &&
    !draft.id &&
    expectedMasterItems === undefined
  ) {
    throw new Error("กรุณาตรวจสอบทะเบียน WIP จากฐานข้อมูลก่อนบันทึก");
  }
  if (Object.keys(validateWipSheet(draft, expectedMasterItems)).length > 0) {
    throw new Error("กรุณาแก้ไขข้อมูลที่แจ้งก่อนบันทึก");
  }

  if (!Number.isFinite(Date.parse(savedAt))) {
    throw new Error("วันที่บันทึกไม่ถูกต้อง");
  }

  const oldSheet = draft.id
    ? records.find((sheet) => sheet.id === draft.id)
    : undefined;

  if (draft.id && !oldSheet) {
    throw new Error("ไม่พบเอกสารที่ต้องการแก้ไข");
  }

  // Editing an existing document must not replace its item identities or layout.
  if (
    oldSheet &&
    (oldSheet.rows.length !== draft.rows.length ||
      oldSheet.rows.some(
        (row, index) => row.item_id !== draft.rows[index]?.item_id,
      ) ||
      ((oldSheet.master_items !== undefined ||
        draft.master_items !== undefined) &&
        !sameRegistryItems(oldSheet.master_items, draft.master_items)))
  ) {
    throw new Error("ไม่สามารถเปลี่ยนรายการ WIP ของเอกสารเดิมได้");
  }

  if (!draft.id && (!newId || records.some((sheet) => sheet.id === newId))) {
    throw new Error("รหัสเอกสารซ้ำ กรุณาลองใหม่");
  }

  // Multiple WIP documents may share a document_date. Identity is the
  // document ID, not the date. The server must validate document numbers,
  // ordered openings and the full ledger under its transaction lock.

  const saved: WipReceivingIssuingSheet = structuredClone({
    ...draft,
    ...(draft.master_items === undefined
      ? {}
      : { master_items: readWipDocumentMasterItems(draft.master_items) }),
    id: draft.id || newId,
    // รักษาเลขเอกสารเดิมไว้เสมอเมื่อเป็นการแก้ไข
    ...(oldSheet && oldSheet.doc_no !== undefined
      ? { doc_no: oldSheet.doc_no }
      : {}),
    prepared_by: draft.prepared_by.trim(),
    checked_by: draft.checked_by.trim(),
    // รักษาเวลาสร้างเดิมไว้เสมอเมื่อเป็นการแก้ไข
    created_at: oldSheet?.created_at || savedAt,
    updated_at: savedAt,
    rows: draft.rows.map((row) => ({
      ...row,
      ...trimWipAdditionalIssues(row),
      opening_balance: row.opening_balance.trim(),
      received: row.received.trim(),
      issued_for_production: row.issued_for_production.trim(),
      issued_as_product: row.issued_as_product.trim(),
      transferred_out: row.transferred_out.trim(),
      remark: row.remark.trim(),
    })),
  });

  const nextRecords = oldSheet
    ? records.map((sheet) => (sheet.id === draft.id ? saved : sheet))
    : [saved, ...records];

  return { saved, records: nextRecords };
}

export function deleteWipSheet(
  records: readonly WipReceivingIssuingSheet[],
  id: string,
): WipReceivingIssuingSheet[] {
  return records.filter((sheet) => sheet.id !== id);
}

/* ---------------- history ---------------- */

export function wipFilterError(filters: WipHistoryFilters): string {
  if (
    (filters.from && !isValidWipDate(filters.from)) ||
    (filters.to && !isValidWipDate(filters.to))
  ) {
    return "ช่วงวันที่ไม่ถูกต้อง";
  }

  return filters.from && filters.to && filters.from > filters.to
    ? "วันที่เริ่มต้นต้องไม่เกินวันที่สิ้นสุด"
    : "";
}

export function filterWipSheets(
  records: readonly WipReceivingIssuingSheet[],
  filters: WipHistoryFilters,
): WipReceivingIssuingSheet[] {
  if (wipFilterError(filters)) {
    return [];
  }

  const keyword = filters.search.trim().toLocaleLowerCase();

  return records.filter((sheet) => {
    if (filters.from && sheet.document_date < filters.from) {
      return false;
    }

    if (filters.to && sheet.document_date > filters.to) {
      return false;
    }

    if (!keyword) {
      return true;
    }

    const masterItems = getWipSheetMasterItems(sheet);
    const searchableValues = [
      sheet.id,
      sheet.doc_no ?? "",
      sheet.document_date,
      sheet.prepared_by,
      sheet.checked_by,
      ...sheet.rows.flatMap((row) => {
        const master = masterItems.find((item) => item.id === row.item_id);
        const codeNew =
          master && "code_new" in master && typeof master.code_new === "string"
            ? master.code_new
            : "";
        const codeOld =
          master && "code_old" in master && typeof master.code_old === "string"
            ? master.code_old
            : "";
        return [
          getWipItemDisplayName(row.item_id, masterItems),
          codeNew,
          codeOld,
          row.remark,
        ];
      }),
    ];

    return searchableValues.some((value) =>
      value.toLocaleLowerCase().includes(keyword),
    );
  });
}

export function paginateWipSheets<T>(
  records: readonly T[],
  requestedPage: number,
  pageSize: number,
) {
  const safePageSize =
    Number.isInteger(pageSize) && pageSize > 0 ? pageSize : 10;
  const totalPages = Math.max(1, Math.ceil(records.length / safePageSize));
  const page = Math.max(
    1,
    Math.min(
      Number.isFinite(requestedPage) ? Math.trunc(requestedPage) : 1,
      totalPages,
    ),
  );

  return {
    page,
    totalPages,
    items: records.slice((page - 1) * safePageSize, page * safePageSize),
  };
}

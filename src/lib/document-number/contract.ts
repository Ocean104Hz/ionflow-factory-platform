export const documentNumberTypes = [
  "nc_reports",
  "pr",
  "purchase_orders",
  "qc_raw_material",
  "sample_submission_log",
  "qc_product_weight_check",
  "wip_receiving_issuing",
  "material_issues",
  "product_production_orders_v1",
  "production_reports",
  "sample_submissions",
  "qc_organic_fertilizer",
  "raw_material_receiving",
  "production_receipts_v1",
  "material_requisitions",
  "fertilizer_powder_mixing",
  "production_quality",
  "packaging_report",
  "packing_summary",
  "finished_goods_orders",
  "finished_goods_movements",
  "material_receiving_inspection",
  "organic_extraction_material_ledger",
  "effervescent_material_ledger",
  "lab_sample_receiving",
] as const;
export type DocumentNumberType = (typeof documentNumberTypes)[number];
export type NumberReservation = {
  id: string;
  documentNo: string;
  documentDate: string;
  expiresAt: string;
  warehouseCode?: string;
};
export type NumberPreview = { documentNo: string; sequence: number };
export type YearFormat = "YY" | "YYYY";
export type SequenceDigits = 3 | 4 | 5;
export type NumberFormat = { yearFormat: YearFormat; sequenceDigits: SequenceDigits; warehouseCode?: string };
export const defaultNumberFormat: NumberFormat = { yearFormat: "YY", sequenceDigits: 3 };
export type NumberSettings = { prefix: string; useWarehouseCode: boolean } & NumberFormat;
export function parseNumberFormat(year: unknown, digits: unknown): NumberFormat | null {
  if (year !== "YY" && year !== "YYYY") return null;
  if (digits === 3 || digits === "3") return { yearFormat: year, sequenceDigits: 3 };
  if (digits === 4 || digits === "4") return { yearFormat: year, sequenceDigits: 4 };
  if (digits === 5 || digits === "5") return { yearFormat: year, sequenceDigits: 5 };
  return null;
}
export function numberStem(prefix: string, date: string, format: NumberFormat = defaultNumberFormat): string {
  const period = documentPeriod(date);
  return prefix + warehouseNumberSegment(format.warehouseCode ?? "") + (format.yearFormat === "YYYY" ? period : period.slice(2));
}
export type NumberState = {
  settings: NumberSettings;
  warehouses: { code: string; name: string }[];
  reservations: NumberReservation[];
  canSaveSettings: boolean;
  preview: NumberPreview | null;
};
export function validDocumentDate(date: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && date >= "0001-01-01" &&
    Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0,10) === date;
}
// An empty new-document date defaults to the current Gregorian day in Bangkok.
// Never replace an explicitly supplied (including invalid) date silently.
export function resolveNumberDate(documentDate: string, now: Date = new Date()): string {
  if (documentDate !== "") return documentDate;
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Bangkok", calendar: "gregory", numberingSystem: "latn",
    year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(now);
  const part = (type: "year" | "month" | "day") => parts.find(item => item.type === type)?.value ?? "";
  return `${part("year").padStart(4,"0")}-${part("month")}-${part("day")}`;
}
export function canApplyNumberDate(documentDate: string, reservedDate: string): boolean {
  return validDocumentDate(reservedDate) && (documentDate === "" || documentDate === reservedDate);
}
export function normalizeNumberPrefix(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const value = input.trim().toUpperCase();
  return /^[A-Z0-9/_-]{1,20}$/.test(value) ? value : null;
}
export function normalizeWarehouseCode(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const value = input.trim().toUpperCase();
  return /^[A-Z0-9_-]{1,30}$/.test(value) ? value : null;
}
// Keep the full master code in the reservation; only the last non-empty
// hyphen-separated segment appears in the document number (iCON convention).
export function warehouseNumberSegment(code: string): string {
  if (!code) return "";
  if (normalizeWarehouseCode(code) !== code) throw new Error("Invalid warehouse code");
  const segment = code.split("-").filter(Boolean).at(-1);
  if (!segment) throw new Error("Invalid warehouse code segment");
  return segment;
}
// Reservations created with V3 used the entire warehouse code. Honor their
// exact stored number until expiry/consumption instead of rewriting it.
export function matchesReservedNumber(documentNo: string, prefix: string, date: string, sequence: number, format: NumberFormat): boolean {
  if (normalizeNumberPrefix(prefix) !== prefix || !Number.isSafeInteger(sequence) || sequence < 1 || sequence > 999999999) return false;
  const code = format.warehouseCode ?? "";
  if (code && normalizeWarehouseCode(code) !== code) return false;
  const period = documentPeriod(date);
  const legacy = prefix + code + (format.yearFormat === "YYYY" ? period : period.slice(2)) + String(sequence).padStart(format.sequenceDigits,"0");
  if (documentNo === legacy) return true;
  return Boolean(code && code.split("-").some(Boolean) && documentNo === formatDocumentNumber(prefix,date,sequence,format));
}
export function documentPeriod(date: string): string {
  if (!validDocumentDate(date)) throw new Error("Invalid document date");
  return date.slice(0,4) + date.slice(5,7);
}
export function formatDocumentNumber(prefix: string, date: string, sequence: number, format: NumberFormat = defaultNumberFormat): string {
  if (normalizeNumberPrefix(prefix) !== prefix || (format.warehouseCode && normalizeWarehouseCode(format.warehouseCode) !== format.warehouseCode) || !Number.isSafeInteger(sequence) || sequence < 1 || sequence > 999999999) throw new Error("Invalid document number");
  return `${numberStem(prefix,date,format)}${String(sequence).padStart(format.sequenceDigits,"0")}`;
}
export function matchingSequence(number: string, prefix: string, date: string, format: NumberFormat = defaultNumberFormat): number | null {
  const stem = numberStem(prefix,date,format);
  const value = number.trim().toUpperCase();
  if (!value.startsWith(stem)) return null;
  const suffix = value.slice(stem.length);
  if (!/^[0-9]{3,9}$/.test(suffix)) return null;
  const sequence = Number(suffix);
  return sequence > 0 ? sequence : null;
}
export function selectNextNumber(prefix: string, date: string, last: number, occupied: readonly string[], expired: readonly number[], unavailable: readonly string[] = [], format: NumberFormat = defaultNumberFormat): NumberPreview {
  const taken = new Set(occupied.map(value => value.trim().toUpperCase()));
  const unavailableNumbers = new Set(unavailable.map(value => value.trim().toUpperCase()));
  const reusable = [...expired].filter(seq => Number.isSafeInteger(seq) && seq > 0 && seq <= 999999999).sort((a,b) => a-b);
  for (const sequence of reusable) {
    const documentNo = formatDocumentNumber(prefix,date,sequence,format);
    if (!taken.has(documentNo)) return { documentNo, sequence };
  }
  let maximum = last;
  for (const number of occupied) maximum = Math.max(maximum, matchingSequence(number,prefix,date,format) ?? 0);
  let sequence = maximum + 1;
  while (sequence <= 999999999) {
    const documentNo = formatDocumentNumber(prefix,date,sequence,format);
    if (!taken.has(documentNo) && !unavailableNumbers.has(documentNo)) return { documentNo, sequence };
    sequence++;
  }
  throw new Error("Document number range exhausted");
}

// Purchasing uses the same monthly sequence and transaction lock for both number
// allocation and document persistence; module keys are not table kind names.
/** Types stored in organic_documents: they share its lock and keep the number in payload.doc_no. */
export function isOrganicNumberType(type: DocumentNumberType): boolean {
  return type === "wip_receiving_issuing" || type === "organic_extraction_material_ledger" || type === "effervescent_material_ledger";
}
export function purchasingNumberKind(type: DocumentNumberType): "pr" | "po" | null {
  return type === "pr" ? "pr" : type === "purchase_orders" ? "po" : null;
}
export function numberMatchesDraft(reservation: NumberReservation | null | undefined, documentNo: string, date: string, warehouseCode: string, now = Date.now()): boolean {
  return Boolean(reservation && reservation.documentNo === documentNo && reservation.documentDate === date &&
    (!reservation.warehouseCode || reservation.warehouseCode === warehouseCode) && Date.parse(reservation.expiresAt) > now);
}
// PR stores a text id prefixed with pr-; the reservation table stores the same
// document's UUID portion. PO and NC already use the bare UUID.
export function purchasingReservationDocumentId(type: "pr" | "purchase_orders", id: string): string {
  const uuid = type === "pr" && id.startsWith("pr-") ? id.slice(3) : type === "purchase_orders" ? id : "";
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(uuid)) throw new Error("Invalid purchasing document id");
  return uuid;
}

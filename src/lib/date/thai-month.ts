/** Presentation-only helpers. Report periods sent to APIs stay YYYY-MM (CE). */
export function isGregorianMonth(value: string): boolean {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(value) && Number(value.slice(0, 4)) >= 1900;
}

export function buddhistMonthToGregorian(year: string, month: number): string {
  if (!/^\d{4,5}$/.test(year) || !Number.isInteger(month) || month < 1 || month > 12) return "";
  const ce = Number(year) - 543;
  if (ce < 1900 || ce > 9999) return "";
  return `${ce}-${String(month).padStart(2, "0")}`;
}

export function formatThaiMonth(value: string): string {
  return isGregorianMonth(value) ? `${value.slice(5)}/${Number(value.slice(0, 4)) + 543}` : "";
}

/** Raw SO date text is not an ISO field. Convert only explicit, valid full-year dates.
 * Do not expand two-digit years, interpret Excel serials, or add 543 to a BE year.
 */
export function formatThaiSourceDate(value: string): string {
  const text = value.trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  const dmy = /^(\d{1,2})([/-])(\d{1,2})\2(\d{4,5})$/.exec(text);
  if (!iso && !dmy) return value;
  const year = Number(iso ? iso[1] : dmy?.[4]);
  const month = Number(iso ? iso[2] : dmy?.[3]);
  const day = Number(iso ? iso[3] : dmy?.[1]);
  // Only the disjoint contemporary CE/BE ranges are unambiguous in this source.
  const ce = year >= 1900 && year <= 2399 ? year : year >= 2443 && year <= 2942 ? year - 543 : 0;
  if (!ce) return value;
  const date = new Date(Date.UTC(ce, month - 1, day));
  if (date.getUTCFullYear() !== ce || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return value;
  return `${String(day).padStart(2, "0")}/${String(month).padStart(2, "0")}/${ce + 543}`;
}

export const THAI_MONTH_ABBREVIATIONS = [
  "ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.",
  "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค.",
] as const;

export function formatThaiShortMonth(value: string): string {
  if (!isGregorianMonth(value)) return "";
  const month = THAI_MONTH_ABBREVIATIONS[Number(value.slice(5)) - 1];
  return `${month}/${Number(value.slice(0, 4)) + 543}`;
}

export function shiftBuddhistMonthYear(year: string, offset: -1 | 1): string {
  if (!buddhistMonthToGregorian(year, 1)) return "";
  const next = String(Number(year) + offset);
  return buddhistMonthToGregorian(next, 1) ? next : "";
}

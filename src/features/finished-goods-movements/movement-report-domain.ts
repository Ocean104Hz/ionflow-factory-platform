export const productTypes = { FACTORY: "สินค้าโรงงาน", ODM: "สินค้า ODM" } as const;
export type ProductType = keyof typeof productTypes;

/** Quantities are plain decimal text. "" is an empty cell on the paper, which is not the same as "0". */
export type MovementLine = {
  /** Name and code of the brand as they were when the report was saved. */
  group: string; groupCode: string; code: string; name: string; unit: string;
  opening: string; produced: string; issued: string; remaining: string; remark: string;
};
export type MovementReport = {
  id: string; documentNumber: string; date: string; productType: ProductType; preparedBy: string; checkedBy: string;
  revision: number; lines: MovementLine[];
};
export type MovementReportInput = Omit<MovementReport, "id" | "revision" | "lines"> & { lines: Omit<MovementLine, "remaining">[] };
/** balance is the คงเหลือ of the newest stock snapshot; "" when it is empty or not a number. */
export type ProductOption = { group: string; code: string; name: string; unit: string; balance: string };

export const maxLines = 300;
const quantityPattern = /^\d{1,10}(?:\.\d{1,3})?$/;
/** Only a carried-over balance may be below zero. */
export const isQuantity = (value: string, signed = false) => value === "" || quantityPattern.test(signed ? value.replace(/^-/, "") : value);

/** คงเหลือ = ยอดยกมา + ผลิต − จ่าย. Empty when all three are empty; null while a cell is not a number. */
export function remainingOf(line: Pick<MovementLine, "opening" | "produced" | "issued">): string | null {
  const [opening, produced, issued] = [line.opening.trim(), line.produced.trim(), line.issued.trim()];
  if (!isQuantity(opening, true) || !isQuantity(produced) || !isQuantity(issued)) return null;
  if (!opening && !produced && !issued) return "";
  // Thousandths keep 0.1 + 0.2 exact.
  const units = (value: string) => Math.round(Number(value || 0) * 1000);
  return String((units(opening) + units(produced) - units(issued)) / 1000);
}

export function formatQuantity(value: string): string {
  return value === "" ? "" : Number(value).toLocaleString("en-US", { maximumFractionDigits: 3 });
}

export function lineError(line: Omit<MovementLine, "remaining">, position: number): string {
  if (!line.name.trim()) return `กรุณาระบุรายการสินค้า แถวที่ ${position}`;
  if (!line.unit.trim()) return `กรุณาระบุหน่วย แถวที่ ${position}`;
  if (remainingOf(line) === null) return `จำนวนแถวที่ ${position} ต้องเป็นตัวเลขไม่ติดลบ ทศนิยมไม่เกิน 3 ตำแหน่ง`;
  return "";
}

export type LineGroup<T> = { name: string; code: string; lines: T[] };
/** Consecutive lines with the same heading belong together, as on the paper. */
export function groupLines<T extends { group: string; groupCode: string }>(lines: readonly T[]): LineGroup<T>[] {
  const groups: LineGroup<T>[] = [];
  for (const line of lines) {
    const last = groups.at(-1);
    if (last && last.name === line.group && last.code === line.groupCode) last.lines.push(line);
    else groups.push({ name: line.group, code: line.groupCode, lines: [line] });
  }
  return groups;
}

export function filterReports(reports: readonly MovementReport[], filters: { search: string; from: string; to: string }): MovementReport[] {
  const keyword = filters.search.trim().toLowerCase();
  return reports.filter((row) => (!filters.from || row.date >= filters.from) && (!filters.to || row.date <= filters.to) &&
    [row.documentNumber, productTypes[row.productType], row.preparedBy, row.checkedBy, ...row.lines.flatMap((line) => [line.group, line.code, line.name])]
      .some((value) => value.toLowerCase().includes(keyword)));
}

export type PaperRow = { kind: "group"; name: string } | { kind: "line"; no: number; line: MovementLine | null };
/** One heading plus 35 numbered rows fit the FR-P2-07 page; more headings leave fewer numbered rows. */
export const paperRows = 36;
export function paperPages(lines: readonly MovementLine[]): PaperRow[][] {
  const pages: PaperRow[][] = [];
  let page: PaperRow[] = [];
  let no = 0;
  for (const group of groupLines(lines)) {
    // A heading never sits alone at the bottom of a page.
    if (page.length > paperRows - 2) { pages.push(page); page = []; }
    page.push({ kind: "group", name: group.name });
    for (const line of group.lines) {
      if (page.length === paperRows) { pages.push(page); page = [{ kind: "group", name: group.name }]; }
      page.push({ kind: "line", no: ++no, line });
    }
  }
  if (!page.length) page.push({ kind: "group", name: "" });
  while (page.length < paperRows) page.push({ kind: "line", no: ++no, line: null });
  pages.push(page);
  return pages;
}

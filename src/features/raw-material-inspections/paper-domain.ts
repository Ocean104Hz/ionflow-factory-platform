export const paperChecks = [
  { key: "weight", label: "น้ำหนัก" },
  { key: "contamination", label: "สิ่งปนเปื้อน" },
  { key: "physical", label: "กายภาพ" },
  { key: "color", label: "สี" },
] as const;

export const paperResults = [
  { value: "pass", symbol: "/", label: "ผ่าน" },
  { value: "acceptable", symbol: "O", label: "ยอมรับได้" },
  { value: "fail", symbol: "X", label: "ไม่ผ่าน" },
] as const;

export type PaperResult = "" | (typeof paperResults)[number]["value"];
export type PaperCheck = (typeof paperChecks)[number]["key"];
export type PaperField =
  | "materialCode"
  | "materialName"
  | "supplierCode"
  | "quantity"
  | "unit"
  | "note";
export type PaperRow = Record<PaperField, string> &
  Record<PaperCheck, PaperResult>;
export type PaperRawMaterial = {
  code: string;
  name: string;
  categoryCode: string;
  categoryName: string;
};

export function blankPaperRows(): PaperRow[] {
  return Array.from({ length: 10 }, () => ({
    materialCode: "",
    materialName: "",
    supplierCode: "",
    quantity: "",
    unit: "",
    note: "",
    weight: "",
    contamination: "",
    physical: "",
    color: "",
  }));
}

export function isPaperResult(value: string): value is PaperResult {
  return value === "" || paperResults.some((result) => result.value === value);
}

export function updatePaperRow<K extends keyof PaperRow>(
  rows: PaperRow[],
  index: number,
  key: K,
  value: PaperRow[K],
): PaperRow[] {
  return rows.map((row, i) => (i === index ? { ...row, [key]: value } : row));
}

/** Rows that picked materials go to: the clicked row first, then rows without a material below it, then above it. */
export function paperMaterialTargets(rows: PaperRow[], start: number): number[] {
  const empty = rows.flatMap((row, index) =>
    index === start || row.materialCode || row.materialName ? [] : [index],
  );
  return [
    start,
    ...empty.filter((index) => index > start),
    ...empty.filter((index) => index < start),
  ];
}

/** Only the material of a target row changes. A row that already has the picked code keeps its saved name. */
export function fillPaperMaterials(
  rows: PaperRow[],
  start: number,
  materials: readonly Pick<PaperRawMaterial, "code" | "name">[],
): PaperRow[] {
  const targets = paperMaterialTargets(rows, start);
  return rows.map((row, index) => {
    const material = materials[targets.indexOf(index)];
    return !material || material.code === row.materialCode
      ? row
      : { ...row, materialCode: material.code, materialName: material.name };
  });
}

export function formatPaperMaterial(
  materialCode: string,
  materialName?: string,
): string {
  const code = materialCode.trim();
  const name = materialName?.trim() ?? "";
  return name ? `${code} · ${name}` : code;
}

export type PaperLine = PaperRow & { lineNo: number };
export type PaperInput = { date: string; number: string; lines: PaperLine[] };
export type PaperRecord = PaperInput & { id: string; version: string };
export class PaperValidationError extends Error {}
export class PaperConflictError extends Error {}

const textFields = [
  "materialCode",
  "materialName",
  "supplierCode",
  "quantity",
  "unit",
  "note",
] as const;

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new PaperValidationError("รูปแบบข้อมูลไม่ถูกต้อง");
  return value as Record<string, unknown>;
}

function text(value: unknown, max: number, label: string): string {
  if (typeof value !== "string" || value.length > max || value.includes("\0"))
    throw new PaperValidationError(`${label} ไม่ถูกต้อง`);
  return value.trim();
}

function dateString(value: unknown): string {
  const v = text(value, 10, "วันที่");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || v.startsWith("0000"))
    throw new PaperValidationError("วันที่ไม่ถูกต้อง");
  const date = new Date(`${v}T00:00:00Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== v)
    throw new PaperValidationError("วันที่ไม่ถูกต้อง");
  return v;
}

export function validatePaperInput(payload: unknown): PaperInput {
  const body = object(payload);
  const number = text(body.number, 100, "เอกสารเลขที่");
  if (!number) throw new PaperValidationError("กรุณาระบุเอกสารเลขที่");
  const date = dateString(body.date);
  if (!Array.isArray(body.lines) || body.lines.length < 1 || body.lines.length > 10)
    throw new PaperValidationError("กรุณาระบุวัตถุดิบ 1–10 รายการ");
  const seen = new Set<number>();
  const lines = body.lines.map((value: unknown): PaperLine => {
    const r = object(value);
    const lineNo = r.lineNo;
    if (
      typeof lineNo !== "number" ||
      !Number.isInteger(lineNo) ||
      lineNo < 1 ||
      lineNo > 10 ||
      seen.has(lineNo)
    )
      throw new PaperValidationError("ลำดับรายการไม่ถูกต้องหรือซ้ำ");
    seen.add(lineNo);
    const label = `แถว ${lineNo}`;
    const row = blankPaperRows()[0];
    for (const key of textFields) {
      if (key === "materialName") {
        row.materialName =
          r.materialName === undefined || r.materialName === null
            ? ""
            : text(r.materialName, 300, label);
      } else {
        row[key] = text(
          r[key],
          key === "note"
            ? 1000
            : key === "unit"
              ? 50
              : key === "quantity"
                ? 19
                : 100,
          label,
        );
      }
    }
    if (!row.materialCode || !row.supplierCode || !row.unit)
      throw new PaperValidationError(
        `${label}: กรุณาระบุรหัสวัตถุดิบ รหัส Supplier และหน่วย`,
      );
    if (
      !/^\d{1,12}(?:\.\d{1,6})?$/.test(row.quantity) ||
      Number(row.quantity) <= 0
    )
      throw new PaperValidationError(
        `${label}: จำนวนต้องมากกว่า 0 (ทศนิยมไม่เกิน 6 ตำแหน่ง)`,
      );
    for (const { key, label: checkLabel } of paperChecks) {
      const result = r[key];
      if (typeof result !== "string" || !isPaperResult(result) || result === "")
        throw new PaperValidationError(
          `${label}: กรุณาเลือกผลตรวจ ${checkLabel}`,
        );
      row[key] = result;
    }
    return { ...row, lineNo };
  });
  return { date, number, lines: lines.sort((a, b) => a.lineNo - b.lineNo) };
}

export function buildPaperInput(
  date: string,
  number: string,
  rows: PaperRow[],
): PaperInput {
  if (rows.length !== 10) throw new PaperValidationError("จำนวนแถวไม่ถูกต้อง");
  return validatePaperInput({
    date,
    number,
    lines: rows
      .map((row, i) => ({ ...row, lineNo: i + 1 }))
      .filter((row) =>
        [...textFields, ...paperChecks.map((c) => c.key)].some(
          (key) => row[key].trim() !== "",
        ),
      ),
  });
}

// Preserve the existing 50-character QC storage contract and historical names.
export function paperUnitNames(
  units: readonly { name: string; active: boolean }[],
): string[] {
  return [
    ...new Set(
      units
        .filter(
          (unit) =>
            unit.active &&
            unit.name.trim() === unit.name &&
            unit.name.length > 0 &&
            unit.name.length <= 50,
        )
        .map((unit) => unit.name),
    ),
  ];
}

export function validatePaperUnitSelection(
  input: PaperInput,
  previous: PaperRecord | null,
  unitNames: readonly string[] | null,
): void {
  for (const line of input.lines) {
    if (
      previous?.lines.some(
        (saved) => saved.lineNo === line.lineNo && saved.unit === line.unit,
      )
    )
      continue;
    if (unitNames === null)
      throw new PaperValidationError(
        "กรุณาโหลดข้อมูลหน่วยนับจากตั้งค่าระบบก่อนบันทึก",
      );
    if (!unitNames.includes(line.unit))
      throw new PaperValidationError(
        `แถว ${line.lineNo}: กรุณาเลือกหน่วยนับที่เปิดใช้งานจากตั้งค่าระบบ`,
      );
  }
}

// Preserve the existing 100-character supplierCode storage contract and historical values.
export function paperSupplierCodes(
  suppliers: readonly { code: string; active: boolean }[],
): string[] {
  return [
    ...new Set(
      suppliers
        .filter(
          (supplier) =>
            supplier.active &&
            supplier.code.trim() === supplier.code &&
            supplier.code.length > 0 &&
            supplier.code.length <= 100,
        )
        .map((supplier) => supplier.code),
    ),
  ];
}

export function validatePaperSupplierSelection(
  input: PaperInput,
  previous: PaperRecord | null,
  supplierCodes: readonly string[] | null,
): void {
  for (const line of input.lines) {
    if (
      previous?.lines.some(
        (saved) =>
          saved.lineNo === line.lineNo &&
          saved.supplierCode === line.supplierCode,
      )
    )
      continue;
    if (supplierCodes === null)
      throw new PaperValidationError(
        "กรุณาโหลดข้อมูลผู้ขายจากตั้งค่าระบบก่อนบันทึก",
      );
    if (!supplierCodes.includes(line.supplierCode))
      throw new PaperValidationError(
        `แถว ${line.lineNo}: กรุณาเลือกผู้ขายที่เปิดใช้งานจากตั้งค่าระบบ`,
      );
  }
}

// Resolve authoritative material names from stock_raw_material_codes while keeping unchanged legacy snapshots intact.
export function validatePaperMaterialSelection(
  input: PaperInput,
  previous: PaperRecord | null,
  materials: readonly PaperRawMaterial[],
): PaperInput {
  const byCode = new Map(materials.map((item) => [item.code, item]));
  return {
    ...input,
    lines: input.lines.map((line) => {
      const saved = previous?.lines.find(
        (item) =>
          item.lineNo === line.lineNo && item.materialCode === line.materialCode,
      );
      const matched = byCode.get(line.materialCode);
      if (saved) {
        if (matched && line.materialName === matched.name) {
          return { ...line, materialName: matched.name };
        }
        return { ...line, materialName: saved.materialName };
      }
      if (!matched) {
        throw new PaperValidationError(
          `แถว ${line.lineNo}: กรุณาเลือกรหัสวัตถุดิบที่เปิดใช้งานจากทะเบียน`,
        );
      }
      return { ...line, materialName: matched.name };
    }),
  };
}

export function rowsFromPaper(record: PaperRecord): PaperRow[] {
  const rows = blankPaperRows();
  for (const { lineNo, ...row } of record.lines) rows[lineNo - 1] = row;
  return rows;
}

export function paperStatus(lines: PaperLine[]): string {
  const results = lines.flatMap((row) => paperChecks.map(({ key }) => row[key]));
  return results.includes("fail")
    ? "ไม่ผ่าน"
    : results.includes("acceptable")
      ? "ยอมรับได้"
      : "ผ่าน";
}

export function validatePaperIdentity(
  id: unknown,
  version: unknown,
): { id: string; version: string } {
  if (
    typeof id !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      id,
    ) ||
    typeof version !== "string" ||
    !/^[1-9]\d{0,18}$/.test(version) ||
    BigInt(version) >= BigInt("9223372036854775807")
  )
    throw new PaperValidationError("รหัสหรือ Version เอกสารไม่ถูกต้อง");
  return { id, version };
}
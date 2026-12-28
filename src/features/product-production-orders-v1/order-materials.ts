import type { BOMState, Formula, StockIngredientOption } from "../bom/bom-domain";
import type { FormulaLineSnapshot } from "../production-flow/production-flow-domain";

/** One editable line of the requisition. The usage rate is kept so changing the output rescales every row. */
export type MaterialRow = {
  id: string;
  code: string;
  name: string;
  unit: string;
  /** Quantity for an amount of 1, which is the BOM formula as it is; null until a valid quantity is entered. */
  perUnit: number | null;
  /** What the user is typing, so "0.0" is not reformatted halfway. */
  text: string | null;
  /** Added in this form instead of coming from the formula. */
  added: boolean;
};
export type OrderMaterialInput = { materialId: string; code: string; name: string; unit: string; quantity: number };

export const MANUAL_MATERIAL_PREFIX = "manual:";
export const isManualMaterial = (id: string) => id.startsWith(MANUAL_MATERIAL_PREFIX);
export const manualMaterial = (uuid: string): MaterialRow => ({
  id: MANUAL_MATERIAL_PREFIX + uuid, code: "", name: "", unit: "", perUnit: null, text: null, added: true,
});
/** The form always shows at least this many rows, like the paper sheet. Untouched rows are never saved. */
export const MIN_MATERIAL_ROWS = 5;
export const isBlankMaterial = (row: MaterialRow) =>
  isManualMaterial(row.id) && !row.code.trim() && !row.name.trim() && !row.unit && !row.text && row.perUnit === null;
export const padMaterials = (rows: MaterialRow[]): MaterialRow[] => [
  ...rows,
  ...Array.from({ length: Math.max(0, MIN_MATERIAL_ROWS - rows.length) }, () => manualMaterial(crypto.randomUUID())),
];
/** Uses the first untouched row before making the table longer. */
export function insertMaterial(rows: MaterialRow[], next: MaterialRow) {
  const index = rows.findIndex(isBlankMaterial);
  return index < 0 ? [...rows, next] : rows.with(index, next);
}
export const stockMaterial = (option: StockIngredientOption): MaterialRow => ({
  id: option.id, code: option.code, name: option.name, unit: option.unit, perUnit: null, text: null, added: true,
});

export function materialsFromFormula(formula: Formula, masters: BOMState["masters"]): MaterialRow[] {
  return formula.ingredients.map((item) => {
    const master = masters.find((row) => row.id === item.materialId);
    return {
      id: item.materialId, code: master?.code ?? item.materialCode ?? "", name: master?.name ?? item.materialName ?? "",
      unit: item.unit, perUnit: item.quantity, text: null, added: false,
    };
  });
}
export const materialsFromOrder = (items: FormulaLineSnapshot["ingredients"], amount: number): MaterialRow[] => items.map((item) => ({
  id: item.materialId, code: item.code, name: item.name, unit: item.unit,
  perUnit: item.quantity / amount, text: null, added: false,
}));
/** A new formula replaces the old formula's rows; rows the user added stay. */
export const replaceFormulaRows = (current: MaterialRow[], next: MaterialRow[]) =>
  padMaterials([...next, ...current.filter((row) => row.added && !isBlankMaterial(row) && !next.some((item) => item.id === row.id))]);

/** Drops float noise such as 0.30000000000000004 without losing tiny dye quantities. */
export const materialQuantity = (row: MaterialRow, output: number) =>
  row.perUnit === null ? 0 : Number((row.perUnit * output).toPrecision(12));
export function enterQuantity(row: MaterialRow, text: string, output: number): MaterialRow {
  const value = Number(text);
  return { ...row, text, perUnit: output > 0 && Number.isFinite(value) && value > 0 ? value / output : null };
}

export function materialsError(rows: MaterialRow[], output: number) {
  if (rows.every(isBlankMaterial)) return "กรุณาเพิ่มวัตถุดิบอย่างน้อย 1 รายการ";
  for (const [index, row] of rows.entries()) {
    if (isBlankMaterial(row)) continue;
    if (isManualMaterial(row.id) && !row.name.trim()) return `วัตถุดิบลำดับ ${index + 1}: กรุณากรอกชื่อ`;
    if (!(materialQuantity(row, output) > 0)) return `วัตถุดิบลำดับ ${index + 1}: ปริมาณที่ใช้ต้องมากกว่า 0`;
    if (!row.unit.trim()) return `วัตถุดิบลำดับ ${index + 1}: กรุณาเลือกหน่วย`;
  }
  return "";
}
export const materialsInput = (rows: MaterialRow[], output: number): OrderMaterialInput[] => rows.filter((row) => !isBlankMaterial(row)).map((row) => ({
  materialId: row.id, code: row.code.trim(), name: row.name.trim(), unit: row.unit.trim(), quantity: materialQuantity(row, output),
}));

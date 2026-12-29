export const INSPECTION_TITLE = "ใบบันทึกการตรวจรับวัสดุ";
export const INSPECTION_KIND = "material_receiving_inspection";
export const INSPECTION_FORM_CODE = "FR - P2 - 21 / Rev.02";
export const INSPECTION_ROW_COUNT = 15;

export const MEASUREMENT_LABELS = {
  width: "กว้าง", length: "ยาว", height: "สูง", weight: "น้ำหนัก", id: "ID", od: "OD",
} as const;
export type Measurement = keyof typeof MEASUREMENT_LABELS;
export const INSPECTION_GROUPS = [
  { key: "carton", title: "การตรวจรับลัง/สติ๊กเกอร์", specLabel: "สเปค", fields: ["width", "length", "height"] },
  { key: "bottle", title: "การตรวจรับขวด/ถัง", specLabel: "สเปค", fields: ["width", "length", "height", "weight", "id", "od"] },
  { key: "cap", title: "การตรวจรับฝา", specLabel: "สเปคฝา", fields: ["id", "od", "height"] },
] as const satisfies readonly { key: string; title: string; specLabel: string; fields: readonly Measurement[] }[];
export type GroupKey = (typeof INSPECTION_GROUPS)[number]["key"];
export type InspectionResult = "" | "pass" | "fail";
export type InspectionRow = {
  measurements: Record<Measurement, string>;
  result: InspectionResult;
  note: string;
};
export type InspectionGroup = { spec: string; rows: InspectionRow[] };
export type MaterialReceivingInspection = {
  id: string;
  document_no: string; // This inspection's own generated number.
  doc_no: string; // The PR/PO reference printed on FR-P2-21; not a generated document number.
  receive_date: string;
  quantity: string;
  quantity_unit: string; // Unit name from Settings; documents saved before this field have none.
  supplier: string;
  inspector: string;
  groups: Record<GroupKey, InspectionGroup>;
  created_at: string;
  updated_at: string;
};
export type InspectionErrors = Record<string, string>;

export function blankInspectionRow(): InspectionRow {
  return { measurements: { width: "", length: "", height: "", weight: "", id: "", od: "" }, result: "", note: "" };
}
function blankGroup(): InspectionGroup {
  return { spec: "", rows: Array.from({ length: INSPECTION_ROW_COUNT }, blankInspectionRow) };
}
export function blankInspection(receiveDate = ""): MaterialReceivingInspection {
  return {
    id: "", document_no: "", doc_no: "", receive_date: receiveDate, quantity: "", quantity_unit: "", supplier: "", inspector: "",
    groups: { carton: blankGroup(), bottle: blankGroup(), cap: blankGroup() },
    created_at: "", updated_at: "",
  };
}
export function inspectionQuantity(document: MaterialReceivingInspection): string {
  return [document.quantity, document.quantity_unit].filter(Boolean).join(" ");
}
export function summarizeInspection(group: InspectionGroup) {
  const pass = group.rows.filter((row) => row.result === "pass").length;
  const fail = group.rows.filter((row) => row.result === "fail").length;
  return { pass, fail, checked: pass + fail };
}
export function summarizeDocument(document: MaterialReceivingInspection) {
  return INSPECTION_GROUPS.reduce((total, group) => {
    const result = summarizeInspection(document.groups[group.key]);
    return { pass: total.pass + result.pass, fail: total.fail + result.fail, checked: total.checked + result.checked };
  }, { pass: 0, fail: 0, checked: 0 });
}
function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
function decimal(value: string): boolean {
  return /^\d+(?:\.\d+)?$/.test(value.trim()) && Number.isFinite(Number(value));
}
export function validateInspection(draft: MaterialReceivingInspection, records: readonly MaterialReceivingInspection[]): InspectionErrors {
  const errors: InspectionErrors = {};
  if (draft.id && !records.some((record) => record.id === draft.id)) errors.id = "ไม่พบเอกสารเดิม";
  if (!validDate(draft.receive_date)) errors.receive_date = "กรุณาระบุวันที่รับที่ถูกต้อง";
  if (!draft.doc_no.trim() || draft.doc_no.length > 100) errors.doc_no = "กรุณาระบุเลขที่ PR/PO ไม่เกิน 100 ตัวอักษร";
  if (!decimal(draft.quantity) || Number(draft.quantity) <= 0 || draft.quantity.length > 40) errors.quantity = "กรุณาระบุจำนวนมากกว่า 0";
  if ((draft.quantity_unit ?? "").length > 100) errors.quantity_unit = "หน่วยนับต้องไม่เกิน 100 ตัวอักษร";
  if (!draft.supplier.trim() || draft.supplier.length > 200) errors.supplier = "กรุณาระบุผู้ส่งมอบ ไม่เกิน 200 ตัวอักษร";
  if (!draft.inspector.trim() || draft.inspector.length > 200) errors.inspector = "กรุณาระบุผู้ตรวจรับ ไม่เกิน 200 ตัวอักษร";
  let checked = 0;
  for (const config of INSPECTION_GROUPS) {
    const group = draft.groups[config.key];
    if (group.rows.length !== INSPECTION_ROW_COUNT) errors[config.key] = `${config.title} ต้องมี 15 แถว`;
    if (group.spec.length > 1000) errors[`${config.key}.spec`] = `${config.specLabel} ต้องไม่เกิน 1000 ตัวอักษร`;
    const allowed: readonly Measurement[] = config.fields;
    group.rows.forEach((row, index) => {
      const key = `${config.key}.${index}`;
      const started = row.result !== "" || row.note.trim() !== "" || Object.values(row.measurements).some((value) => value.trim() !== "");
      if (!started) return;
      if (!group.spec.trim()) errors[`${config.key}.spec`] = `กรุณาระบุ${config.specLabel} ของ${config.title}`;
      if (row.result !== "pass" && row.result !== "fail") errors[`${key}.result`] = `${config.title} แถว ${index + 1}: กรุณาระบุผลผ่านหรือไม่ผ่าน`;
      else checked += 1;
      if (row.note.length > 1000) errors[`${key}.note`] = `${config.title} แถว ${index + 1}: หมายเหตุยาวเกินกำหนด`;
      for (const field of Object.keys(MEASUREMENT_LABELS) as Measurement[]) {
        const value = row.measurements[field];
        if (value.trim() && (!allowed.includes(field) || !decimal(value) || value.length > 40)) {
          errors[`${key}.${field}`] = `${config.title} แถว ${index + 1}: ${MEASUREMENT_LABELS[field]} ไม่ถูกต้อง`;
        }
      }
    });
  }
  if (!checked) errors.results = "กรุณาระบุผลตรวจรับอย่างน้อย 1 รายการ";
  return errors;
}
export function saveInspection(records: readonly MaterialReceivingInspection[], draft: MaterialReceivingInspection, id: string, at: string) {
  if (Object.keys(validateInspection(draft, records)).length) throw new Error("Invalid material receiving inspection");
  const previous = records.find((record) => record.id === draft.id);
  const saved: MaterialReceivingInspection = {
    ...structuredClone(draft), id: previous?.id ?? id,
    doc_no: draft.doc_no.trim(), quantity: draft.quantity.trim(), supplier: draft.supplier.trim(), inspector: draft.inspector.trim(),
    created_at: previous?.created_at ?? at, updated_at: at,
  };
  return { saved };
}

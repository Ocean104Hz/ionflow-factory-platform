import { documentRows, excelNumber, type HistoryExport } from "@/src/components/factory/history-export";
import { formatThaiDate } from "@/src/lib/date/thai-date";
import {
  EFFERVESCENT_MATERIAL_FIELD_LABELS,
  EFFERVESCENT_MATERIAL_QUANTITY_FIELDS,
  type EffervescentMaterialLedgerSheet,
} from "./effervescent_material_ledger_domain";

export const effervescentMaterialLedgerExport: HistoryExport<EffervescentMaterialLedgerSheet> = {
  fileName: "Effervescent-Material-Ledger",
  documentNo: (sheet) => sheet.doc_no,
  exportRows: (sheet) => documentRows(
    {
      "เลขที่เอกสาร": sheet.doc_no,
      "วันที่บันทึก": formatThaiDate(sheet.record_date),
      "รายการผลิต": sheet.production_list,
      "ผู้จัดทำ": sheet.prepared_by,
      "ผู้ตรวจสอบ": sheet.checked_by,
    },
    sheet.rows,
    (row) => ({
      "ลำดับ": row.no,
      "รหัสวัตถุดิบ": row.code,
      "ชื่อวัตถุดิบ": row.material_name,
      "หน่วย": row.unit,
      ...Object.fromEntries(EFFERVESCENT_MATERIAL_QUANTITY_FIELDS.map((field) => [EFFERVESCENT_MATERIAL_FIELD_LABELS[field], excelNumber(row[field])])),
      "หมายเหตุ": row.remark,
    }),
  ),
};

import { documentRows, excelNumber, type HistoryExport } from "@/src/components/factory/history-export";
import { formatThaiDate } from "@/src/lib/date/thai-date";
import {
  getOrganicMaterialUsedRows,
  ORGANIC_QC_RESULTS,
  type OrganicQcResult,
  type OrganicRawMaterialReceivingSheet,
} from "./organic_raw_material_receiving_domain";

const result = (value: OrganicQcResult) => ORGANIC_QC_RESULTS.find((option) => option.value === value)?.label ?? "";

export const organicRawMaterialReceivingExport: HistoryExport<OrganicRawMaterialReceivingSheet> = {
  fileName: "Organic-Raw-Material-Receiving",
  documentNo: (sheet) => sheet.document_date,
  exportRows: (sheet) => documentRows(
    {
      "วันที่เอกสาร": formatThaiDate(sheet.document_date),
      "ผู้รับ": sheet.received_by,
      "ผู้ตรวจสอบ": sheet.inspected_by,
    },
    getOrganicMaterialUsedRows(sheet),
    (row) => ({
      "ลำดับ": row.row_number,
      "รหัสวัตถุดิบ": row.material_code,
      "รหัส Supplier": row.supplier_code,
      "จำนวน": excelNumber(row.quantity),
      "หน่วย": row.unit,
      "น้ำหนัก": result(row.qc_weight),
      "สิ่งปนเปื้อน": result(row.qc_contamination),
      "กายภาพ": result(row.qc_physical),
      "สี": result(row.qc_color),
      "หมายเหตุ": row.remark,
    }),
  ),
};

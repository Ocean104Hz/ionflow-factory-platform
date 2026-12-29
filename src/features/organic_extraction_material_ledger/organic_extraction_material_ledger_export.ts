import { documentRows, excelNumber, type HistoryExport } from "@/src/components/factory/history-export";
import { formatThaiDate } from "@/src/lib/date/thai-date";
import {
  calculateOrganicExtractionMaterialClosingBalance,
  type OrganicExtractionMaterialLedgerSheet,
} from "./organic_extraction_material_ledger_domain";

export const organicExtractionMaterialLedgerExport: HistoryExport<OrganicExtractionMaterialLedgerSheet> = {
  fileName: "Organic-Extraction-Material-Ledger",
  documentNo: (sheet) => sheet.doc_no,
  exportRows: (sheet) => documentRows(
    {
      "เลขที่เอกสาร": sheet.doc_no,
      "วันที่เอกสาร": formatThaiDate(sheet.document_date),
      "ผู้จัดทำ": sheet.prepared_by,
      "ผู้ตรวจสอบ": sheet.inspected_by,
    },
    sheet.rows,
    (row) => ({
      "ลำดับ": row.row_number,
      "รหัสวัตถุดิบ": row.material_code,
      "ชื่อวัตถุดิบ": row.material_name,
      "หน่วย": row.unit,
      "ยอดยกมา": excelNumber(row.opening_balance),
      "รับเข้า": excelNumber(row.received),
      "ใช้ผลิต": excelNumber(row.issued_for_production),
      "ปรับค่า": excelNumber(row.issued_adjustment),
      "ทิ้ง (เสีย)": excelNumber(row.issued_waste),
      "คงเหลือ": excelNumber(calculateOrganicExtractionMaterialClosingBalance(row)),
      "หมายเหตุ": row.remark,
    }),
  ),
};

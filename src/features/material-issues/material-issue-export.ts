import { documentRows, excelNumber, type HistoryExport } from "@/src/components/factory/history-export";
import { formatThaiDate } from "@/src/lib/date/thai-date";
import type { MaterialIssueRecord } from "./material-issue-domain";

export const materialIssueExport: HistoryExport<MaterialIssueRecord> = {
  fileName: "Material-Issue",
  documentNo: (record) => record.documentNo,
  exportRows: ({ documentNo, header, items, signers }) => documentRows(
    {
      "เลขที่เอกสาร": documentNo,
      "วันที่": formatThaiDate(header.issueDate),
      "สถานที่": header.location,
      "ชื่อผลิตภัณฑ์": header.productName,
      "จำนวนผลิตภัณฑ์": excelNumber(header.quantity),
      "ฝ่าย": header.department,
      "ผู้เบิก": signers.requestedBy,
      "ผู้จ่าย": signers.issuedBy,
      "ผู้ตรวจสอบ": signers.inspectedBy,
    },
    items,
    (item, index) => ({
      "ลำดับ": index + 1,
      "รหัสวัสดุ": item.materialCode,
      "รายการวัสดุ": item.materialName,
      "จำนวนเบิก": excelNumber(item.quantity),
      "หน่วย": item.unit,
      "ชำรุด": item.isDamaged ? "ใช่" : "",
      "เบิกเพิ่ม": item.isAdditional ? "ใช่" : "",
    }),
  ),
};

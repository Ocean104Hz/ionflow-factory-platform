import { excelNumber, type HistoryExport } from "@/src/components/factory/history-export";
import { formatThaiDate } from "@/src/lib/date/thai-date";
import { ncDecisions, type NCReport } from "./nc-report-types";

export const ncReportExport: HistoryExport<NCReport> = {
  fileName: "NC-Report",
  documentNo: (row) => row.doc_no,
  exportRows: (row) => [{
    "เลขที่เอกสาร": row.doc_no,
    "วันที่": formatThaiDate(row.doc_date),
    "ผู้พบ": row.discoverer,
    "แผนก": row.department,
    "ชื่อสินค้า": row.product_name,
    "จำนวน": excelNumber(row.quantity),
    "หน่วย": row.unit,
    "วันที่ผลิต": formatThaiDate(row.production_date),
    "รหัสการผลิต": row.production_code,
    "ปัญหา/ข้อบกพร่อง": row.problem_defect,
    "แนวทางแก้ไข": row.countermeasure,
    "ผลตัดสินใจ": ncDecisions.filter(([key]) => row.decisions[key]).map(([, label]) => label).join(", "),
    "ผู้อนุมัติ": row.approver_name,
  }],
};

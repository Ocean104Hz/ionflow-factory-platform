import { documentRows, excelNumber, type HistoryExport } from "@/src/components/factory/history-export";
import { formatThaiDate } from "@/src/lib/date/thai-date";
import {
  INSPECTION_GROUPS,
  MEASUREMENT_LABELS,
  type Measurement,
  type MaterialReceivingInspection,
} from "./material-receiving-inspection-domain";

const results = { "": "", pass: "ผ่าน", fail: "ไม่ผ่าน" } as const;

/** One row per checked piece; the untouched rows of the 15-row paper tables are left out. */
export const materialReceivingInspectionExport: HistoryExport<MaterialReceivingInspection> = {
  fileName: "Material-Receiving-Inspection",
  documentNo: (row) => row.document_no || row.doc_no,
  exportRows: (document) => documentRows(
    {
      "เลขที่เอกสาร": document.document_no,
      "วันที่รับ": formatThaiDate(document.receive_date),
      "เลขที่ PR/PO": document.doc_no,
      "ผู้ส่งมอบ": document.supplier,
      "จำนวน": excelNumber(document.quantity),
      "หน่วยนับ": document.quantity_unit,
      "ผู้ตรวจรับ": document.inspector,
    },
    INSPECTION_GROUPS.flatMap((group) =>
      document.groups[group.key].rows
        .map((row, index) => ({ row, no: index + 1, title: group.title, spec: document.groups[group.key].spec }))
        .filter(({ row }) => row.result || row.note.trim() || Object.values(row.measurements).some((value) => value.trim())),
    ),
    ({ row, no, title, spec }) => ({
      "การตรวจรับ": title,
      "สเปค": spec,
      "ลำดับ": no,
      ...Object.fromEntries((Object.keys(MEASUREMENT_LABELS) as Measurement[]).map((key) => [MEASUREMENT_LABELS[key], excelNumber(row.measurements[key])])),
      "ผล": results[row.result],
      "หมายเหตุ": row.note,
    }),
  ),
};

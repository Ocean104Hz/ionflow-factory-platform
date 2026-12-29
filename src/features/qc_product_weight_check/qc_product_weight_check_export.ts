import { documentRows, excelNumber, type HistoryExport } from "@/src/components/factory/history-export";
import { formatThaiDate } from "@/src/lib/date/thai-date";
import {
  QC_WEIGHT_GROUP_KEYS,
  QC_WEIGHT_RESULT_OPTIONS,
  type QcProductWeightCheckDocument,
} from "./qc_product_weight_check_domain";

export const qcProductWeightCheckExport: HistoryExport<QcProductWeightCheckDocument> = {
  fileName: "QC-Product-Weight",
  documentNo: (document) => document.doc_no,
  exportRows: (document) => documentRows(
    {
      "เลขที่เอกสาร": document.doc_no,
      "วันที่เอกสาร": formatThaiDate(document.doc_date),
      "ชื่อผลิตภัณฑ์": document.product_name,
      "หมายเลขบ็อกซ์": document.lot_no,
      "ขนาดบรรจุ": excelNumber(document.pack_size),
      "จำนวนบรรจุ": excelNumber(document.pack_count),
      "เกณฑ์น้ำหนัก": document.weight_spec,
      "ผู้จัดทำ": document.prepared_by,
      "ผู้ตรวจสอบ": document.checked_by,
      "หมายเหตุ": document.remark,
    },
    document.rows,
    (row, index) => ({
      "ลำดับ": index + 1,
      "เวลา": row.time,
      ...Object.fromEntries(QC_WEIGHT_GROUP_KEYS.flatMap((key, group) =>
        row.measurements[key].map((value, reading) => [`กลุ่ม ${group + 1} ครั้งที่ ${reading + 1}`, excelNumber(value)]),
      )),
      "ค่าเฉลี่ย": excelNumber(row.average),
      "ผล": QC_WEIGHT_RESULT_OPTIONS.find((option) => option.value === row.result)?.label ?? "",
    }),
  ),
};

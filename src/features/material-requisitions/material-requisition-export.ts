import { documentRows, excelNumber, type HistoryExport } from "@/src/components/factory/history-export";
import { formatThaiDate } from "@/src/lib/date/thai-date";
import { profiles, type Requisition } from "./material-requisition-domain";

export const materialRequisitionExport: HistoryExport<Requisition> = {
  fileName: "Material-Requisition",
  documentNo: (row) => row.doc_no,
  exportRows: (document) => documentRows(
    {
      "เลขที่เอกสาร": document.doc_no,
      "วันที่เอกสาร": formatThaiDate(document.date),
      "โรงงาน": profiles[document.profile].label,
      "สถานที่": document.location,
      "ผู้เบิก": document.requisitioner_production_supervisor,
    },
    [
      ...document.material_details.map((row) => ({ kind: "วัสดุ", name: row.m_item_name, size: row.m_size, qty: row.m_qty, unit: row.m_unit, note: row.m_desc })),
      ...document.wip_materials.map((row) => ({ kind: "WIP", name: row.w_item_name, size: row.w_size, qty: row.w_qty, unit: row.w_unit, note: row.w_desc })),
    ],
    (row, index) => ({
      "ลำดับ": index + 1,
      "ชนิดรายการ": row.kind,
      "รายการ": row.name,
      "ขนาด": excelNumber(row.size),
      "จำนวน": excelNumber(row.qty),
      "หน่วย": row.unit,
      "หมายเหตุ": row.note,
    }),
  ),
};

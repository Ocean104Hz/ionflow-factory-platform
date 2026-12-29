import { documentRows, excelNumber, type HistoryExport } from "@/src/components/factory/history-export";
import { formatThaiDate } from "@/src/lib/date/thai-date";
import { statusLabel, type PR } from "./pr-domain";

export const purchaseRequisitionExport: HistoryExport<PR> = {
  fileName: "Purchase-Requisition",
  documentNo: (row) => row.number,
  exportRows: (pr) => documentRows(
    {
      "เลขที่ PR": pr.number,
      "วันที่เอกสาร": formatThaiDate(pr.date),
      "ผู้ขอซื้อ": pr.requester,
      "แผนก": pr.department,
      "คลัง": pr.warehouseName,
      "วันที่ต้องการ": formatThaiDate(pr.neededDate),
      "วัตถุประสงค์": pr.purpose,
      "ผู้อนุมัติ": pr.approver,
      "สถานะ": statusLabel[pr.status],
    },
    pr.items,
    (item, index) => ({
      "ลำดับ": index + 1,
      "รหัสสินค้า": item.code,
      "รายการ": item.name,
      "ผู้จำหน่าย": item.supplierName,
      "รายละเอียด": item.specification,
      "จำนวน": excelNumber(item.quantity),
      "หน่วย": item.unit,
      "ราคาต่อหน่วย": excelNumber(item.price),
      "จำนวนที่ออก PO แล้ว": excelNumber(item.orderedQuantity),
      "หมายเหตุ": item.remarks,
    }),
  ),
};

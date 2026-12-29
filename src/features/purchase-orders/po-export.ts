import { documentRows, excelNumber, type HistoryExport } from "@/src/components/factory/history-export";
import { formatThaiDate } from "@/src/lib/date/thai-date";
import { lineAmount, poStatuses, type PurchaseOrder } from "./po-domain";

export const purchaseOrderExport: HistoryExport<PurchaseOrder> = {
  fileName: "Purchase-Order",
  documentNo: (row) => row.po_no,
  exportRows: (order) => documentRows(
    {
      "เลขที่ PO": order.po_no,
      "วันที่เอกสาร": formatThaiDate(order.po_date),
      "ผู้ขาย": order.supplier_name_snapshot,
      "คลัง / Site": order.warehouse_name,
      "อ้างอิง PR": order.request_ref_no,
      "สถานะ": poStatuses[order.status],
      "สกุลเงิน": order.currency_code,
    },
    order.items,
    (item, index) => ({
      "ลำดับ": index + 1,
      "รหัสสินค้า": item.material_code_snapshot,
      "รายการ": item.material_name_snapshot,
      "จำนวนสั่งซื้อ": excelNumber(item.ordered_qty),
      "จำนวนที่รับแล้ว": excelNumber(item.received_qty),
      "หน่วย": item.unit,
      "ราคาต่อหน่วย": excelNumber(item.unit_price),
      "ส่วนลด": excelNumber(item.discount_amount),
      "ภาษี": excelNumber(item.tax_amount),
      "ยอดก่อนภาษี": Number(lineAmount(item)) / 100,
      "กำหนดส่ง": formatThaiDate(item.expected_delivery_date),
      "หมายเหตุ": item.remarks,
    }),
  ),
};

import { documentRows, excelNumber, type HistoryExport } from "@/src/components/factory/history-export";
import { formatThaiDate } from "@/src/lib/date/thai-date";
import type { FinishedGoodsOrder } from "./finished-goods-order-domain";

export const finishedGoodsOrderExport: HistoryExport<FinishedGoodsOrder> = {
  fileName: "Finished-Goods-Order",
  documentNo: (row) => row.documentNumber,
  exportRows: (order) => documentRows(
    {
      "เลขที่เอกสาร": order.documentNumber,
      "วันที่": formatThaiDate(order.date),
      "สถานที่": order.locationName,
      "เหตุผล": order.reason,
      "ผู้รับผิดชอบ": order.responsible.name,
      "ผู้อนุมัติ": order.approver.name,
    },
    order.items,
    (item, index) => ({
      "ลำดับ": index + 1,
      "รหัสสินค้า": item.code,
      "รายการ": item.name,
      "จำนวน": excelNumber(item.quantity),
      "หน่วย": order.unitNames[item.unit] ?? item.unit,
      "หมายเหตุ": item.note,
    }),
  ),
};

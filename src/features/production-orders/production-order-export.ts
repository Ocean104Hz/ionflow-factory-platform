import { documentRows, excelNumber, type HistoryExport } from "@/src/components/factory/history-export";
import { formatThaiDate } from "@/src/lib/date/thai-date";
import type { ProductionOrder } from "@/src/lib/mock-data";

export const productionOrderExport: HistoryExport<ProductionOrder> = {
  fileName: "Production-Order",
  documentNo: (row) => row.number,
  exportRows: (order) => documentRows(
    {
      "เลขที่คำสั่งการผลิต": order.number,
      "อ้างอิง SO": order.salesOrder,
      "วันที่": formatThaiDate(order.date),
      "บริษัทต้นทาง": order.company,
      "ลูกค้า": order.customer,
      "เอกสาร": order.document,
      "วัตถุดิบ": order.material,
      "การอนุมัติ": order.approval,
      "การผลิต": order.production,
    },
    order.items,
    (item, index) => ({
      "ลำดับ": index + 1,
      "รหัสสินค้า": item.sku,
      "รายการ": item.name,
      "จำนวน": excelNumber(item.quantity),
      "หน่วย": item.unit,
      "Lot No.": item.lotNo,
      "หมายเหตุ": item.note,
    }),
  ),
};

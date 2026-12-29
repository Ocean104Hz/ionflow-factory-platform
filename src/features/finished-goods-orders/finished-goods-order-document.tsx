"use client";

import { Printer } from "lucide-react";

import { Button } from "@/src/components/ui/button";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/src/components/ui/dialog";

import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/src/components/ui/table";

import { formatThaiDate } from "@/src/lib/date/thai-date";

import { FINISHED_GOODS_FIELD_LABEL, type FinishedGoodsOrder } from "./finished-goods-order-domain";

const title = "ใบสั่งผลิตสินค้าสำเร็จรูป";
const formNo = "FR-P2-04/Rev.00";

type Props = {
  order: FinishedGoodsOrder | null;
  onClose: () => void;
  onPrint: (order: FinishedGoodsOrder) => void;
};

function unitName(
  order: FinishedGoodsOrder,
  id: string,
) {
  return order.unitNames[id] ?? id;
}

function reasons(order: FinishedGoodsOrder): string {
  return [
    order.stock ? "เพื่อสต็อก" : "",
    order.order ? "มีออเดอร์" : "",
    order.other
      ? `อื่น ๆ: ${order.otherReason}`
      : "",
  ]
    .filter(Boolean)
    .join(" / ");
}

function Field({
  label,
  value,
}: {
  label: string;
  value: string;
}) {
  return (
    <div className="min-w-0 rounded-lg border p-3">
      <p className="text-xs text-muted-foreground">
        {label}
      </p>

      <p className="text-sm font-medium wrap-break-word">
        {value || "-"}
      </p>
    </div>
  );
}

export function FinishedGoodsOrderViewDialog({
  order,
  onClose,
  onPrint,
}: Props) {
  return (
    <Dialog
      open={order !== null}
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
    >
      <DialogContent className="factory-itech-theme flex max-h-[90dvh] flex-col gap-4 overflow-y-auto sm:max-w-5xl">
        {order && (
          <>
            <DialogHeader>
              <DialogTitle>
                {title} · {order.documentNumber}
              </DialogTitle>

              <DialogDescription>
                {formNo} · ดูรายละเอียดเอกสาร
                (อ่านอย่างเดียว)
              </DialogDescription>
            </DialogHeader>

            {/* Document information */}
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Field
                label="เอกสารเลขที่"
                value={order.documentNumber}
              />

              <Field
                label="วันที่สั่งผลิต"
                value={formatThaiDate(order.date)}
              />

              <Field
                label="สถานที่"
                value={order.locationName}
              />

              <Field
                label="เหตุผล"
                value={reasons(order)}
              />
            </div>

            {/* Product details */}
            <div className="rounded-md border">
              <Table>
                <TableHeader variant="history">
                  <TableRow>
                    <TableHead
                      scope="col"
                      className="w-16 text-center"
                    >
                      ลำดับ
                    </TableHead>

                    <TableHead scope="col">
                      รหัสสินค้า
                    </TableHead>

                    <TableHead scope="col">
                      รายการสินค้า
                    </TableHead>

                    <TableHead
                      scope="col"
                      className="text-right"
                    >
                      จำนวน
                    </TableHead>

                    <TableHead scope="col">
                      หน่วย
                    </TableHead>

                    <TableHead scope="col">
                      หมายเหตุ
                    </TableHead>
                  </TableRow>
                </TableHeader>

                <TableBody>
                  {order.items.map((item, index) => (
                    <TableRow key={item.id}>
                      <TableCell className="text-center tabular-nums">
                        {index + 1}
                      </TableCell>

                      <TableCell>
                        {item.code}
                      </TableCell>

                      <TableCell className="whitespace-normal">
                        {item.name}
                      </TableCell>

                      <TableCell className="text-right tabular-nums">
                        {item.quantity}
                      </TableCell>

                      <TableCell>
                        {unitName(order, item.unit)}
                      </TableCell>

                      <TableCell className="whitespace-normal">
                        {item.note || "-"}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>

            {/* Signers */}
            <div className="grid gap-3 sm:grid-cols-2">
              <Field
                label="ผู้รับผิดชอบการผลิต"
                value={[
                  order.responsible.name,
                  order.responsible.date
                    ? formatThaiDate(
                        order.responsible.date,
                      )
                    : "",
                ]
                  .filter(Boolean)
                  .join(" · ")}
              />

              <Field
                label="ผู้อนุมัติ"
                value={[
                  order.approver.name,
                  order.approver.date
                    ? formatThaiDate(
                        order.approver.date,
                      )
                    : "",
                ]
                  .filter(Boolean)
                  .join(" · ")}
              />
            </div>

            {([
              ["สต็อกสินค้า", order.productPostings],
              ["สต็อกสินค้า BIO", order.stockPostings],
            ] as const).map(([page, postings]) =>
              postings?.length ? (
                <div key={page} className="rounded-lg border p-3 text-sm">
                  <p className="mb-1 font-medium">
                    ผลต่อ{page} ({FINISHED_GOODS_FIELD_LABEL[postings[0].field]})
                  </p>
                  <ul className="list-inside list-disc text-muted-foreground">
                    {postings.map((posting, index) => (
                      <li key={index}>
                        {posting.code}: {posting.field === "received_in" ? "+" : "−"}
                        {posting.quantity} · คงเหลือ {posting.remainingBefore || "0"} → {posting.remainingAfter}
                        {posting.added && " · เพิ่มสินค้าใหม่ให้อัตโนมัติ"}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null,
            )}

            {order.items.some((item) => item.pendingItemId) && (
              <div className="rounded-lg border p-3 text-sm">
                <p className="mb-1 font-medium">ผลต่อสินค้ารอบรรจุ ({order.stock ? "รับเข้า" : "บรรจุสินค้า"})</p>
                <ul className="list-inside list-disc text-muted-foreground">
                  {order.items.filter((item) => item.pendingItemId).map((item) => (
                    <li key={item.id}>{item.code}: {order.stock ? "+" : "−"}{item.quantity} {order.unitNames[item.unit]}</li>
                  ))}
                </ul>
              </div>
            )}

            <DialogFooter className="shrink-0 gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={onClose}
              >
                ปิด
              </Button>

              <Button
                type="button"
                onClick={() => onPrint(order)}
              >
                <Printer
                  className="size-4"
                  aria-hidden="true"
                />

                พิมพ์เอกสาร
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
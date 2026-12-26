
"use client";

import { Button } from "@/src/components/ui/button";

import {
  DialogClose,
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

import {
  PRODUCTION_PENDING_PACKING_MONTHS,
  PRODUCTION_PENDING_PACKING_MONTH_LABELS,
  PRODUCTION_PENDING_PACKING_MOVEMENT_FIELDS,
  type ProductionPendingPackingMovementField,
  type ProductionPendingPackingPeriod,
  type ProductionPendingPackingRow,
} from "./production_pending_packing_domain";

/* -------------------------------------------------------------------------- */
/* Field labels                                                               */
/* -------------------------------------------------------------------------- */

const FIELD_LABELS: Record<
  ProductionPendingPackingMovementField,
  string
> = {
  received: "รับเข้า (+)",
  used_for_production: "ใช้ผลิต",
  used_for_packaging: "บรรจุสินค้า",
  other_issues: "อื่น ๆ",
  transfer_kan_1: "กาญ 1",
  transfer_kan_3: "กาญ 3",
  transfer_ico: "ICO",
  transfer_bio: "BIO",
};

/* -------------------------------------------------------------------------- */
/* Component props                                                            */
/* -------------------------------------------------------------------------- */

export interface ProductionPendingPackingMonthlyDetailProps {
  period: Extract<
    ProductionPendingPackingPeriod,
    { view: "YEAR" }
  >;

  row: ProductionPendingPackingRow;
}

/* -------------------------------------------------------------------------- */
/* Helpers                                                                    */
/* -------------------------------------------------------------------------- */

function quantityLabel(value: string): string {
  if (value.trim() === "") {
    return "ว่าง";
  }

  return value;
}

/* -------------------------------------------------------------------------- */
/* Monthly detail                                                             */
/* -------------------------------------------------------------------------- */

export function ProductionPendingPackingMonthlyDetail({
  period,
  row,
}: ProductionPendingPackingMonthlyDetailProps) {
  const entries = new Map(
    row.year_months.map((entry) => [
      entry.month,
      entry.values,
    ]),
  );

  const fields =
    PRODUCTION_PENDING_PACKING_MOVEMENT_FIELDS;

  /* ------------------------------------------------------------------------ */
  /* Render                                                                   */
  /* ------------------------------------------------------------------------ */

  return (
    <DialogContent
      variant="preview"
      className="h-auto max-h-[calc(100dvh-1rem)] sm:h-auto sm:max-h-[85dvh] sm:max-w-6xl"
    >
      {/* Header */}
      <DialogHeader className="pr-8">
        <DialogTitle className="leading-relaxed">
          รายละเอียดรับ-จ่ายรายเดือน พ.ศ.{" "}
          {period.year_be}
        </DialogTitle>

        <DialogDescription className="wrap-break-word">
          {row.item.code_new} · {row.item.name}
        </DialogDescription>
      </DialogHeader>

      {/* Content */}
      <div className="min-h-0 min-w-0 flex-1 space-y-3 overflow-y-auto">

        {/* Information */}
        <p className="rounded-md border bg-muted/30 px-3 py-2 text-xs leading-relaxed text-muted-foreground">
          ดูข้อมูลเท่านั้น ·
          แสดงยอดเคลื่อนไหวรายเดือนจากข้อมูลหน้าบ้าน
          โดยไม่คำนวณยอดใหม่
        </p>

        {/* Empty state */}
        {entries.size === 0 && (
          <p
            role="status"
            className="rounded-md border p-3 text-sm text-muted-foreground"
          >
            ไม่พบรายละเอียดรายเดือนที่บันทึกไว้
            ในงวดที่เลือก
          </p>
        )}

        {/* Monthly table */}
        <Table
          className="min-w-max"
          containerProps={{
            className: "rounded-md border",
          }}
        >
          <TableHeader className="bg-muted/60">

            {/* Header row 1 */}
            <TableRow className="hover:bg-transparent">
              <TableHead
                rowSpan={2}
                scope="col"
                className="min-w-32"
              >
                เดือน
              </TableHead>

              <TableHead
                rowSpan={2}
                scope="col"
                className="min-w-28 text-right"
              >
                {FIELD_LABELS.received}
              </TableHead>

              <TableHead
                colSpan={3}
                scope="colgroup"
                className="border-l text-center"
              >
                จ่าย (-)
              </TableHead>

              <TableHead
                colSpan={4}
                scope="colgroup"
                className="border-l text-center"
              >
                โอน (-)
              </TableHead>
            </TableRow>

            {/* Header row 2 */}
            <TableRow className="hover:bg-transparent">
              {fields.slice(1).map((field) => (
                <TableHead
                  key={field}
                  scope="col"
                  className="min-w-24 text-right"
                >
                  {FIELD_LABELS[field]}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>

          {/* Table body */}
          <TableBody>
            {PRODUCTION_PENDING_PACKING_MONTHS.map(
              (month) => {
                const values = entries.get(month);

                return (
                  <TableRow key={month}>
                    <TableCell className="font-medium">
                      {
                        PRODUCTION_PENDING_PACKING_MONTH_LABELS[
                          month
                        ]
                      }
                    </TableCell>

                    {values ? (
                      fields.map((field) => (
                        <TableCell
                          key={field}
                          className="text-right tabular-nums"
                        >
                          {quantityLabel(values[field])}
                        </TableCell>
                      ))
                    ) : (
                      <TableCell
                        colSpan={fields.length}
                        className="text-center text-muted-foreground"
                      >
                        ไม่มีข้อมูลเดือนนี้
                      </TableCell>
                    )}
                  </TableRow>
                );
              },
            )}
          </TableBody>
        </Table>

        {/* Footer information */}
        <p className="text-xs text-muted-foreground">
          เดือนที่ไม่มีข้อมูลจะไม่ถูกแทนด้วย 0
          และไม่มีการคำนวณยอดสต๊อกอัตโนมัติ
        </p>
      </div>

      {/* Footer actions */}
      <DialogFooter>
        <DialogClose asChild>
          <Button
            type="button"
            variant="outline"
          >
            ปิดรายละเอียด
          </Button>
        </DialogClose>
      </DialogFooter>
    </DialogContent>
  );
}

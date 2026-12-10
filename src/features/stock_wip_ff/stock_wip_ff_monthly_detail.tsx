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
  STOCK_WIP_MONTH_SHEETS,
  STOCK_WIP_MOVEMENT_FIELDS,
  type StockWipMovementField,
  type StockWipPeriod,
  type StockWipRow,
} from "./stock_wip_ff_domain";

const FIELD_LABELS: Record<StockWipMovementField, string> = {
  received: "รับเข้า (+)",
  used_for_production: "ใช้ผลิต",
  used_for_packaging: "บรรจุสินค้า",
  other_issues: "อื่น ๆ",
  transfer_kan_1: "กาญ 1",
  transfer_kan_3: "กาญ 3",
  transfer_ico: "ICO",
  transfer_bio: "BIO",
};

interface StockWipMonthlyDetailProps {
  period: Extract<StockWipPeriod, { view: "YEAR" }>;
  sourceSheetName: string;
  row: StockWipRow;
}

function quantityLabel(value: string | null): string {
  if (value === null) return "ไม่มีช่อง";
  if (value === "") return "ว่าง";
  return value;
}

/** Read the twelve movement groups in the annual sheet, without editing or recalculating. */
export function StockWipMonthlyDetail({
  period,
  sourceSheetName,
  row,
}: StockWipMonthlyDetailProps) {
  const entries = new Map((row.year_months ?? []).map((entry) => [entry.month, entry.values]));
  const fields = STOCK_WIP_MOVEMENT_FIELDS;

  return (
    <DialogContent
      variant="preview"
      className="h-auto max-h-[calc(100dvh-1rem)] sm:h-auto sm:max-h-[85dvh] sm:max-w-6xl"
    >
      <DialogHeader className="pr-8">
        <DialogTitle className="leading-relaxed">
          รายละเอียดรับ-จ่ายรายเดือน พ.ศ. {period.year_be}
        </DialogTitle>
        <DialogDescription className="wrap-break-word">
          {row.item.code_new} · {row.item.name} · {sourceSheetName}
        </DialogDescription>
      </DialogHeader>

      <div className="min-h-0 min-w-0 flex-1 space-y-3 overflow-y-auto">
        <p className="rounded-md border bg-muted/30 px-3 py-2 text-xs leading-relaxed text-muted-foreground">
          ดูข้อมูลเท่านั้น · แสดงยอดเคลื่อนไหวจากชีตรายปีโดยไม่คำนวณยอดใหม่
        </p>
        {entries.size === 0 && (
          <p role="status" className="rounded-md border p-3 text-sm text-muted-foreground">
            ไม่พบรายละเอียดรายเดือนที่บันทึกไว้ กรุณาตรวจสอบการนำเข้า Excel ของงวดนี้
          </p>
        )}

        <Table
          className="min-w-max"
          containerProps={{ className: "rounded-md border" }}
        >
          <TableHeader className="bg-muted/60">
            <TableRow className="hover:bg-transparent">
              <TableHead rowSpan={2} scope="col" className="min-w-32">
                เดือน
              </TableHead>
              <TableHead rowSpan={2} scope="col" className="min-w-28 text-right">
                {FIELD_LABELS.received}
              </TableHead>
              <TableHead colSpan={3} scope="colgroup" className="border-l text-center">
                จ่าย (-)
              </TableHead>
              <TableHead colSpan={4} scope="colgroup" className="border-l text-center">
                โอน (-)
              </TableHead>
            </TableRow>
            <TableRow className="hover:bg-transparent">
              {fields.slice(1).map((field) => (
                <TableHead key={field} scope="col" className="min-w-24 text-right">
                  {FIELD_LABELS[field]}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {STOCK_WIP_MONTH_SHEETS.map(({ month, label }) => {
              const values = entries.get(month);
              return (
                <TableRow key={month}>
                  <TableCell className="font-medium">{label}</TableCell>
                  {values ? (
                    fields.map((field) => (
                      <TableCell key={field} className="text-right tabular-nums">
                        {quantityLabel(values[field])}
                      </TableCell>
                    ))
                  ) : (
                    <TableCell colSpan={fields.length} className="text-center text-muted-foreground">
                      ไม่มีข้อมูลเดือนนี้
                    </TableCell>
                  )}
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
        <p className="text-xs text-muted-foreground">
          เดือนที่ไม่มีข้อมูลจะไม่ถูกแทนด้วย 0
        </p>
      </div>

      <DialogFooter>
        <DialogClose asChild>
          <Button type="button" variant="outline">
            ปิดรายละเอียด
          </Button>
        </DialogClose>
      </DialogFooter>
    </DialogContent>
  );
}

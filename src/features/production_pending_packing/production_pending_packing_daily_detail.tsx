
"use client";

import { useId } from "react";
import { CalendarDays, X } from "lucide-react";

import { Badge } from "@/src/components/ui/badge";
import { Button } from "@/src/components/ui/button";

import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/src/components/ui/card";

import { Input } from "@/src/components/ui/input";

import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/src/components/ui/table";

import {
  createProductionPendingPackingDailyEntries,
  productionPendingPackingPeriodLabel,
  type ProductionPendingPackingMovementField,
  type ProductionPendingPackingRow,
  type ProductionPendingPackingSheet,
} from "./production_pending_packing_domain";

/* -------------------------------------------------------------------------- */
/* Movement columns                                                           */
/* -------------------------------------------------------------------------- */

interface MovementColumn {
  field: ProductionPendingPackingMovementField;
  label: string;
}

const RECEIVED_COLUMN = {
  field: "received",
  label: "รับเข้า (+)",
} as const satisfies MovementColumn;

const ISSUE_COLUMNS = [
  {
    field: "used_for_production",
    label: "ใช้ผลิต",
  },
  {
    field: "used_for_packaging",
    label: "บรรจุสินค้า",
  },
  {
    field: "other_issues",
    label: "อื่น ๆ",
  },
] as const satisfies readonly MovementColumn[];

const TRANSFER_COLUMNS = [
  {
    field: "transfer_kan_1",
    label: "กาญ 1",
  },
  {
    field: "transfer_kan_3",
    label: "กาญ 3",
  },
  {
    field: "transfer_ico",
    label: "ICO",
  },
  {
    field: "transfer_bio",
    label: "BIO",
  },
] as const satisfies readonly MovementColumn[];

const MOVEMENT_COLUMNS: readonly MovementColumn[] = [
  RECEIVED_COLUMN,
  ...ISSUE_COLUMNS,
  ...TRANSFER_COLUMNS,
];

/* -------------------------------------------------------------------------- */
/* Helpers                                                                    */
/* -------------------------------------------------------------------------- */

const DAY_FORMATTER = new Intl.DateTimeFormat("th-TH", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});

function formatDay(date: string): string {
  return DAY_FORMATTER.format(
    new Date(`${date}T00:00:00Z`),
  );
}

function isValidQuantity(value: string): boolean {
  const amount = value.trim();

  return (
    amount === "" ||
    /^\d+(?:\.\d+)?$/.test(amount)
  );
}

type DailyChangeHandler = (
  codeNew: string,
  date: string,
  field: ProductionPendingPackingMovementField,
  value: string,
) => void;

/* -------------------------------------------------------------------------- */
/* Daily quantity input                                                       */
/* -------------------------------------------------------------------------- */

interface DailyQuantityInputProps {
  row: ProductionPendingPackingRow;
  date: string;
  column: MovementColumn;
  onChange: DailyChangeHandler;
  disabled: boolean;
  helpId: string;
}

function DailyQuantityInput({
  row,
  date,
  column,
  onChange,
  disabled,
  helpId,
}: DailyQuantityInputProps) {
  const entry = row.daily.find(
    (candidate) => candidate.date === date,
  );

  const value =
    entry?.values[column.field] ?? "";

  const invalid = !isValidQuantity(value);

  return (
    <Input
      type="text"
      inputMode="decimal"
      autoComplete="off"
      value={value}
      disabled={disabled}
      aria-label={`${formatDay(date)} ${row.item.code_new} ${column.label}`}
      aria-describedby={helpId}
      aria-invalid={invalid}
      title={
        invalid
          ? "กรอกจำนวนตั้งแต่ 0 ขึ้นไป หรือปล่อยว่าง"
          : undefined
      }
      onChange={(event) =>
        onChange(
          row.item.code_new,
          date,
          column.field,
          event.currentTarget.value,
        )
      }
      className={
        "h-8 min-w-24 bg-surface text-right text-sm tabular-nums " +
        (invalid
          ? "border-danger bg-danger/5 text-danger"
          : "")
      }
    />
  );
}

/* -------------------------------------------------------------------------- */
/* Component props                                                            */
/* -------------------------------------------------------------------------- */

export interface ProductionPendingPackingDailyDetailProps {
  sheet: ProductionPendingPackingSheet;
  row: ProductionPendingPackingRow;
  onChange: DailyChangeHandler;
  onClose: () => void;
  disabled?: boolean;
}

/* -------------------------------------------------------------------------- */
/* Daily detail                                                               */
/* -------------------------------------------------------------------------- */

export function ProductionPendingPackingDailyDetail({
  sheet,
  row,
  onChange,
  onClose,
  disabled = false,
}: ProductionPendingPackingDailyDetailProps) {
  const helpId = useId();

  const period = sheet.period;

  const isMonthly = period.view === "MONTH";

  const dates = isMonthly
    ? createProductionPendingPackingDailyEntries(
        period.year_be,
        period.month,
      ).map((entry) => entry.date)
    : [];

  const validDates = new Set(dates);

  const filledDays = new Set(
    row.daily
      .filter(
        (entry) =>
          validDates.has(entry.date) &&
          Object.values(entry.values).some(
            (value) => value.trim() !== "",
          ),
      )
      .map((entry) => entry.date),
  ).size;

  /* ------------------------------------------------------------------------ */
  /* Render                                                                   */
  /* ------------------------------------------------------------------------ */

  return (
    <Card className="min-w-0 gap-4 rounded-lg py-4 shadow-none">

      {/* Header */}
      <CardHeader className="px-4 sm:px-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <CalendarDays
                className="size-4 text-primary"
                aria-hidden="true"
              />

              <Badge variant="outline">
                {disabled
                  ? "ดูข้อมูลเท่านั้น"
                  : "ข้อมูลรายวัน"}
              </Badge>
            </div>

            <CardTitle className="text-lg leading-relaxed">
              ข้อมูลรายวันของ {row.item.name}
            </CardTitle>

            <p className="text-sm text-muted-foreground">
              {row.item.code_new} ·{" "}
              {row.item.code_old ?? "—"}
            </p>

            <p className="text-xs text-muted-foreground">
              {productionPendingPackingPeriodLabel(period)}

              {isMonthly
                ? ` · ${filledDays}/${dates.length} วัน`
                : ""}
            </p>
          </div>

          <Button
            type="button"
            size="icon-sm"
            variant="outline"
            onClick={onClose}
            aria-label="ปิด"
            title="ปิด"
          >
            <X
              className="size-4"
              aria-hidden="true"
            />
          </Button>
        </div>
      </CardHeader>

      {/* Content */}
      <CardContent className="min-w-0 space-y-3 px-4 sm:px-5">
        {isMonthly ? (
          <>
            {/* Information */}
            <div className="rounded-md border bg-muted/30 px-3 py-2 text-xs leading-relaxed text-muted-foreground">
              {disabled
                ? "ขณะนี้อยู่ในโหมดดูข้อมูล กรุณาเปิดโหมดแก้ไขจากหน้าหลัก"
                : "การแก้ไขจะอยู่ในฉบับร่าง กรุณากดบันทึกข้อมูลจากหน้าสินค้ารอบรรจุ"}

              <p className="mt-1">
                การแก้ไขยอดรายวันไม่คำนวณยอดสรุปรายเดือนหรือรายปีอัตโนมัติ
              </p>
            </div>

            {/* Daily table */}
            <Table className="min-w-312.5">
              <TableHeader className="bg-muted/60">

                {/* Header row 1 */}
                <TableRow className="hover:bg-transparent">
                  <TableHead
                    rowSpan={2}
                    scope="col"
                    className="sticky left-0 z-10 w-36 bg-muted text-center"
                  >
                    วันที่บันทึก
                  </TableHead>

                  <TableHead
                    rowSpan={2}
                    scope="col"
                    className="min-w-32 text-center"
                  >
                    รับเข้า (+)
                  </TableHead>

                  <TableHead
                    colSpan={ISSUE_COLUMNS.length}
                    scope="colgroup"
                    className="border-l text-center"
                  >
                    จ่าย (-)
                  </TableHead>

                  <TableHead
                    colSpan={TRANSFER_COLUMNS.length}
                    scope="colgroup"
                    className="border-l text-center"
                  >
                    โอน (-)
                  </TableHead>
                </TableRow>

                {/* Header row 2 */}
                <TableRow className="hover:bg-transparent">
                  {ISSUE_COLUMNS.map(
                    (column, index) => (
                      <TableHead
                        key={column.field}
                        scope="col"
                        className={`min-w-28 text-right ${
                          index === 0
                            ? "border-l"
                            : ""
                        }`}
                      >
                        {column.label}
                      </TableHead>
                    ),
                  )}

                  {TRANSFER_COLUMNS.map(
                    (column, index) => (
                      <TableHead
                        key={column.field}
                        scope="col"
                        className={`min-w-28 text-right ${
                          index === 0
                            ? "border-l"
                            : ""
                        }`}
                      >
                        {column.label}
                      </TableHead>
                    ),
                  )}
                </TableRow>
              </TableHeader>

              {/* Table body */}
              <TableBody>
                {dates.map((date) => (
                  <TableRow key={date}>

                    {/* Sticky date column */}
                    <TableCell className="sticky left-0 z-10 bg-card px-3 font-medium tabular-nums">
                      <time dateTime={date}>
                        {formatDay(date)}
                      </time>
                    </TableCell>

                    {/* Movement columns */}
                    {MOVEMENT_COLUMNS.map((column) => (
                      <TableCell
                        key={column.field}
                        className={`p-1.5 ${
                          column.field ===
                            "used_for_production" ||
                          column.field ===
                            "transfer_kan_1"
                            ? "border-l"
                            : ""
                        }`}
                      >
                        <DailyQuantityInput
                          row={row}
                          date={date}
                          column={column}
                          onChange={onChange}
                          disabled={disabled}
                          helpId={helpId}
                        />
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>

            {/* Footer help */}
            <p
              id={helpId}
              className="text-xs leading-relaxed text-muted-foreground"
            >
              กรอกจำนวนตั้งแต่ 0 ขึ้นไป
              หรือปล่อยว่างได้
              (ไม่ต้องใส่จุลภาค)
            </p>
          </>
        ) : (
          <p className="rounded-md border bg-muted/30 p-4 text-sm text-muted-foreground">
            ข้อมูลรายวันสามารถแสดงได้เฉพาะมุมมองรายเดือน
          </p>
        )}
      </CardContent>
    </Card>
  );
}

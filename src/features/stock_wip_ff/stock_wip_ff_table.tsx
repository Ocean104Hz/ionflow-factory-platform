"use client";

import {
  RowActionItem,
  RowActionMenu,
} from "@/src/components/factory/row-action-menu";
import { CalendarDays, Trash2 } from "lucide-react";

import { Button } from "@/src/components/ui/button";
import { Input } from "@/src/components/ui/input";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/src/components/ui/table";

import {
  isValidStockWipQuantity,
  type StockWipRow,
  type StockWipSummaryField,
} from "./stock_wip_ff_domain";

/**
 * Stock WIP FF: controlled snapshot table.
 * This is a controlled table. The Workspace owns drafts and decides when to save.
 * ST sums existing summary fields for display only.
 * Neither this component nor its inputs recalculate individual stock balances.
 */

type QuantityColumn = {
  field: StockWipSummaryField;
  label: string;
};

const OPENING_COLUMN = {
  field: "opening_balance",
  label: "ยอดยกมา",
} as const satisfies QuantityColumn;

const RECEIVED_COLUMN = {
  field: "received",
  label: "รับเข้า (+)",
} as const satisfies QuantityColumn;

const ISSUE_COLUMNS = [
  { field: "used_for_production", label: "ใช้ผลิต" },
  { field: "used_for_packaging", label: "บรรจุสินค้า" },
  { field: "other_issues", label: "อื่น ๆ" },
] as const satisfies readonly QuantityColumn[];

const TRANSFER_COLUMNS = [
  { field: "transfer_kan_1", label: "กาญ 1" },
  { field: "transfer_kan_3", label: "กาญ 3" },
  { field: "transfer_ico", label: "ICO" },
] as const satisfies readonly QuantityColumn[];

const BIO_COLUMN = {
  field: "transfer_bio",
  label: "BIO",
} as const satisfies QuantityColumn;

const CLOSING_COLUMN = {
  field: "closing_balance",
  label: "ยอดคงเหลือ",
} as const satisfies QuantityColumn;

interface QuantityInputProps {
  row: StockWipRow;
  column: QuantityColumn;
  onChange: (
    codeNew: string,
    field: StockWipSummaryField,
    value: string,
  ) => void;
  disabled: boolean;
}

function StockWipQuantityInput({
  row,
  column,
  onChange,
  disabled,
}: QuantityInputProps) {
  const rawValue = row.summary[column.field];

  // null means that a source column does not exist. Never turn it into "0".
  if (rawValue === null) {
    return (
      <span
        className="block text-center text-xs text-danger"
        title="ช่องนี้ไม่มีอยู่ในแบบฟอร์มต้นฉบับ"
      >
        ไม่มีช่อง
      </span>
    );
  }

  const isInvalid = !isValidStockWipQuantity(rawValue);

  return (
    <Input
      type="text"
      inputMode="decimal"
      autoComplete="off"
      value={rawValue}
      disabled={disabled}
      aria-label={`${row.item.code_new} ${row.item.name} ${column.label}`}
      aria-describedby="stock-wip-table-quantity-help"
      aria-invalid={isInvalid}
      title={isInvalid ? "กรอกจำนวนตั้งแต่ 0 ขึ้นไป หรือปล่อยว่าง" : undefined}
      onChange={(event) =>
        onChange(row.item.code_new, column.field, event.currentTarget.value)
      }
      className={
        "h-8 min-w-24 rounded-none border-0 bg-transparent text-right " +
        "text-sm font-medium tabular-nums shadow-none hover:bg-muted/40 " +
        "disabled:opacity-100! " +
        "focus-visible:border-0 focus-visible:bg-accent/60 focus-visible:ring-0 " +
        "dark:bg-transparent dark:hover:bg-muted/30 dark:focus-visible:bg-accent/40 " +
        (isInvalid
          ? "bg-danger/5 text-danger dark:bg-danger/10"
          : "text-foreground")
      }
    />
  );
}

/** Exact decimal addition, without changing any draft value. */
function sumStockWipColumn(
  rows: readonly StockWipRow[],
  field: StockWipSummaryField,
): string | null {
  const parts: { whole: string; fraction: string }[] = [];
  let scale = 0;

  for (const row of rows) {
    const rawValue = row.summary[field];
    if (rawValue === null || !isValidStockWipQuantity(rawValue)) return null;
    const value = rawValue.trim();
    // Excel SUM skips blank cells. The original cell stays blank.
    if (value === "") continue;
    const [whole, fraction = ""] = value.split(".");
    parts.push({ whole, fraction });
    scale = Math.max(scale, fraction.length);
  }

  let sum = BigInt(0);
  for (const { whole, fraction } of parts) {
    sum += BigInt(whole + fraction.padEnd(scale, "0"));
  }

  const digits = sum.toString().padStart(scale + 1, "0");
  const whole = scale === 0 ? digits : digits.slice(0, -scale);
  const fraction = scale === 0 ? "" : digits.slice(-scale).replace(/0+$/, "");
  const formatted = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return fraction ? `${formatted}.${fraction}` : formatted;
}

export interface StockWipTableProps {
  /** Rows from the selected year or month after filtering in the Workspace. */
  rows: readonly StockWipRow[];
  /** Complete draft for the selected period, before applying search filters. */
  totalRows: readonly StockWipRow[];
  /** False for January and February 2569, following the Excel layout. */
  supportsBioTransfer: boolean;
  /** Changes the draft only. The Save button belongs to the Workspace. */
  onChange: (
    codeNew: string,
    field: StockWipSummaryField,
    value: string,
  ) => void;
  /** Optional detail action, intended for monthly worksheets only. */
  onViewDaily?: (row: StockWipRow) => void;
  /** Read-only monthly movements from an annual snapshot. */
  onViewMonthly?: (row: StockWipRow) => void;
  /** Request removal from the draft; only the Workspace saves to the database. */
  onDelete?: (row: StockWipRow) => void;
  disabled?: boolean;
}

export function StockWipTable({
  rows,
  totalRows,
  supportsBioTransfer,
  onChange,
  onViewDaily,
  onViewMonthly,
  onDelete,
  disabled = false,
}: StockWipTableProps) {
  const transferColumns: readonly QuantityColumn[] = supportsBioTransfer
    ? [...TRANSFER_COLUMNS, BIO_COLUMN]
    : TRANSFER_COLUMNS;

  const quantityColumns: readonly QuantityColumn[] = [
    OPENING_COLUMN,
    RECEIVED_COLUMN,
    ...ISSUE_COLUMNS,
    ...transferColumns,
    CLOSING_COLUMN,
  ];

  const onViewDetail = onViewMonthly ?? onViewDaily;
  const detailLabel = onViewMonthly ? "รายเดือน" : "รายวัน";
  const totalColumns =
    4 + quantityColumns.length + (onViewDetail ? 1 : 0) + (onDelete ? 1 : 0);
  const widthClass = supportsBioTransfer ? "min-w-[1700px]" : "min-w-[1580px]";
  const deleteWidthClass = supportsBioTransfer
    ? "min-w-[1820px]"
    : "min-w-[1700px]";

  return (
    <section aria-label="ตาราง Stock WIP" className="min-w-0 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h2 className="text-lg font-semibold tracking-tight text-foreground">
            ตาราง Stock WIP
          </h2>
          <p className="text-sm text-muted-foreground">
            ข้อมูลสินค้า {rows.length.toLocaleString("th-TH")} รายการ ·
            แก้ตัวเลขได้และบันทึกผ่านหน้าหลัก
          </p>
        </div>
        <p className="text-xs text-muted-foreground">
          เลื่อนตารางในแนวนอนเพื่อดูคอลัมน์ทั้งหมด
        </p>
      </div>

      <div className="min-w-0 rounded-lg border bg-card">
        <Table className={onDelete ? deleteWidthClass : widthClass}>
          <TableHeader className="bg-muted/60">
            <TableRow className="hover:bg-transparent">
              <TableHead rowSpan={2} scope="col" className="w-14 text-center">
                No.
              </TableHead>
              <TableHead colSpan={2} scope="colgroup" className="text-center">
                Code
              </TableHead>
              <TableHead rowSpan={2} scope="col" className="min-w-52">
                รายการ
              </TableHead>
              <TableHead
                rowSpan={2}
                scope="col"
                className="min-w-28 text-right"
              >
                ยอดยกมา
              </TableHead>
              <TableHead
                rowSpan={2}
                scope="col"
                className="min-w-28 text-right"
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
                colSpan={transferColumns.length}
                scope="colgroup"
                className="border-l text-center"
              >
                โอน (-)
              </TableHead>
              <TableHead
                rowSpan={2}
                scope="col"
                className="min-w-32 border-l text-right"
              >
                ยอดคงเหลือ
              </TableHead>
              {onViewDetail && (
                <TableHead rowSpan={2} scope="col" className="w-28 text-center">
                  {detailLabel}
                </TableHead>
              )}
              {onDelete && (
                <TableHead rowSpan={2} scope="col" className="w-24 text-center">
                  จัดการ
                </TableHead>
              )}
            </TableRow>
            <TableRow className="hover:bg-transparent">
              <TableHead scope="col" className="min-w-32 text-center">
                New
              </TableHead>
              <TableHead scope="col" className="min-w-28 text-center">
                Old
              </TableHead>
              {ISSUE_COLUMNS.map((column, index) => (
                <TableHead
                  key={column.field}
                  scope="col"
                  className={`min-w-28 text-right ${index === 0 ? "border-l" : ""}`}
                >
                  {column.label}
                </TableHead>
              ))}
              {transferColumns.map((column, index) => (
                <TableHead
                  key={column.field}
                  scope="col"
                  className={`min-w-28 text-right ${index === 0 ? "border-l" : ""}`}
                >
                  {column.label}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>

          <TableBody>
            {rows.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={totalColumns}
                  className="px-4 py-12 text-center"
                >
                  <p className="font-medium text-foreground">
                    ไม่พบรายการสินค้า
                  </p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    ลองเปลี่ยนช่วงเวลาหรือคำค้นหาในตัวกรอง
                  </p>
                </TableCell>
              </TableRow>
            ) : (
              rows.map((row) => (
                <TableRow key={row.item.code_new}>
                  <TableCell className="text-center text-muted-foreground tabular-nums">
                    {row.item.no}
                  </TableCell>
                  <TableCell className="font-semibold text-foreground">
                    {row.item.code_new}
                  </TableCell>
                  <TableCell className="font-semibold text-foreground">
                    {row.item.code_old ?? "—"}
                  </TableCell>
                  <TableCell className="max-w-60 whitespace-normal font-medium leading-relaxed text-foreground">
                    {row.item.name}
                  </TableCell>
                  {quantityColumns.map((column) => (
                    <TableCell
                      key={column.field}
                      className={`p-1.5 ${
                        column.field === "closing_balance" ||
                        column.field === "used_for_production" ||
                        column.field === "transfer_kan_1"
                          ? "border-l"
                          : ""
                      }`}
                    >
                      <StockWipQuantityInput
                        row={row}
                        column={column}
                        onChange={onChange}
                        disabled={disabled}
                      />
                    </TableCell>
                  ))}
                  {onViewDetail && (
                    <TableCell className="text-center">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => onViewDetail(row)}
                        aria-label={`ดูข้อมูล${detailLabel}ของ ${row.item.name}`}
                      >
                        <CalendarDays className="size-4" aria-hidden="true" />
                        ดู{detailLabel}
                      </Button>
                    </TableCell>
                  )}
                  {onDelete && (
                    <TableCell className="text-center">
                      <RowActionMenu>
                        <RowActionItem
                          type="button"
                          disabled={disabled}
                          onClick={() => onDelete(row)}
                          aria-label={`ลบรายการ ${row.item.code_new} ${row.item.name}`}
                          className="w-full justify-start text-destructive"
                        >
                          <Trash2 className="size-4" aria-hidden="true" />
                          ลบ
                        </RowActionItem>
                      </RowActionMenu>
                    </TableCell>
                  )}
                </TableRow>
              ))
            )}
          </TableBody>

          {totalRows.length > 0 && (
            <TableFooter className="bg-white text-black ">
              <TableRow className="hover:bg-transparent">
                <TableHead
                  scope="row"
                  colSpan={4}
                  className="text-center font-semibold text-inherit"
                >
                  ST
                </TableHead>
                {quantityColumns.map((column) => {
                  const total = sumStockWipColumn(totalRows, column.field);
                  return (
                    <TableCell
                      key={column.field}
                      className={`text-right font-semibold tabular-nums ${
                        column.field === "closing_balance" ||
                        column.field === "used_for_production" ||
                        column.field === "transfer_kan_1"
                          ? "border-l"
                          : ""
                      }`}
                    >
                      {total === null ? (
                        <span
                          className="text-xs text-destructive"
                          title="มีข้อมูลตัวเลขไม่ถูกต้องในคอลัมน์นี้"
                        >
                          ตรวจสอบข้อมูล
                        </span>
                      ) : (
                        total
                      )}
                    </TableCell>
                  );
                })}
                {onViewDetail && <TableCell />}
                {onDelete && <TableCell />}
              </TableRow>
            </TableFooter>
          )}

          <TableCaption className="px-3 pb-3 text-left text-xs leading-relaxed">
            ข้อมูลตามงวดที่เลือก · ไม่คำนวณยอดคงเหลืออัตโนมัติ ·
            ช่องว่างไม่เท่ากับ 0 · ช่อง BIO จะแสดงเฉพาะชีตที่มีคอลัมน์นี้
          </TableCaption>
        </Table>
      </div>

      <p
        id="stock-wip-table-quantity-help"
        className="text-xs leading-relaxed text-muted-foreground"
      >
        กรอกจำนวนตั้งแต่ 0 ขึ้นไป หรือปล่อยว่างได้ (ไม่ต้องใส่จุลภาค)
        ช่องที่กรอกผิดรูปแบบจะแสดงสีเตือน และต้องแก้ให้ถูกก่อนบันทึก
        การแก้ไขในตารางยังไม่ถือเป็นการบันทึกจนกว่าจะกดบันทึกใน Workspace
      </p>
    </section>
  );
}

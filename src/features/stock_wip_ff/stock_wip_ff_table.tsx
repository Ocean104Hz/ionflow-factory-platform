"use client";

import {
  RowActionItem,
  RowActionMenu,
} from "@/src/components/factory/row-action-menu";
import { CalendarDays, Trash2 } from "lucide-react";

import { Button } from "@/src/components/ui/button";
import { Input } from "@/src/components/ui/input";
import {
  FactoryDataTable,
  type Column,
} from "@/src/components/factory/patterns";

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
        "h-8 w-full min-w-0 rounded-none border-0 bg-transparent text-right " +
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

type StockWipDisplayRow =
  | { kind: "item"; row: StockWipRow }
  | { kind: "empty" }
  | { kind: "total" };

function stockWipDisplayRowKey(entry: StockWipDisplayRow): string {
  return entry.kind === "item" ? `item:${entry.row.item.code_new}` : entry.kind;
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
  const onViewDetail = onViewMonthly ?? onViewDaily;
  const detailLabel = onViewMonthly ? "รายเดือน" : "รายวัน";
  const minWidth = onDelete
    ? (supportsBioTransfer ? 1820 : 1700)
    : (supportsBioTransfer ? 1700 : 1580);

  // FactoryDataTable currently has no footer slot. ST is a display-only
  // row in its body, never a stock item, draft row or action target.
  const displayRows: StockWipDisplayRow[] = rows.map((row) => ({
    kind: "item",
    row,
  }));
  if (rows.length === 0 && totalRows.length > 0) {
    displayRows.push({ kind: "empty" });
  }
  if (totalRows.length > 0) {
    displayRows.push({ kind: "total" });
  }

  const quantityColumn = (
    column: QuantityColumn,
    groupLabel?: string,
  ): Column<StockWipDisplayRow> => {
    const closing = column.field === "closing_balance";
    return {
      key: column.field,
      label: column.label,
      groupLabel,
      numeric: true,
      width: closing ? 128 : 120,
      minWidth: 96,
      fitInputValue: true,
      headerClassName: closing ? "border-l" : undefined,
      cellProps: (entry) => ({
        className:
          entry.kind === "total"
            ? `font-semibold ${closing ? "border-l" : ""}`
            : `p-1.5 ${closing ? "border-l" : ""}`,
      }),
      render: (entry) => {
        if (entry.kind === "item") {
          return (
            <StockWipQuantityInput
              row={entry.row}
              column={column}
              onChange={onChange}
              disabled={disabled}
            />
          );
        }
        if (entry.kind !== "total") return null;
        const total = sumStockWipColumn(totalRows, column.field);
        return total === null ? (
          <span
            className="text-xs text-destructive"
            title="มีข้อมูลตัวเลขไม่ถูกต้องในคอลัมน์นี้"
          >
            ตรวจสอบข้อมูล
          </span>
        ) : (
          total
        );
      },
    };
  };

  const columns: Column<StockWipDisplayRow>[] = [
    {
      key: "no",
      label: "No.",
      width: 65,
      minWidth: 48,
      hideable: false,
      headerClassName: "text-center",
      cellProps: (entry, visibleColumns) => {
        if (entry.kind === "total") {
          return {
            // History mode permits hiding the optional identity columns.
            // Span only the visible identity cells, never a quantity cell.
            colSpan: visibleColumns.filter(({ key }) =>
              ["no", "code_new", "code_old", "name"].includes(key),
            ).length,
            rowHeader: true,
            className: "text-center font-semibold text-inherit",
          };
        }
        if (entry.kind === "empty") {
          return {
            colSpan: visibleColumns.length,
            className: "px-4 py-12 text-center",
          };
        }
        return {
          className: "text-center tabular-nums text-muted-foreground",
        };
      },
      render: (entry) => {
        if (entry.kind === "total") return "ST";
        if (entry.kind === "empty") {
          return (
            <>
              <p className="font-medium text-foreground">ไม่พบรายการสินค้า</p>
              <p className="mt-1 text-sm text-muted-foreground">
                ลองเปลี่ยนช่วงเวลาหรือคำค้นหาในตัวกรอง
              </p>
            </>
          );
        }
        return entry.row.item.no;
      },
    },
    {
      key: "code_new",
      label: "New",
      groupLabel: "Code",
      width: 144,
      minWidth: 96,
      hideable: false,
      headerClassName: "text-center",
      cellProps: () => ({ className: "font-semibold text-foreground" }),
      render: (entry) =>
        entry.kind === "item" ? entry.row.item.code_new : null,
    },
    {
      key: "code_old",
      label: "Old",
      groupLabel: "Code",
      width: 120,
      minWidth: 96,
      headerClassName: "text-center",
      cellProps: () => ({ className: "font-semibold text-foreground" }),
      render: (entry) =>
        entry.kind === "item" ? (entry.row.item.code_old ?? "—") : null,
    },
    {
      key: "name",
      label: "รายการ",
      width: 208,
      minWidth: 120,
      textOverflow: "wrap",
      cellProps: () => ({
        className:
          "max-w-60 whitespace-normal font-medium leading-relaxed text-foreground",
      }),
      render: (entry) =>
        entry.kind === "item" ? entry.row.item.name : null,
    },
    quantityColumn(OPENING_COLUMN),
    quantityColumn(RECEIVED_COLUMN),
    ...ISSUE_COLUMNS.map((column) => quantityColumn(column, "จ่าย (-)")),
    ...transferColumns.map((column) => quantityColumn(column, "โอน (-)")),
    quantityColumn(CLOSING_COLUMN),
  ];

  if (onViewDetail) {
    columns.push({
      key: "detail",
      label: detailLabel,
      width: 144,
      minWidth: 120,
      headerClassName: "text-center",
      cellProps: () => ({ className: "text-center" }),
      render: (entry) => {
        if (entry.kind !== "item") return null;
        return (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => onViewDetail(entry.row)}
            aria-label={`ดูข้อมูล${detailLabel}ของ ${entry.row.item.name}`}
          >
            <CalendarDays className="size-4" aria-hidden="true" />
            ดู{detailLabel}
          </Button>
        );
      },
    });
  }
  if (onDelete) {
    columns.push({
      key: "actions",
      label: "จัดการ",
      width: 96,
      minWidth: 80,
      hideable: false,
      headerClassName: "text-center",
      cellProps: () => ({ className: "text-center" }),
      render: (entry) => {
        if (entry.kind !== "item") return null;
        return (
          <RowActionMenu>
            <RowActionItem
              type="button"
              disabled={disabled}
              onClick={() => onDelete(entry.row)}
              aria-label={`ลบรายการ ${entry.row.item.code_new} ${entry.row.item.name}`}
              className="w-full justify-start text-destructive"
            >
              <Trash2 className="size-4" aria-hidden="true" />
              ลบ
            </RowActionItem>
          </RowActionMenu>
        );
      },
    });
  }

  return (
    <section aria-label="ตาราง Stock WIP" className="min-w-0 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h2 className="text-lg font-semibold tracking-tight text-foreground">
            ตาราง Stock WIP
          </h2>
          <p className="text-sm text-muted-foreground">
            ข้อมูลสินค้า {rows.length.toLocaleString("th-TH")} รายการ ·
            {disabled
              ? " แสดงข้อมูลอย่างเดียว"
              : " แก้ตัวเลขได้และบันทึกผ่านหน้าหลัก"}
          </p>
        </div>
        <p className="text-xs text-muted-foreground">
          เลื่อนตารางในแนวนอนเพื่อดูคอลัมน์ทั้งหมด
        </p>
      </div>

      <FactoryDataTable
        columns={columns}
        rows={displayRows}
        rowKey={stockWipDisplayRowKey}
        rowClassName={(entry) =>
          entry.kind === "total"
            ? "border-t bg-white font-semibold text-black hover:bg-white"
            : ""
        }
        minWidth={minWidth}
        variant="history"
        emptyMessage="ไม่พบรายการสินค้า"
      />

      <p className="px-3 text-xs leading-relaxed text-muted-foreground">
        ข้อมูลตามงวดที่เลือก · ไม่คำนวณยอดคงเหลืออัตโนมัติ ·
        ช่องว่างไม่เท่ากับ 0 · ช่อง BIO จะแสดงเฉพาะชีตที่มีคอลัมน์นี้
      </p>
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

"use client";

import { useState } from "react";
import { CalendarDays } from "lucide-react";

import { Button } from "@/src/components/ui/button";
import { Input } from "@/src/components/ui/input";
import {
  FactoryDataTable,
  Pagination,
  SelectField,
  type Column,
} from "@/src/components/factory/patterns";

import {
  isValidStockRmNumber,
  stockRmGroupKey,
  type StockRmAggregateRow,
  type StockRmAggregates,
  type StockRmRow,
  type StockRmSummaryField,
} from "./stock_rm_ff_domain";

/**
 * Stock RM FF: editable snapshot with read-only report totals.
 *
 * Show the original Excel snapshot columns without recalculating weights,
 * average prices, values, or balances. The parent Workspace owns the draft,
 * save/discard actions, and the daily-detail Modal.
 */

type NumericColumn = {
  field: StockRmSummaryField;
  label: string;
};

type NumericGroup = {
  label: string;
  columns: readonly NumericColumn[];
};

/** Excel columns C:Q: five groups of weight / average / value. */
const MAIN_GROUPS = [
  {
    label: "ยกมา",
    columns: [
      { field: "opening_weight", label: "น้ำหนัก" },
      { field: "opening_average_price", label: "เฉลี่ย" },
      { field: "opening_value", label: "ราคา" },
    ],
  },
  {
    label: "รับเข้า",
    columns: [
      { field: "received_weight", label: "น้ำหนัก" },
      { field: "received_average_price", label: "เฉลี่ย" },
      { field: "received_value", label: "ราคา" },
    ],
  },
  {
    label: "รวม",
    columns: [
      { field: "combined_weight", label: "น้ำหนัก" },
      { field: "combined_average_price", label: "เฉลี่ย" },
      { field: "combined_value", label: "ราคา" },
    ],
  },
  {
    label: "จ่าย",
    columns: [
      { field: "issued_weight", label: "น้ำหนัก" },
      { field: "issued_average_price", label: "เฉลี่ย" },
      { field: "issued_value", label: "ราคา" },
    ],
  },
  {
    label: "คงเหลือ",
    columns: [
      { field: "closing_weight", label: "น้ำหนัก" },
      { field: "closing_average_price", label: "เฉลี่ย" },
      { field: "closing_value", label: "ราคา" },
    ],
  },
] as const satisfies readonly NumericGroup[];

/** Excel columns U:V. Kept separate from the main receipt columns. */
const SUM_RECEIVED_COLUMNS = [
  { field: "total_received_weight", label: "น้ำหนัก" },
  { field: "total_received_value", label: "ราคา" },
] as const satisfies readonly NumericColumn[];

/** Excel columns W:Z. These values are not added into main issue totals. */
const SUM_ISSUED_COLUMNS = [
  { field: "total_issued_for_production", label: "ผลิต" },
  { field: "total_issued_adjustment", label: "ปรับค่า" },
  { field: "total_issued_discarded", label: "ทิ้ง" },
  { field: "total_issued_weight", label: "รวม" },
] as const satisfies readonly NumericColumn[];

const PAGE_SIZE_OPTIONS = [
  ...[5, 10, 20, 50, 100].map((size) => ({
    value: String(size),
    label: `${size} รายการ`,
  })),
  { value: "all", label: "ทั้งหมด" },
];

interface NumericInputProps {
  row: StockRmRow;
  column: NumericColumn;
  groupLabel: string;
  onChange: (
    codeNew: string,
    field: StockRmSummaryField,
    value: string,
  ) => void;
  disabled: boolean;
}

function StockRmNumericInput({
  row,
  column,
  groupLabel,
  onChange,
  disabled,
}: NumericInputProps) {
  const rawValue = row.summary[column.field];
  const isInvalid = !isValidStockRmNumber(rawValue);

  return (
    <Input
      type="text"
      inputMode="decimal"
      autoComplete="off"
      value={rawValue}
      disabled={disabled}
      aria-label={`รหัส ${row.item.code_new} ${groupLabel} ${column.label}`}
      aria-describedby="stock-rm-table-number-help"
      aria-invalid={isInvalid}
      title={
        isInvalid
          ? "กรุณากรอกตัวเลขที่ถูกต้องโดยไม่ใส่จุลภาค หรือปล่อยว่าง"
          : rawValue || undefined
      }
      onChange={(event) =>
        onChange(row.item.code_new, column.field, event.currentTarget.value)
      }
      className={
        "h-8 w-full min-w-0 rounded-none border-0 bg-transparent px-2 " +
        "text-right text-sm tabular-nums shadow-none " +
        "hover:bg-muted/40 focus-visible:border-0 " +
        "focus-visible:bg-accent/60 focus-visible:ring-1 " +
        "focus-visible:ring-ring/50 dark:bg-transparent " +
        "dark:hover:bg-muted/30 dark:focus-visible:bg-accent/40 " +
        (isInvalid ? "bg-danger/10 text-danger dark:bg-danger/15" : "")
      }
    />
  );
}

/** Round only the displayed total to at most three decimal places. */
function formatStockRmAggregate(value: string): string {
  const [whole, fraction = ""] = value.split(".");
  const negative = whole.startsWith("-");
  const integer = negative ? whole.slice(1) : whole;
  const scale = BigInt(1000);
  const thousandths =
    BigInt(integer) * scale + BigInt(fraction.slice(0, 3).padEnd(3, "0"));
  const rounded =
    thousandths + (fraction.charAt(3) >= "5" ? BigInt(1) : BigInt(0));
  const grouped = (rounded / scale)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const decimals = (rounded % scale)
    .toString()
    .padStart(3, "0")
    .replace(/0+$/, "");
  const sign = negative && rounded !== BigInt(0) ? "-" : "";

  return `${sign}${grouped}${decimals ? `.${decimals}` : ""}`;
}

type StockRmDisplayRow =
  | { type: "material"; row: StockRmRow }
  | { type: "aggregate"; row: StockRmAggregateRow }
  | { type: "empty" };

/** These are view rows only; never add them to the editable snapshot. */
function buildDisplayRows(
  rows: readonly StockRmRow[],
  aggregates?: StockRmAggregates,
): StockRmDisplayRow[] {
  const result: StockRmDisplayRow[] = [];

  if (rows.length === 0) {
    result.push({ type: "empty" });
  } else if (!aggregates) {
    for (const row of rows) result.push({ type: "material", row });
  } else {
    const groups = new Map<string | null, StockRmRow[]>();
    for (const row of rows) {
      const key = stockRmGroupKey(row.item.code_new);
      const group = groups.get(key);
      if (group) group.push(row);
      else groups.set(key, [row]);
    }

    for (const subtotal of aggregates.subtotals) {
      const group = groups.get(subtotal.group_key);
      if (!group?.length) continue;
      for (const row of group) result.push({ type: "material", row });
      result.push({ type: "aggregate", row: subtotal });
    }
  }

  if (aggregates && aggregates.grand_total.row_count > 0) {
    result.push(
      { type: "aggregate", row: aggregates.grand_total },
      { type: "aggregate", row: aggregates.iq },
      { type: "aggregate", row: aggregates.ai_co },
    );
  }

  return result;
}

/** Paginate only material rows. Keep the full-period totals unchanged. */
function paginateDisplayRows(
  entries: readonly StockRmDisplayRow[],
  page: number,
  pageSize: number,
): StockRmDisplayRow[] {
  const start = (page - 1) * pageSize;
  const end = start + pageSize;
  let materialIndex = 0;
  let groupVisible = false;

  return entries.filter((entry) => {
    if (entry.type === "material") {
      const visible = materialIndex >= start && materialIndex < end;
      materialIndex += 1;
      groupVisible = groupVisible || visible;
      return visible;
    }

    if (entry.type === "aggregate" && entry.row.kind === "ST") {
      const visible = groupVisible;
      groupVisible = false;
      return visible;
    }

    // Always keep the empty-state row and GT, IQ, AI-CO summaries.
    return true;
  });
}

function displayRowKey(entry: StockRmDisplayRow): string {
  if (entry.type === "empty") return "empty";
  if (entry.type === "material") return `material:${entry.row.item.code_new}`;
  return `aggregate:${entry.row.kind}:${entry.row.group_key ?? "unclassified"}`;
}

function displayRowClassName(entry: StockRmDisplayRow): string {
  if (entry.type !== "aggregate") return "";
  const tone =
    entry.row.kind === "GT"
      ? "bg-primary/10! hover:bg-primary/10!"
      : entry.row.kind === "ST"
        ? "bg-muted/60! hover:bg-muted/60!"
        : "bg-accent/50! hover:bg-accent/50!";
  return `border-t font-semibold ${tone}`;
}

function renderIdentity(entry: StockRmDisplayRow, field: "no" | "code_new") {
  if (entry.type === "empty") {
    return (
      <div>
        <p className="font-medium text-foreground">ไม่พบรายการวัตถุดิบ</p>
        <p className="mt-1 text-sm text-muted-foreground">
          ลองเปลี่ยนปี เดือน หรือรหัสที่ค้นหา
        </p>
      </div>
    );
  }
  if (entry.type === "aggregate") return entry.row.kind;
  return entry.row.item[field];
}

function identityCellProps(
  entry: StockRmDisplayRow,
  visibleColumns: readonly Column<StockRmDisplayRow>[],
  field: "no" | "code_new",
) {
  if (entry.type === "empty") {
    return {
      colSpan: visibleColumns.length,
      className: "px-4 py-12 text-center",
    };
  }
  if (entry.type === "aggregate") {
    return {
      colSpan: field === "no" && visibleColumns[1]?.key === "code_new" ? 2 : 1,
      rowHeader: true,
      className: "px-3 text-left font-semibold",
    };
  }
  return {
    className:
      field === "no"
        ? "text-center text-muted-foreground tabular-nums"
        : "font-semibold text-foreground tabular-nums",
  };
}

export interface StockRmTableProps {
  /** Already-filtered rows from the currently selected Excel year or month. */
  rows: readonly StockRmRow[];
  /** Full-period totals from stockRmAggregateSheet(draft). */
  aggregates?: StockRmAggregates;
  /** Update the React State draft only; do not save or recalculate Excel values. */
  onChange: (
    codeNew: string,
    field: StockRmSummaryField,
    value: string,
  ) => void;
  /** Excel's remark column R is a separately stored string. */
  onRemarkChange: (codeNew: string, value: string) => void;
  /** Provide for monthly sheets to open the daily-details Modal. */
  onViewDaily?: (row: StockRmRow) => void;
  disabled?: boolean;
}

export function StockRmTable({
  rows,
  aggregates,
  onChange,
  onRemarkChange,
  onViewDaily,
  disabled = false,
}: StockRmTableProps) {
  const [page, setPage] = useState(1);
  const [pageSizeOption, setPageSizeOption] = useState("10");
  const pageSize =
    pageSizeOption === "all"
      ? Math.max(1, rows.length)
      : Number(pageSizeOption);
  const pageCount = Math.max(1, Math.ceil(rows.length / pageSize));
  const currentPage = Math.min(page, pageCount);

  function handlePageSizeChange(value: string) {
    if (!PAGE_SIZE_OPTIONS.some((option) => option.value === value)) return;
    setPageSizeOption(value);
    setPage(1);
  }

  function numericColumns(
    columns: readonly NumericColumn[],
    groupLabel: string,
  ): Column<StockRmDisplayRow>[] {
    return columns.map((column) => ({
      key: column.field,
      label: column.label,
      groupLabel,
      numeric: true,
      width: 136,
      minWidth: 96,
      fitInputValue: true,
      cellProps: (entry) => {
        if (entry.type === "material") return { className: "p-1" };
        if (entry.type === "aggregate") {
          const value = entry.row.summary[column.field];
          return {
            className: "px-3 py-2",
            title: value === "" ? "กรุณาตรวจสอบตัวเลขต้นทาง" : value,
          };
        }
        return {};
      },
      render: (entry) => {
        if (entry.type === "empty") return null;
        if (entry.type === "aggregate") {
          const value = entry.row.summary[column.field];
          return value === "" ? (
            <span className="text-danger" aria-label="ผลรวมไม่พร้อมใช้งาน">
              —
            </span>
          ) : (
            formatStockRmAggregate(value)
          );
        }
        return (
          <StockRmNumericInput
            row={entry.row}
            column={column}
            groupLabel={groupLabel}
            onChange={onChange}
            disabled={disabled}
          />
        );
      },
    }));
  }

  const columns: Column<StockRmDisplayRow>[] = [
    {
      key: "no",
      label: "No.",
      width: 65,
      minWidth: 48,
      headerClassName: "text-center",
      render: (entry) => renderIdentity(entry, "no"),
      cellProps: (entry, visible) => identityCellProps(entry, visible, "no"),
    },
    {
      key: "code_new",
      label: "Code New",
      width: 128,
      minWidth: 96,
      hideable: false,
      headerClassName: "text-center",
      render: (entry) => renderIdentity(entry, "code_new"),
      cellProps: (entry, visible) =>
        identityCellProps(entry, visible, "code_new"),
    },
    ...MAIN_GROUPS.flatMap((group) =>
      numericColumns(group.columns, group.label),
    ),
    {
      key: "remark",
      label: "หมายเหตุ",
      width: 220,
      minWidth: 120,
      fitInputValue: true,
      headerClassName: "border-l",
      cellProps: (entry) => ({
        className:
          entry.type === "material"
            ? "border-l p-1"
            : "border-l text-xs text-muted-foreground",
      }),
      render: (entry) => {
        if (entry.type === "empty") return null;
        if (entry.type === "aggregate") {
          return `${entry.row.row_count.toLocaleString("th-TH")} รายการ (ทั้งงวด)`;
        }
        const row = entry.row;
        return (
          <Input
            type="text"
            autoComplete="off"
            value={row.remark}
            disabled={disabled}
            aria-label={`หมายเหตุรหัส ${row.item.code_new}`}
            title={row.remark || undefined}
            onChange={(event) =>
              onRemarkChange(row.item.code_new, event.currentTarget.value)
            }
            className={
              "h-8 w-full min-w-0 rounded-none border-0 bg-transparent px-2 " +
              "text-sm shadow-none hover:bg-muted/40 " +
              "focus-visible:border-0 focus-visible:bg-accent/60 " +
              "focus-visible:ring-1 focus-visible:ring-ring/50 " +
              "dark:bg-transparent dark:hover:bg-muted/30 " +
              "dark:focus-visible:bg-accent/40"
            }
          />
        );
      },
    },
    ...numericColumns(SUM_RECEIVED_COLUMNS, "รับเข้า (Sum)"),
    ...numericColumns(SUM_ISSUED_COLUMNS, "จ่าย (Sum)"),
  ];

  if (onViewDaily) {
    columns.push({
      key: "daily",
      label: "รายวัน",
      width: 144,
      minWidth: 120,
      headerClassName: "border-l text-center",
      cellProps: () => ({ className: "border-l text-center" }),
      render: (entry) => {
        if (entry.type !== "material") return null;
        const row = entry.row;
        return (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => onViewDaily(row)}
            aria-label={`ดูข้อมูลรายวันของรหัส ${row.item.code_new}`}
          >
            <CalendarDays className="size-4" aria-hidden="true" />
            ดูรายวัน
          </Button>
        );
      },
    });
  }

  const displayRows = paginateDisplayRows(
    buildDisplayRows(rows, aggregates),
    currentPage,
    pageSize,
  );

  return (
    <section aria-label="ตาราง Stock RM FF" className="min-w-0 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h2 className="text-lg font-semibold tracking-tight text-foreground">
            ตาราง Stock RM FF
          </h2>
          <p className="text-sm text-muted-foreground">
            วัตถุดิบ {rows.length.toLocaleString("th-TH")} รายการ · แก้ไขน้ำหนัก
            ราคาเฉลี่ย และมูลค่าได้ในฉบับร่าง
          </p>
        </div>
        <p className="text-xs text-muted-foreground">
          เลื่อนตารางในแนวนอนเพื่อดูคอลัมน์ทั้งหมด
          {aggregates && " · ยอด ST, GT, IQ และ AI-CO คำนวณจากข้อมูลทั้งงวด"}
        </p>
      </div>

      <div className="flex justify-end">
        <div className="w-full sm:w-40">
          <SelectField
            label="แสดงต่อหน้า"
            value={pageSizeOption}
            onChange={handlePageSizeChange}
            options={PAGE_SIZE_OPTIONS}
          />
        </div>
      </div>

      <FactoryDataTable
        columns={columns}
        rows={displayRows}
        rowKey={displayRowKey}
        rowClassName={displayRowClassName}
        variant="history"
        minWidth={3220}
        pagination={
          <Pagination
            page={currentPage}
            pageSize={pageSize}
            total={rows.length}
            onChange={setPage}
            variant="history"
          />
        }
      />

      <p className="px-3 text-left text-xs leading-relaxed text-muted-foreground">
        ข้อมูล SNAPSHOT ตาม Excel · คอลัมน์ “ราคา” คือมูลค่า ไม่ใช่ราคาเฉลี่ย ·
        ไม่คำนวณยอดคงเหลือหรือราคาเฉลี่ยอัตโนมัติ · ส่วน Sum
        ไม่ถูกรวมซ้ำกับยอดหลัก · ช่องว่างในรายการไม่เท่ากับ 0
      </p>

      <p
        id="stock-rm-table-number-help"
        className="text-xs leading-relaxed text-muted-foreground"
      >
        ช่องตัวเลขไม่มีกรอบและยังแก้ไขได้ กรอกจำนวนโดยไม่ใช้จุลภาค
        หรือปล่อยว่างได้ ค่า 0 จะไม่ถูกแปลงเป็นช่องว่าง
        ช่องที่ผิดรูปแบบจะแสดงสีเตือน และต้องแก้ก่อนบันทึก
        ข้อมูลที่แก้ไขยังไม่ถูกบันทึกจนกว่าจะกดบันทึกใน Workspace
      </p>
    </section>
  );
}

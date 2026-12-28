
"use client";

import { CalendarDays, Trash2 } from "lucide-react";

import {
  RowActionItem,
  RowActionMenu,
} from "@/src/components/factory/row-action-menu";

import {
  FactoryDataTable,
  type Column,
} from "@/src/components/factory/patterns";

import { Button } from "@/src/components/ui/button";
import { Input } from "@/src/components/ui/input";

import {
  PRODUCTION_PENDING_PACKING_FIELD_LABELS,
  type ProductionPendingPackingRow,
  type ProductionPendingPackingSummaryField,
} from "./production_pending_packing_domain";

/* -------------------------------------------------------------------------- */
/* Column definitions                                                         */
/* -------------------------------------------------------------------------- */

type QuantityColumn = {
  field: ProductionPendingPackingSummaryField;
  label: string;
};

const FIELD_LABELS =
  PRODUCTION_PENDING_PACKING_FIELD_LABELS;

const OPENING_COLUMN = {
  field: "opening_balance",
  label: FIELD_LABELS.opening_balance,
} as const satisfies QuantityColumn;

const RECEIVED_COLUMN = {
  field: "received",
  label: FIELD_LABELS.received,
} as const satisfies QuantityColumn;

const ISSUE_COLUMNS = [
  {
    field: "used_for_production",
    label: FIELD_LABELS.used_for_production,
  },
  {
    field: "used_for_packaging",
    label: FIELD_LABELS.used_for_packaging,
  },
  {
    field: "other_issues",
    label: FIELD_LABELS.other_issues,
  },
] as const satisfies readonly QuantityColumn[];

const TRANSFER_COLUMNS = [
  {
    field: "transfer_kan_1",
    label: FIELD_LABELS.transfer_kan_1,
  },
  {
    field: "transfer_kan_3",
    label: FIELD_LABELS.transfer_kan_3,
  },
  {
    field: "transfer_ico",
    label: FIELD_LABELS.transfer_ico,
  },
  {
    field: "transfer_bio",
    label: FIELD_LABELS.transfer_bio,
  },
] as const satisfies readonly QuantityColumn[];

const CLOSING_COLUMN = {
  field: "closing_balance",
  label: FIELD_LABELS.closing_balance,
} as const satisfies QuantityColumn;

/* -------------------------------------------------------------------------- */
/* Quantity helpers                                                           */
/* -------------------------------------------------------------------------- */

function isValidQuantity(value: string): boolean {
  const amount = value.trim();

  return amount === "" || /^\d+(?:\.\d+)?$/.test(amount);
}

function formatQuantity(value: string): string {
  const amount = value.trim();

  if (amount === "") {
    return "—";
  }

  const [whole, fraction] = amount.split(".");

  const grouped = whole.replace(
    /\B(?=(\d{3})+(?!\d))/g,
    ",",
  );

  return fraction === undefined
    ? grouped
    : `${grouped}.${fraction}`;
}

function sumQuantities(
  amounts: readonly string[],
): string | null {
  const parts: {
    whole: string;
    fraction: string;
  }[] = [];

  let scale = 0;

  for (const rawValue of amounts) {
    if (!isValidQuantity(rawValue)) {
      return null;
    }

    const value = rawValue.trim();

    if (value === "") {
      continue;
    }

    const [whole, fraction = ""] = value.split(".");

    parts.push({ whole, fraction });

    scale = Math.max(scale, fraction.length);
  }

  if (parts.length === 0) {
    return "—";
  }

  let sum = BigInt(0);

  for (const { whole, fraction } of parts) {
    sum += BigInt(
      whole + fraction.padEnd(scale, "0"),
    );
  }

  const digits = sum
    .toString()
    .padStart(scale + 1, "0");

  const whole =
    scale === 0
      ? digits
      : digits.slice(0, -scale);

  const fraction =
    scale === 0
      ? ""
      : digits.slice(-scale).replace(/0+$/, "");

  return formatQuantity(
    fraction ? `${whole}.${fraction}` : whole,
  );
}

function sumColumn(
  rows: readonly ProductionPendingPackingRow[],
  field: ProductionPendingPackingSummaryField,
): string | null {
  return sumQuantities(
    rows.map((row) => row.summary[field]),
  );
}

/* -------------------------------------------------------------------------- */
/* Quantity input                                                             */
/* -------------------------------------------------------------------------- */

type QuantityInputProps = {
  row: ProductionPendingPackingRow;
  column: QuantityColumn;
  onChange: (
    codeNew: string,
    field: ProductionPendingPackingSummaryField,
    value: string,
  ) => void;
};

function QuantityInput({
  row,
  column,
  onChange,
}: QuantityInputProps) {
  const value = row.summary[column.field];

  const invalid = !isValidQuantity(value);

  return (
    <Input
      type="text"
      inputMode="decimal"
      autoComplete="off"
      value={value}
      aria-label={`${row.item.code_new} ${row.item.name} ${column.label}`}
      aria-invalid={invalid}
      title={
        invalid
          ? "กรอกจำนวนตั้งแต่ 0 ขึ้นไป หรือปล่อยว่าง"
          : undefined
      }
      onChange={(event) =>
        onChange(
          row.item.code_new,
          column.field,
          event.currentTarget.value,
        )
      }
      className={
        "h-8 w-full min-w-0 rounded-none border-0 bg-transparent text-right " +
        "text-sm font-medium tabular-nums shadow-none hover:bg-muted/40 " +
        "focus-visible:border-0 focus-visible:bg-accent/60 focus-visible:ring-0 " +
        "dark:bg-transparent dark:hover:bg-muted/30 dark:focus-visible:bg-accent/40 " +
        (invalid
          ? "bg-danger/5 text-danger dark:bg-danger/10"
          : "text-foreground")
      }
    />
  );
}

/* -------------------------------------------------------------------------- */
/* Read-only quantity                                                         */
/* -------------------------------------------------------------------------- */

function ReportQuantity({
  value,
}: {
  value: string;
}) {
  if (!isValidQuantity(value)) {
    return (
      <span className="block text-right text-xs text-destructive">
        ตรวจสอบข้อมูล
      </span>
    );
  }

  if (value.trim() === "") {
    return (
      <span className="block px-3 text-right text-muted-foreground">
        —
      </span>
    );
  }

  return (
    <span className="block px-3 py-1 text-right text-sm font-medium tabular-nums text-foreground">
      {formatQuantity(value)}
    </span>
  );
}

/* -------------------------------------------------------------------------- */
/* Table props                                                                */
/* -------------------------------------------------------------------------- */

export interface ProductionPendingPackingTableProps {
  rows: readonly ProductionPendingPackingRow[];

  totalRows: readonly ProductionPendingPackingRow[];

  onChange: (
    codeNew: string,
    field: ProductionPendingPackingSummaryField,
    value: string,
  ) => void;

  onViewDaily?: (
    row: ProductionPendingPackingRow,
  ) => void;

  onViewMonthly?: (
    row: ProductionPendingPackingRow,
  ) => void;

  onDelete?: (
    row: ProductionPendingPackingRow,
  ) => void;

  disabled?: boolean;
}

type DisplayRow =
  | {
      kind: "item";
      row: ProductionPendingPackingRow;
    }
  | {
      kind: "empty";
    }
  | {
      kind: "total";
    };

function displayRowKey(entry: DisplayRow): string {
  return entry.kind === "item"
    ? entry.row.item.code_new ? `item:${entry.row.item.code_new}` : `old:${entry.row.item.code_old}`
    : entry.kind;
}

/* -------------------------------------------------------------------------- */
/* Main table                                                                 */
/* -------------------------------------------------------------------------- */

export function ProductionPendingPackingTable({
  rows,
  totalRows,
  onChange,
  onViewDaily,
  onViewMonthly,
  onDelete,
  disabled = false,
}: ProductionPendingPackingTableProps) {
  const onViewDetail =
    onViewMonthly ?? onViewDaily;

  const detailLabel = onViewMonthly
    ? "รายเดือน"
    : "รายวัน";

  const showTotal = totalRows.length > 0;

  const displayRows: DisplayRow[] = rows.map(
    (row) => ({
      kind: "item",
      row,
    }),
  );

  if (rows.length === 0 && showTotal) {
    displayRows.push({ kind: "empty" });
  }

  if (showTotal) {
    displayRows.push({ kind: "total" });
  }

  /* ------------------------------------------------------------------------ */
  /* Quantity column                                                          */
  /* ------------------------------------------------------------------------ */

  function quantityColumn(
    column: QuantityColumn,
    groupLabel?: string,
  ): Column<DisplayRow> {
    const closing =
      column.field === "closing_balance";

    return {
      key: column.field,
      label: column.label,
      groupLabel,
      numeric: true,
      width: closing ? 128 : 120,
      minWidth: 96,
      fitInputValue: true,
      headerClassName: closing
        ? "border-l"
        : undefined,

      cellProps: (entry) => ({
        className:
          entry.kind === "total"
            ? `font-semibold ${closing ? "border-l" : ""}`
            : `p-1.5 ${closing ? "border-l" : ""}`,
      }),

      render: (entry) => {
        if (entry.kind === "item") {
          if (disabled) {
            return (
              <ReportQuantity
                value={entry.row.summary[column.field]}
              />
            );
          }

          return (
            <QuantityInput
              row={entry.row}
              column={column}
              onChange={onChange}
            />
          );
        }

        if (entry.kind !== "total") {
          return null;
        }

        const total = sumColumn(
          totalRows,
          column.field,
        );

        if (total === null) {
          return (
            <span className="text-xs text-destructive">
              ตรวจสอบข้อมูล
            </span>
          );
        }

        return total;
      },
    };
  }

  /* ------------------------------------------------------------------------ */
  /* Main columns                                                             */
  /* ------------------------------------------------------------------------ */

  const columns: Column<DisplayRow>[] = [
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
            colSpan: visibleColumns.filter(
              ({ key }) =>
                [
                  "no",
                  "code_new",
                  "code_old",
                  "name",
                ].includes(key),
            ).length,
            rowHeader: true,
            className:
              "text-center font-semibold text-inherit",
          };
        }

        if (entry.kind === "empty") {
          return {
            colSpan: visibleColumns.length,
            className: "px-4 py-12 text-center",
          };
        }

        return {
          className:
            "text-center tabular-nums text-muted-foreground",
        };
      },

      render: (entry) => {
        if (entry.kind === "total") {
          return "ST";
        }

        if (entry.kind === "empty") {
          return (
            <>
              <p className="font-medium text-foreground">
                ไม่พบรายการสินค้า
              </p>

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

      cellProps: () => ({
        className: "font-semibold text-foreground",
      }),

      render: (entry) =>
        entry.kind === "item"
          ? entry.row.item.code_new
          : null,
    },

    {
      key: "code_old",
      label: "Old",
      groupLabel: "Code",
      width: 120,
      minWidth: 96,
      headerClassName: "text-center",

      cellProps: () => ({
        className: "font-semibold text-foreground",
      }),

      render: (entry) =>
        entry.kind === "item"
          ? (entry.row.item.code_old || "—")
          : null,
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
        entry.kind === "item"
          ? entry.row.item.name
          : null,
    },

    quantityColumn(OPENING_COLUMN),

    quantityColumn(RECEIVED_COLUMN),

    ...ISSUE_COLUMNS.map((column) =>
      quantityColumn(column, "จ่าย (-)"),
    ),

    ...TRANSFER_COLUMNS.map((column) =>
      quantityColumn(column, "โอน (-)"),
    ),

    quantityColumn(CLOSING_COLUMN),

    {
      key: "remark",
      label: "หมายเหตุ",
      width: 280,
      minWidth: 180,
      textOverflow: "wrap",

      cellProps: () => ({
        className: "whitespace-normal align-top",
      }),

      render: (entry) => {
        if (entry.kind !== "item") {
          return null;
        }

        if (entry.row.remark.trim() === "") {
          return (
            <span className="text-muted-foreground">
              —
            </span>
          );
        }

        return (
          <div className="max-h-40 space-y-1 overflow-y-auto py-1 text-left text-xs">
            <p className="whitespace-pre-wrap wrap-break-word text-foreground">
              {entry.row.remark}
            </p>
          </div>
        );
      },
    },
  ];

  /* ------------------------------------------------------------------------ */
  /* Detail column                                                            */
  /* ------------------------------------------------------------------------ */

  if (onViewDetail) {
    columns.push({
      key: "detail",
      label: detailLabel,
      width: 144,
      minWidth: 120,
      headerClassName: "text-center",

      cellProps: () => ({
        className: "text-center",
      }),

      render: (entry) => {
        if (entry.kind !== "item") {
          return null;
        }

        return (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => onViewDetail(entry.row)}
            aria-label={`ดูข้อมูล${detailLabel}ของ ${entry.row.item.name}`}
          >
            <CalendarDays
              className="size-4"
              aria-hidden="true"
            />

            ดู{detailLabel}
          </Button>
        );
      },
    });
  }

  /* ------------------------------------------------------------------------ */
  /* Action column                                                            */
  /* ------------------------------------------------------------------------ */

  if (onDelete) {
    columns.push({
      key: "actions",
      label: "จัดการ",
      width: 96,
      minWidth: 80,
      hideable: false,
      headerClassName: "text-center",

      cellProps: () => ({
        className: "text-center",
      }),

      render: (entry) => {
        if (entry.kind !== "item") {
          return null;
        }

        return (
          <RowActionMenu>
            <RowActionItem
              type="button"
              disabled={disabled}
              onClick={() => onDelete(entry.row)}
              aria-label={`ลบรายการ ${entry.row.item.code_new} ${entry.row.item.name}`}
              className="w-full justify-start text-destructive"
            >
              <Trash2
                className="size-4"
                aria-hidden="true"
              />

              ลบ
            </RowActionItem>
          </RowActionMenu>
        );
      },
    });
  }

  /* ------------------------------------------------------------------------ */
  /* Render                                                                   */
  /* ------------------------------------------------------------------------ */

  const minWidth =
    1980 +
    (onViewDetail ? 144 : 0) +
    (onDelete ? 96 : 0);

  return (
    <section
      aria-label="ตารางสินค้ารอบรรจุ"
      className="min-w-0 space-y-3"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h2 className="text-lg font-semibold tracking-tight text-foreground">
            ตารางสินค้ารอบรรจุ
          </h2>

          <p className="text-sm text-muted-foreground">
            ข้อมูลสินค้า{" "}
            {rows.length.toLocaleString("th-TH")}{" "}
            รายการ ·
            {disabled
              ? " แสดงข้อมูลอย่างเดียว"
              : " แก้ไขตัวเลขในหน้าบ้านได้"}
          </p>
        </div>

        <p className="text-xs text-muted-foreground">
          เลื่อนตารางในแนวนอนเพื่อดูคอลัมน์ทั้งหมด
        </p>
      </div>

      <FactoryDataTable
        columns={columns}
        rows={displayRows}
        rowKey={displayRowKey}
        rowClassName={(entry) =>
          entry.kind === "total"
            ? "border-t bg-white font-semibold text-black hover:bg-white"
            : ""
        }
        minWidth={minWidth}
        variant="history"
        emptyMessage="ไม่พบรายการสินค้า"
      />
    </section>
  );
}

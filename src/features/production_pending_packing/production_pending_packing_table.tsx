
"use client";

import {
  FactoryDataTable,
  type Column,
} from "@/src/components/factory/patterns";

import { Input } from "@/src/components/ui/input";

import {
  PRODUCTION_PENDING_PACKING_FIELD_LABELS,
  PRODUCTION_PENDING_PACKING_USAGE_FIELDS,
  type ProductionPendingPackingRow,
  type ProductionPendingPackingSummaryField,
  type ProductionPendingPackingUsageField,
} from "./production_pending_packing_domain";

/* -------------------------------------------------------------------------- */
/* Column definitions                                                         */
/* -------------------------------------------------------------------------- */

type QuantityColumn = {
  field: ProductionPendingPackingSummaryField;
  label: string;
};

type UsageColumn = {
  field: ProductionPendingPackingUsageField;
  label: string;
};

const FIELD_LABELS =
  PRODUCTION_PENDING_PACKING_FIELD_LABELS;

const RECEIVED_COLUMN = {
  field: "received_quantity",
  label: FIELD_LABELS.received_quantity,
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
] as const satisfies readonly UsageColumn[];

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
] as const satisfies readonly UsageColumn[];

const CLOSING_COLUMN = {
  field: "closing_balance",
  label: FIELD_LABELS.closing_balance,
} as const satisfies QuantityColumn;

const IDENTITY_COLUMN_KEYS = [
  "no",
  "document_no",
  "production_date",
  "code_new",
  "code_old",
  "product_name",
];

/* -------------------------------------------------------------------------- */
/* Quantity helpers                                                           */
/* -------------------------------------------------------------------------- */

function isValidQuantity(value: string): boolean {
  return /^\d+(?:\.\d+)?$/.test(value.trim());
}

function isValidSignedQuantity(
  value: string,
): boolean {
  return /^-?\d+(?:\.\d+)?$/.test(value.trim());
}

function isUsageField(
  field: ProductionPendingPackingSummaryField,
): field is ProductionPendingPackingUsageField {
  return PRODUCTION_PENDING_PACKING_USAGE_FIELDS.some(
    (usageField) => usageField === field,
  );
}

function formatQuantity(value: string): string {
  const amount = value.trim();

  if (amount === "") {
    return "–";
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

/* -------------------------------------------------------------------------- */
/* Exact decimal calculation                                                  */
/* -------------------------------------------------------------------------- */

function sumQuantities(
  amounts: readonly string[],
): string | null {
  const parts: {
    negative: boolean;
    whole: string;
    fraction: string;
  }[] = [];

  let scale = 0;

  for (const rawValue of amounts) {
    const value = rawValue.trim();

    if (!isValidSignedQuantity(value)) {
      return null;
    }

    const negative = value.startsWith("-");

    const unsignedValue = negative
      ? value.slice(1)
      : value;

    const [whole, fraction = ""] =
      unsignedValue.split(".");

    parts.push({
      negative,
      whole,
      fraction,
    });

    scale = Math.max(scale, fraction.length);
  }

  let sum = BigInt(0);

  for (const {
    negative,
    whole,
    fraction,
  } of parts) {
    const amount = BigInt(
      whole + fraction.padEnd(scale, "0"),
    );

    sum += negative ? -amount : amount;
  }

  const negative = sum < BigInt(0);

  const absoluteSum = negative ? -sum : sum;

  const digits = absoluteSum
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

  const result = fraction
    ? `${whole}.${fraction}`
    : whole;

  return negative ? `-${result}` : result;
}

/* -------------------------------------------------------------------------- */
/* Balance calculation                                                        */
/* -------------------------------------------------------------------------- */

function calculateClosingBalance(
  row: ProductionPendingPackingRow,
): string | null {
  if (!isValidQuantity(row.received_quantity)) {
    return null;
  }

  const amounts: string[] = [
    row.received_quantity,
  ];

  for (
    const field of
    PRODUCTION_PENDING_PACKING_USAGE_FIELDS
  ) {
    const value = row[field].trim();

    if (!isValidQuantity(value)) {
      return null;
    }

    amounts.push(`-${value}`);
  }

  return sumQuantities(amounts);
}

function readQuantity(
  row: ProductionPendingPackingRow,
  field: ProductionPendingPackingSummaryField,
  editing: boolean,
): string | null {
  if (field === "closing_balance" && editing) {
    return calculateClosingBalance(row);
  }

  return row[field];
}

/* -------------------------------------------------------------------------- */
/* Group totals by unit                                                       */
/* -------------------------------------------------------------------------- */

type UnitTotal = {
  unit: string;
  rows: ProductionPendingPackingRow[];
};

function groupRowsByUnit(
  rows: readonly ProductionPendingPackingRow[],
): UnitTotal[] {
  const groups = new Map<
    string,
    ProductionPendingPackingRow[]
  >();

  for (const row of rows) {
    const unit = row.unit.trim();

    const existing = groups.get(unit);

    if (existing) {
      existing.push(row);
    } else {
      groups.set(unit, [row]);
    }
  }

  return Array.from(
    groups,
    ([unit, unitRows]) => ({
      unit,
      rows: unitRows,
    }),
  ).sort((first, second) =>
    first.unit.localeCompare(second.unit, "th"),
  );
}

function sumColumn(
  rows: readonly ProductionPendingPackingRow[],
  field: ProductionPendingPackingSummaryField,
  editing: boolean,
): string | null {
  const amounts: string[] = [];

  for (const row of rows) {
    const value = readQuantity(
      row,
      field,
      editing,
    );

    if (value === null) {
      return null;
    }

    amounts.push(value);
  }

  return sumQuantities(amounts);
}

/* -------------------------------------------------------------------------- */
/* Date helper                                                                */
/* -------------------------------------------------------------------------- */

function formatProductionDate(
  value: string,
): string {
  const date = new Date(
    `${value}T00:00:00Z`,
  );

  if (!Number.isFinite(date.getTime())) {
    return value;
  }

  return new Intl.DateTimeFormat("th-TH", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

/* -------------------------------------------------------------------------- */
/* Quantity input                                                             */
/* -------------------------------------------------------------------------- */

type QuantityInputProps = {
  row: ProductionPendingPackingRow;
  column: UsageColumn;

  onChange: (
    productionOrderId: string,
    field: ProductionPendingPackingUsageField,
    value: string,
  ) => void;
};

function QuantityInput({
  row,
  column,
  onChange,
}: QuantityInputProps) {
  const value = row[column.field];

  const invalid = !isValidQuantity(value);

  return (
    <Input
      type="text"
      inputMode="decimal"
      autoComplete="off"
      maxLength={100}
      value={value}
      aria-label={`${row.document_no} ${row.product_name} ${column.label}`}
      aria-invalid={invalid}
      title={
        invalid
          ? "กรุณากรอกจำนวนตั้งแต่ 0 ขึ้นไป"
          : undefined
      }
      onChange={(event) =>
        onChange(
          row.production_order_id,
          column.field,
          event.currentTarget.value,
        )
      }
      className={
        "h-8 w-full min-w-0 rounded-none border-0 bg-transparent " +
        "text-right text-sm font-medium tabular-nums shadow-none " +
        "hover:bg-muted/40 focus-visible:border-0 " +
        "focus-visible:bg-accent/60 focus-visible:ring-0 " +
        "dark:bg-transparent dark:hover:bg-muted/30 " +
        "dark:focus-visible:bg-accent/40 " +
        (invalid
          ? "bg-destructive/5 text-destructive"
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
  value: string | null;
}) {
  if (
    value === null ||
    !isValidSignedQuantity(value)
  ) {
    return (
      <span className="block px-3 text-right text-xs text-destructive">
        ตรวจสอบข้อมูล
      </span>
    );
  }

  const negative = value.startsWith("-");

  return (
    <span
      className={
        "block px-3 py-1 text-right text-sm font-medium tabular-nums " +
        (negative
          ? "text-destructive"
          : "text-foreground")
      }
    >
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
    productionOrderId: string,
    field: ProductionPendingPackingUsageField,
    value: string,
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
      unit: string;
      rows: readonly ProductionPendingPackingRow[];
    };

function displayRowKey(
  entry: DisplayRow,
): string {
  if (entry.kind === "item") {
    return `item:${entry.row.production_order_id}`;
  }

  if (entry.kind === "total") {
    return `total:${entry.unit}`;
  }

  return "empty";
}

/* -------------------------------------------------------------------------- */
/* Main table                                                                 */
/* -------------------------------------------------------------------------- */

export function ProductionPendingPackingTable({
  rows,
  totalRows,
  onChange,
  disabled = false,
}: ProductionPendingPackingTableProps) {
  const editing = !disabled;

  const unitTotals = groupRowsByUnit(totalRows);

  const displayRows: DisplayRow[] = rows.map(
    (row) => ({
      kind: "item",
      row,
    }),
  );

  if (
    rows.length === 0 &&
    totalRows.length > 0
  ) {
    displayRows.push({
      kind: "empty",
    });
  }

  for (const total of unitTotals) {
    displayRows.push({
      kind: "total",
      unit: total.unit,
      rows: total.rows,
    });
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
      width: closing ? 144 : 120,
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
          const field = column.field;

          if (
            editing &&
            isUsageField(field)
          ) {
            return (
              <QuantityInput
                row={entry.row}
                column={{
                  field,
                  label: column.label,
                }}
                onChange={onChange}
              />
            );
          }

          return (
            <ReportQuantity
              value={readQuantity(
                entry.row,
                field,
                editing,
              )}
            />
          );
        }

        if (entry.kind !== "total") {
          return null;
        }

        return (
          <ReportQuantity
            value={sumColumn(
              entry.rows,
              column.field,
              editing,
            )}
          />
        );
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
                IDENTITY_COLUMN_KEYS.includes(key),
            ).length,
            rowHeader: true,
            className:
              "text-center font-semibold text-inherit",
          };
        }

        if (entry.kind === "empty") {
          return {
            colSpan: visibleColumns.length,
            className:
              "px-4 py-12 text-center",
          };
        }

        return {
          className:
            "text-center tabular-nums text-muted-foreground",
        };
      },

      render: (entry) => {
        if (entry.kind === "total") {
          return `ST (${entry.unit})`;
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

        return entry.row.no;
      },
    },

    {
      key: "document_no",
      label: "เลขที่ใบสั่งผลิต",
      width: 168,
      minWidth: 136,
      hideable: false,

      cellProps: () => ({
        className:
          "whitespace-nowrap font-semibold text-foreground",
      }),

      render: (entry) =>
        entry.kind === "item"
          ? entry.row.document_no
          : null,
    },

    {
      key: "production_date",
      label: "วันที่ผลิต",
      width: 120,
      minWidth: 112,
      headerClassName: "text-center",

      cellProps: () => ({
        className:
          "whitespace-nowrap text-center tabular-nums",
      }),

      render: (entry) =>
        entry.kind === "item"
          ? formatProductionDate(
              entry.row.production_date,
            )
          : null,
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
        className:
          "font-semibold text-foreground",
      }),

      render: (entry) =>
        entry.kind === "item"
          ? (entry.row.code_new ?? "")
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
        className:
          "font-semibold text-foreground",
      }),

      render: (entry) =>
        entry.kind === "item"
          ? (entry.row.code_old ?? "")
          : null,
    },

    {
      key: "product_name",
      label: "รายการ",
      width: 208,
      minWidth: 120,
      textOverflow: "wrap",

      cellProps: () => ({
        className:
          "max-w-60 whitespace-normal font-medium " +
          "leading-relaxed text-foreground",
      }),

      render: (entry) =>
        entry.kind === "item"
          ? entry.row.product_name
          : null,
    },

    {
      key: "unit",
      label: "หน่วย",
      width: 88,
      minWidth: 72,
      hideable: false,
      headerClassName: "text-center",

      cellProps: () => ({
        className:
          "whitespace-nowrap text-center font-medium",
      }),

      render: (entry) => {
        if (entry.kind === "total") {
          return entry.unit;
        }

        return entry.kind === "item"
          ? entry.row.unit
          : null;
      },
    },

    quantityColumn(RECEIVED_COLUMN),

    ...ISSUE_COLUMNS.map((column) =>
      quantityColumn(column, "จ่าย (-)"),
    ),

    ...TRANSFER_COLUMNS.map((column) =>
      quantityColumn(column, "โอน (-)"),
    ),

    quantityColumn(CLOSING_COLUMN),
  ];

  /* ------------------------------------------------------------------------ */
  /* Render                                                                   */
  /* ------------------------------------------------------------------------ */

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
            ข้อมูลใบสั่งผลิต{" "}
            {rows.length.toLocaleString("th-TH")}{" "}
            รายการ ·
            {disabled
              ? " แสดงข้อมูลอย่างเดียว"
              : " แก้ไขยอดจ่ายสะสมได้"}
          </p>
        </div>

        <div className="space-y-1 text-xs text-muted-foreground">
          <p>
            เลื่อนตารางในแนวนอนเพื่อดูคอลัมน์ทั้งหมด
          </p>

          <p>
            ST แสดงยอดรวมทั้งหมดในงวดที่เลือก
            โดยแยกตามหน่วยสินค้า
          </p>
        </div>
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
        minWidth={2017}
        variant="history"
        emptyMessage="ไม่พบรายการสินค้า"
      />
    </section>
  );
}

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

import { formatWipDate } from "../wip_receiving_issuing/wip_receiving_issuing_domain";
import {
  isValidStockWipQuantity,
  type StockWipRow,
  type StockWipSummaryField,
} from "./stock_wip_ff_domain";

/**
 * Stock WIP FF: unified read-only report and controlled Excel source editor.
 * The API owns combined quantities; the Workspace owns the editable draft.
 * ST sums the unfiltered rows supplied by the Workspace. An explicit period
 * subtotal includes only verified rows and is never a complete period total.
 * Neither view recalculates or writes individual stock balances.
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
  { field: "transfer_kan_1", label: "โอน กาญ 1" },
  { field: "transfer_kan_3", label: "โอน กาญ 3" },
  { field: "transfer_ico", label: "โอน ICO" },
] as const satisfies readonly QuantityColumn[];

const BIO_COLUMN = {
  field: "transfer_bio",
  label: "โอน BIO",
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

/** Exact decimal addition, without changing any source quantity. */
function sumStockWipAmounts(amounts: readonly (string | null)[]): string | null {
  const parts: { whole: string; fraction: string }[] = [];
  let scale = 0;

  for (const rawValue of amounts) {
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

function sumStockWipColumn(
  rows: readonly StockWipRow[],
  field: StockWipSummaryField,
): string | null {
  return sumStockWipAmounts(rows.map((row) => row.summary[field]));
}

/** Preserve the exact source decimal and distinguish an Excel blank from zero. */
function StockWipReportQuantity({ value }: { value: string | null }) {
  if (value === null) {
    return (
      <span className="block text-center text-xs text-muted-foreground">
        ไม่มีช่อง
      </span>
    );
  }
  if (!isValidStockWipQuantity(value)) {
    return (
      <span className="block text-right text-xs text-destructive">
        ตรวจสอบข้อมูล
      </span>
    );
  }
  const amount = value.trim();
  if (amount === "") {
    return (
      <span
        className="block px-3 text-right text-muted-foreground"
        title="ไม่ได้ระบุในข้อมูลต้นฉบับ"
      >
        —
      </span>
    );
  }
  const [whole, fraction] = amount.split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return (
    <span className="block px-3 py-1 text-right text-sm font-medium tabular-nums text-foreground">
      {fraction === undefined ? grouped : `${grouped}.${fraction}`}
    </span>
  );
}

/** Metadata comes from the verified combined report, never from a draft. */
export type StockWipTableReportRow = Readonly<{
  row: StockWipRow;
  source: "EXCEL" | "LIVE" | "COMBINED" | "EXCEL_REFERENCE" | "LIVE_PARTIAL";
  reviewReason: string | null;
  unit: "ลิตร" | "กก." | null;
  historicalThrough: string | null;
  liveFrom: string | null;
  unallocatedTransfer: string | null;
  unallocatedBio: string | null;
}>;

const REPORT_SOURCE_LABELS = {
  EXCEL: "Excel เดิม",
  LIVE: "Stock จริง",
  COMBINED: "Excel + Stock จริง",
  EXCEL_REFERENCE: "Excel อ้างอิง (ไม่ใช่ยอดจริง)",
  LIVE_PARTIAL: "Stock จริงบางช่วง",
} as const satisfies Record<StockWipTableReportRow["source"], string>;

function isIncompleteReportRow(entry: StockWipTableReportRow): boolean {
  return (
    entry.reviewReason !== null ||
    entry.source === "EXCEL_REFERENCE" ||
    entry.source === "LIVE_PARTIAL"
  );
}

function isHistoricalReportRow(
  entry: StockWipTableReportRow | undefined,
): boolean {
  return entry?.source === "EXCEL" || entry?.source === "EXCEL_REFERENCE";
}

function reportAmountLabel(entry: StockWipTableReportRow | undefined): string {
  if (entry?.source === "EXCEL_REFERENCE") return "จ่ายอื่น ๆ (Excel อ้างอิง)";
  if (entry?.source === "EXCEL") return "จ่ายอื่น ๆ (Excel)";
  if (entry?.source === "LIVE_PARTIAL") return "จ่ายอื่น ๆ (ช่วงยอดจริง)";
  return "จ่ายอื่น ๆ (รวมตามงวด)";
}

/** Display only an actual quantity, not an inferred zero for a missing field. */
function reportExtraAmount(
  amount: string | null | undefined,
): string | null | undefined {
  return amount === undefined || amount === null
    ? undefined
    : sumStockWipAmounts([amount]);
}

/** Display-only notes from the live period, never part of the Excel draft. */
export type StockWipRemark = Readonly<{
  documentId: string;
  date: string;
  text: string;
}>;

export interface StockWipTableProps {
  /** Undefined: Excel source editor. Null: report notes could not be verified. */
  remarks?: ReadonlyMap<string, readonly StockWipRemark[]> | null;
  /** Full, unfiltered report metadata. Omit when editing the Excel source. */
  reportRows?: readonly StockWipTableReportRow[];
  /** Rows from the selected year or month after filtering in the Workspace. */
  rows: readonly StockWipRow[];
  /** Unfiltered full report/draft or all verified rows of a period subtotal. */
  totalRows: readonly StockWipRow[];
  /** Only an explicit review subtotal may omit unverified report rows. */
  partialTotal?: boolean;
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
  partialTotal = false,
  remarks,
  reportRows,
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
  // An explicit report prop keeps this view read-only even if a caller
  // accidentally supplies an editor callback or disabled=false.
  const reportView = remarks !== undefined || reportRows !== undefined;
  const readOnly = reportView || disabled;
  const onViewDetail = reportView ? undefined : onViewMonthly ?? onViewDaily;
  const deleteAction = reportView ? undefined : onDelete;
  const detailLabel = onViewMonthly ? "รายเดือน" : "รายวัน";
  const minWidth = deleteAction
    ? supportsBioTransfer
      ? 1820
      : 1700
    : supportsBioTransfer
      ? 1700
      : 1580;
  const showRemarks = reportView;
  const reportByCode = new Map<string, StockWipTableReportRow>(
    reportRows?.map((entry) => [entry.row.item.code_new, entry]) ?? [],
  );
  // A partial ST must contain every verified report row exactly once and
  // exclude every unverified row. Never infer a subtotal from search results.
  const verifiedReportCount =
    reportRows?.filter((entry) => !isIncompleteReportRow(entry)).length ?? 0;
  const showTotal =
    totalRows.length > 0 &&
    (reportRows === undefined
      ? !partialTotal
      : reportByCode.size === reportRows.length &&
        (partialTotal
          ? verifiedReportCount < reportRows.length &&
            totalRows.length === verifiedReportCount
          : totalRows.length === reportRows.length) &&
        new Set(totalRows.map((row) => row.item.code_new)).size ===
          totalRows.length &&
        totalRows.every((row) => {
          const entry = reportByCode.get(row.item.code_new);
          return (
            entry !== undefined &&
            !isIncompleteReportRow(entry) &&
            (!partialTotal || entry.row === row)
          );
        }));
  const totalLabel = partialTotal ? "ST" : "ST";
  const issueColumns = showRemarks
    ? ISSUE_COLUMNS.filter((column) => column.field !== "other_issues")
    : ISSUE_COLUMNS;

  // FactoryDataTable currently has no footer slot. ST is a display-only
  // row in its body, never a stock item, draft row or action target.
  const displayRows: StockWipDisplayRow[] = rows.map((row) => ({
    kind: "item",
    row,
  }));
  if (rows.length === 0 && showTotal) {
    displayRows.push({ kind: "empty" });
  }
  if (showTotal) {
    displayRows.push({ kind: "total" });
  }

  const quantityColumn = (
    column: QuantityColumn,
    groupLabel?: string,
  ): Column<StockWipDisplayRow> => {
    const closing = column.field === "closing_balance";
    return {
      key: column.field,
      label:
        reportView && groupLabel === "โอน (-)"
          ? column.label.replace(/^โอน /, "")
          : column.label,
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
          if (reportView) {
            return (
              <StockWipReportQuantity value={entry.row.summary[column.field]} />
            );
          }
          return (
            <StockWipQuantityInput
              row={entry.row}
              column={column}
              onChange={onChange}
              disabled={readOnly}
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
        if (entry.kind === "total") return totalLabel;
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
      render: (entry) => {
        if (entry.kind !== "item") return null;
        const info = reportByCode.get(entry.row.item.code_new);
        if (!reportView || !info) return entry.row.item.name;
        // Keep the visible name compact. Metadata stays available on hover
        // and to assistive technology, without adding rows of status text.
        const details = [
          REPORT_SOURCE_LABELS[info.source],
          info.unit,
          isIncompleteReportRow(info) ? "ต้องตรวจสอบ" : null,
          info.historicalThrough
            ? `Excel ถึง ${formatWipDate(info.historicalThrough)}`
            : null,
          info.liveFrom
            ? `ยอดจริงตั้งแต่ ${formatWipDate(info.liveFrom)}`
            : null,
        ].filter((detail): detail is string => detail !== null);
        return (
          <span title={details.join(" · ")}>{entry.row.item.name}</span>
        );
      },
    },
    quantityColumn(OPENING_COLUMN),
    quantityColumn(RECEIVED_COLUMN),
    ...issueColumns.map((column) => quantityColumn(column, "จ่าย (-)")),
    ...transferColumns.map((column) => quantityColumn(column, "โอน (-)")),
    quantityColumn(CLOSING_COLUMN),
  ];

  if (showRemarks) {
    columns.push({
      key: "remark",
      label: "หมายเหตุ",
      width: 280,
      minWidth: 180,
      textOverflow: "wrap",
      cellProps: () => ({ className: "whitespace-normal align-top" }),
      render: (entry) => {
        if (entry.kind === "empty") return null;
        const total = entry.kind === "total";
        const info = total
          ? undefined
          : reportByCode.get(entry.row.item.code_new);
        const historical = isHistoricalReportRow(info);
        const sourceRows = total ? totalRows : [entry.row];
        const hasOtherIssueValue = sourceRows.some(
          (row) => row.summary.other_issues.trim() !== "",
        );
        const otherIssues = hasOtherIssueValue
          ? sumStockWipColumn(sourceRows, "other_issues")
          : undefined;
        const extra = (field: "unallocatedTransfer" | "unallocatedBio") => {
          if (!total) return reportExtraAmount(info?.[field]);
          const amounts = totalRows.flatMap((row) => {
            const amount = reportByCode.get(row.item.code_new)?.[field];
            return amount === null || amount === undefined ? [] : [amount];
          });
          return amounts.length > 0 ? sumStockWipAmounts(amounts) : undefined;
        };
        const transfer = extra("unallocatedTransfer");
        const bio = extra("unallocatedBio");
        const entries =
          total || historical ? [] : (remarks?.get(entry.row.item.code_new) ?? []);
        const notesUnavailable =
          !total && !historical && (remarks === null || remarks === undefined);
        const unit = !total && info?.unit ? ` ${info.unit}` : "";
        const otherLabel = total
          ? `จ่ายอื่น ๆ (${totalLabel})`
          : reportAmountLabel(info);
        const extras = [
          { label: otherLabel, amount: otherIssues },
          {
            label: total
              ? `โอนเดิมไม่ระบุปลายทาง (${totalLabel})`
              : "โอนเดิมไม่ระบุปลายทาง",
            amount: transfer,
          },
          {
            label: total
              ? `BIO ที่ไม่มีคอลัมน์ (${totalLabel})`
              : "BIO ที่ไม่มีคอลัมน์",
            amount: bio,
          },
        ].filter(({ amount }) => amount !== undefined && amount !== "0");
        // A missing historical amount is not a verified zero. ST retains
        // Excel SUM semantics (skips empty cells), without inventing notes.
        const otherUnspecified = !total && otherIssues === undefined;
        const remarkTitle = otherUnspecified
          ? "จ่ายอื่น ๆ: ไม่ระบุในข้อมูลต้นฉบับ"
          : undefined;
        if (
          extras.length === 0 &&
          !notesUnavailable &&
          entries.length === 0
        ) {
          return (
            <span className="text-muted-foreground" title={remarkTitle}>
              —
            </span>
          );
        }
        return (
          <div
            className="max-h-40 space-y-1 overflow-y-auto py-1 text-left text-xs"
            title={remarkTitle}
          >
            {extras.map(({ label, amount }) => (
              <p
                key={label}
                className={
                  amount === null
                    ? "text-destructive"
                    : "wrap-break-word font-medium tabular-nums text-foreground"
                }
              >
                {amount === null ? `ตรวจสอบ ${label}` : `${label}: ${amount}${unit}`}
              </p>
            ))}
            {notesUnavailable ? (
              <p className="text-muted-foreground">ยังอ่านหมายเหตุไม่ได้</p>
            ) : (
              entries.map((note) => (
                <div key={note.documentId} className="space-y-0.5">
                  <time
                    dateTime={note.date}
                    className="block font-medium text-muted-foreground"
                  >
                    {formatWipDate(note.date)}
                  </time>
                  <p className="whitespace-pre-wrap wrap-break-word text-foreground">
                    {note.text}
                  </p>
                </div>
              ))
            )}
          </div>
        );
      },
    });
  }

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
  if (deleteAction) {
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
              disabled={readOnly}
              onClick={() => deleteAction(entry.row)}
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
            {readOnly
              ? " แสดงข้อมูลอย่างเดียว"
              : " แก้ตัวเลขได้และบันทึกผ่านหน้าหลัก"}
          </p>
        </div>
        <p className="text-xs text-muted-foreground">
          เลื่อนตารางในแนวนอนเพื่อดูคอลัมน์ทั้งหมด
        </p>
      </div>

      {showTotal && partialTotal && reportRows && (
        <p className="text-xs font-medium text-muted-foreground">
          ST : รวมเฉพาะ {totalRows.length.toLocaleString("th-TH")} จาก{" "}
          {reportRows.length.toLocaleString("th-TH")} รายการที่ตรวจสอบแล้ว ·
          ไม่รวม{" "}
          {(reportRows.length - totalRows.length).toLocaleString("th-TH")}{" "}
          รายการที่ยังต้องตรวจสอบ · ไม่ใช่ยอดรวมทั้งงวด
        </p>
      )}

      <FactoryDataTable
        columns={columns}
        rows={displayRows}
        rowKey={stockWipDisplayRowKey}
        rowClassName={(entry) =>
          entry.kind === "total"
            ? "border-t bg-white font-semibold text-black hover:bg-white"
            : ""
        }
        minWidth={minWidth + (showRemarks ? 280 - 120 : 0)}
        variant="history"
        emptyMessage="ไม่พบรายการสินค้า"
      />
      {reportView && totalRows.length > 0 && !showTotal && (
        <p className="text-xs text-danger">
          ยังแสดง ST ไม่ได้ เนื่องจากข้อมูลรายงานทั้งงวดไม่สอดคล้องกัน
        </p>
      )}
    </section>
  );
}

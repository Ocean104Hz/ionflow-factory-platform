"use client";

import { Button } from "@/src/components/ui/button";
import { Input } from "@/src/components/ui/input";
import { Textarea } from "@/src/components/ui/textarea";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/src/components/ui/table";
import { SectionCard } from "@/src/components/factory/patterns";
import { DocumentNumberGenerator } from "@/src/components/factory/document-number-generator";
import { Label } from "@/src/components/ui/label";
import type { NumberReservation } from "@/src/lib/document-number/contract";
import ThaiBuddhistDatePicker from "@/src/components/ui/thai-buddhist-date-picker";

import {
  WIP_ALL_QUANTITY_FIELDS,
  WIP_TRANSFER_FIELDS,
  calculateWipClosingBalance,
  getWipItemDisplayName,
  getWipQuantityValue,
  getWipSheetMasterItems,
  isValidWipQuantity,
  type WipAllQuantityField,
  type WipAllRowField,
  type WipErrors,
  type WipItemId,
  type WipReceivingIssuingSheet,
} from "./wip_receiving_issuing_domain";
import type {
  WipStockReferenceBalance,
  WipStockReferenceStatus,
} from "./wip_receiving_issuing_stock";

type Props = {
  sheet: WipReceivingIssuingSheet;
  errors: WipErrors;
  stockReferences?: readonly WipStockReferenceBalance[];
  onChange: (sheet: WipReceivingIssuingSheet) => void;
  onSave: () => void;
  onReset: () => void;
  numberReservation: NumberReservation | null;
  onNumberApply: (reservation: NumberReservation) => void;
  disabled?: boolean;
};

type QuantityFieldProps = {
  itemId: WipItemId;
  itemName: string;
  field: WipAllQuantityField;
  label: string;
  value: string;
  error?: string;
  readOnly?: boolean;
  disabled?: boolean;
  onChange: (value: string) => void;
};

type QuantityColumn = {
  field: WipAllQuantityField;
  label: string;
};

const text = {
  title: "บันทึกการรับ-จ่าย WIP",
  date: "วันที่เอกสาร",
  code: "เอกสารเลขที่",
  number: "ลำดับ",
  item: "รายการ",
  unit: "หน่วย",
  opening: "ยอดยกมา",
  received: "รับ",
  issued: "จ่าย (-)",
  production: "ผลิต",
  product: "สินค้า",
  legacyTransfer: "โอน (เดิม)",
  closing: "คงเหลือ",
  remark: "หมายเหตุ",
  remarkPlaceholder: "ระบุหมายเหตุ",
  prepared: "ผู้จัดทำ",
  checked: "ผู้ตรวจสอบ",
  preparedPlaceholder: "ระบุชื่อผู้จัดทำ",
  checkedPlaceholder: "ระบุชื่อผู้ตรวจสอบ",
  missing: "รายการ WIP ไม่ตรงกับรูปแบบเอกสาร",
  save: "บันทึกข้อมูล",
  saveEdit: "บันทึกการแก้ไข",
  cancel: "ยกเลิกการแก้ไข / เริ่มใหม่",
  mock: "ข้อมูลจะบันทึกเมื่อกดบันทึกเอกสาร",
} as const;

const headerClass =
  "border border-border bg-muted/40 px-3 py-3 " +
  "whitespace-normal text-center align-middle text-xs font-semibold text-foreground";
const cellClass = "border border-border p-2 align-middle";
const numberClass =
  "w-full min-w-0 border-border bg-surface text-right text-sm tabular-nums";

const incomingColumns: readonly QuantityColumn[] = [
  { field: "opening_balance", label: text.opening },
  { field: "received", label: text.received },
];
const issueColumns: readonly QuantityColumn[] = [
  { field: "issued_for_production", label: text.production },
  { field: "issued_as_product", label: text.product },
  { field: "transfer_kan_1", label: "โอน กาญ 1" },
  { field: "transfer_kan_3", label: "โอน กาญ 3" },
  { field: "transfer_ico", label: "โอน ICO" },
  { field: "transfer_bio", label: "โอน BIO" },
];
const legacyColumn: QuantityColumn = {
  field: "transferred_out",
  label: text.legacyTransfer,
};

function formatBalance(balance: string): string {
  const [whole, fraction] = balance.split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return fraction === undefined ? grouped : `${grouped}.${fraction}`;
}

const STOCK_REFERENCE_STATUS_LABELS: Record<WipStockReferenceStatus, string> = {
  REFERENCE_ONLY: "ยอดอ้างอิง",
  NOT_FOUND: "ยังไม่พบข้อมูล",
  CONFLICT: "ข้อมูลขัดแย้ง",
  UNCONFIRMED_CODE: "รอยืนยันรหัส",
  NO_MONTHLY_SNAPSHOT: "ยังไม่มียอดรายเดือน",
};

function formatReferencePeriod(value: string | null): string {
  if (value === null) return "—";
  const [year, month] = value.split("-");
  return `${month}/${Number(year) + 543}`;
}

function StockReferenceMetadata({ reference }: { reference: WipStockReferenceBalance }) {
  return (
    <div className="mt-1 space-y-0.5 whitespace-normal text-xs text-muted-foreground">
      {reference.code_new && <p>{reference.code_new}</p>}
      {reference.period_date && <p>งวด {formatReferencePeriod(reference.period_date)}</p>}
      <p>{STOCK_REFERENCE_STATUS_LABELS[reference.status]}</p>
    </div>
  );
}

function QuantityField({
  itemId,
  itemName,
  field,
  label,
  value,
  error,
  readOnly,
  disabled,
  onChange,
}: QuantityFieldProps) {
  const id = `wip-${itemId}-${field}`;
  const errorId = `${id}-error`;

  return (
    <div className="min-w-0 space-y-1">
      <Input
        id={id}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        aria-label={`${itemName}: ${label}`}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? errorId : undefined}
        value={value}
        readOnly={readOnly}
        disabled={disabled}
        onChange={(event) => onChange(event.currentTarget.value)}
        placeholder={field === "opening_balance" ? "—" : "0"}
        className={`${numberClass}${readOnly ? " bg-muted/40" : ""}`}
      />
      {error && (
        <p id={errorId} role="alert" className="text-xs text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

export function WipReceivingIssuingForm({
  sheet,
  errors,
  stockReferences,
  onChange,
  onSave,
  onReset,
  numberReservation,
  onNumberApply,
  disabled,
}: Props) {
  function updateRow(itemId: WipItemId, field: WipAllRowField, value: string) {
    onChange({
      ...sheet,
      rows: sheet.rows.map((row) =>
        row.item_id === itemId ? { ...row, [field]: value } : row,
      ),
    });
  }

  const masterItems = getWipSheetMasterItems(sheet);
  const hasMixedUnits = new Set(masterItems.map((item) => item.unit)).size > 1;
  const showLegacyTransfer = sheet.rows.some(
    (row) => getWipQuantityValue(row, "transferred_out").trim() !== "",
  );
  const displayedIssueColumns = showLegacyTransfer
    ? [...issueColumns, legacyColumn]
    : issueColumns;
  const quantityColumns = [...incomingColumns, ...displayedIssueColumns];
  const columnCount = 5 + quantityColumns.length;
  const saveDisabled = Boolean(disabled);

  return (
    <form
      noValidate
      className="min-w-0 space-y-5"
      onSubmit={(event) => {
        event.preventDefault();
        if (!saveDisabled) onSave();
      }}
    >
      <SectionCard title={text.title} subtitle="">
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="min-w-0 space-y-2">
              <ThaiBuddhistDatePicker
                label={`${text.date} *`}
                labelClassName="leading-5"
                value={sheet.document_date}
                onChange={(document_date) => {
                  if (!disabled) {
                    onChange({ ...sheet, document_date });
                  }
                }}
                error={errors.document_date}
              />
            </div>
            <div className="min-w-0 space-y-2">
              <Label htmlFor="wip-doc-no" className="block leading-5">
                {text.code}{!sheet.id && <span className="text-danger"> *</span>}
              </Label>
              <div className="flex min-w-0 items-center gap-2 [&>button]:h-9! [&>button]:rounded-md!">
                <Input
                  id="wip-doc-no"
                  readOnly
                  value={sheet.doc_no ?? ""}
                  aria-invalid={Boolean(errors.doc_no)}
                  placeholder={sheet.id ? "ไม่มีเลขเอกสาร (ข้อมูลเดิม)" : "กดสร้างเลขเอกสาร"}
                  className="h-9 min-w-0 flex-1 rounded-md bg-muted/40 shadow-none"
                />
                {!sheet.id && (
                  <DocumentNumberGenerator
                    type="wip_receiving_issuing"
                    date={sheet.document_date}
                    disabled={Boolean(disabled)}
                    onApply={onNumberApply}
                  />
                )}
              </div>
              {!sheet.id && numberReservation && (
                <p className="text-xs text-muted-foreground">
                  หมดเวลาจอง {new Date(numberReservation.expiresAt).toLocaleTimeString("th-TH", {
                    hour: "2-digit", minute: "2-digit", timeZone: "Asia/Bangkok",
                  })} น.
                </p>
              )}
            </div>
          </div>

          <div className="space-y-1 text-xs text-muted-foreground">
            <p>รายการ WIP {masterItems.length} รายการ</p>
            {hasMixedUnits && <p>กรอกจำนวนตามหน่วยของแต่ละรายการ (ลิตร / กก.)</p>}
            {showLegacyTransfer && (
              <p>ยอดโอนเดิมแสดงเพื่ออ้างอิงเท่านั้น ไม่กำหนดปลายทางย้อนหลัง</p>
            )}
            <p>เลื่อนตารางแนวนอนเพื่อดูรายการจ่ายทั้งหมด</p>
          </div>

          {errors.rows && <p role="alert" className="text-sm text-danger">{errors.rows}</p>}
          {stockReferences !== undefined && (
            <p className="text-xs text-muted-foreground">
              ยอดยกมาเบื้องต้นมาจากยอดคงเหลือของงวด Stock ที่อ้างอิง
              สามารถแก้ไขได้ คงเหลือคำนวณจากยอดยกมาและรายการรับ-จ่ายในใบนี้
              ยังไม่ใช่ยอดสต๊อกสะสมจริง
            </p>
          )}

          <div className="min-w-0 rounded-lg border border-border">
            <Table className={[
              "factory-itech-form-table w-full table-fixed border-collapse text-sm",
              showLegacyTransfer ? "min-w-[1952px]" : "min-w-[1808px]",
            ].join(" ")}>
              <colgroup>
                <col className="w-14" />
                <col className="w-54" />
                <col className="w-20" />
                {quantityColumns.map((column) => <col key={column.field} className="w-36" />)}
                <col className="w-36" />
                <col className="w-56" />
              </colgroup>
              <TableHeader>
                <TableRow>
                  <TableHead rowSpan={2} className={headerClass}>{text.number}</TableHead>
                  <TableHead rowSpan={2} className={headerClass}>{text.item}</TableHead>
                  <TableHead rowSpan={2} className={headerClass}>{text.unit}</TableHead>
                  {incomingColumns.map((column) => (
                    <TableHead key={column.field} rowSpan={2} className={headerClass}>{column.label}</TableHead>
                  ))}
                  <TableHead colSpan={displayedIssueColumns.length} className={headerClass}>{text.issued}</TableHead>
                  <TableHead rowSpan={2} className={headerClass}>{text.closing}</TableHead>
                  <TableHead rowSpan={2} className={headerClass}>{text.remark}</TableHead>
                </TableRow>
                <TableRow>
                  {displayedIssueColumns.map((column) => (
                    <TableHead key={column.field} className={headerClass}>{column.label}</TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {masterItems.map((item, index) => {
                  const row = sheet.rows[index];
                  if (!row || row.item_id !== item.id) {
                    return (
                      <TableRow key={item.id}>
                        <TableCell colSpan={columnCount} className={cellClass}>
                          <p role="alert" className="text-danger">{text.missing}</p>
                          {errors[`rows.${index}.item_id`] && (
                            <p className="text-xs text-danger">{errors[`rows.${index}.item_id`]}</p>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  }
                  const reference = stockReferences?.find((entry) => entry.wip_item_id === item.id);
                  const itemName = getWipItemDisplayName(item.id, masterItems);
                  const balance = calculateWipClosingBalance(row);
                  const hasAmounts = WIP_ALL_QUANTITY_FIELDS.some(
                    (field) => getWipQuantityValue(row, field).trim() !== "",
                  );
                  // Preserve previously posted other issues without an editable column.
                  const otherIssues = getWipQuantityValue(row, "other_issues").trim();
                  const otherIssuesError = errors[`rows.${index}.other_issues`];
                  const hasOtherIssues =
                    otherIssues !== "" &&
                    (!isValidWipQuantity(otherIssues) || /[1-9]/.test(otherIssues));
                  const balanceError = errors[`rows.${index}.closing_balance`];
                  const isNegative = balance !== null && balance.startsWith("-");
                  const legacyTransfer = getWipQuantityValue(row, "transferred_out").trim();
                  const hasLegacyTransfer = legacyTransfer !== "" && !/^0+(?:\.0+)?$/.test(legacyTransfer.replaceAll(",", ""));
                  return (
                    <TableRow key={item.id} className="align-middle">
                      <TableCell className={`${cellClass} text-center tabular-nums`}>{index + 1}</TableCell>
                      <TableCell className={cellClass}>
                        <div className="font-medium">{itemName}</div>
                        {reference && <StockReferenceMetadata reference={reference} />}
                      </TableCell>
                      <TableCell className={`${cellClass} text-center`}>{item.unit}</TableCell>
                      {quantityColumns.map((column) => {
                        const isSplitTransfer = WIP_TRANSFER_FIELDS.some((field) => field === column.field);
                        return (
                          <TableCell key={column.field} className={cellClass}>
                            <QuantityField
                              itemId={item.id}
                              itemName={itemName}
                              field={column.field}
                              label={column.label}
                              value={getWipQuantityValue(row, column.field)}
                              error={errors[`rows.${index}.${column.field}`]}
                              readOnly={column.field === "transferred_out"}
                              disabled={Boolean(disabled) || (hasLegacyTransfer && isSplitTransfer)}
                              onChange={(value) => updateRow(item.id, column.field, value)}
                            />
                          </TableCell>
                        );
                      })}
                      <TableCell className={`${cellClass} text-right align-middle`}>
                        <output
                          aria-label={`${itemName}: ${text.closing}`}
                          className={[
                            "block font-semibold tabular-nums",
                            isNegative || balanceError ? "text-danger" : "text-foreground",
                          ].join(" ")}
                        >
                          {hasAmounts && balance !== null ? formatBalance(balance) : "-"}
                        </output>
                        {balanceError && <p role="alert" className="mt-1 text-left text-xs text-danger">{balanceError}</p>}
                      </TableCell>
                      <TableCell className={cellClass}>
                        <Textarea
                          id={`wip-${item.id}-remark`}
                          aria-label={`${itemName}: ${text.remark}`}
                          value={row.remark}
                          disabled={disabled}
                          onChange={(event) => updateRow(item.id, "remark", event.currentTarget.value)}
                          placeholder={text.remarkPlaceholder}
                          rows={2}
                          className="min-h-10 w-full min-w-0 resize-y border-border bg-surface text-sm"
                        />
                        {hasOtherIssues && (
                          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                            จ่ายอื่นๆ (ยอดเดิม):{" "}
                            <span className="font-medium tabular-nums text-foreground">
                              {isValidWipQuantity(otherIssues)
                                ? formatBalance(otherIssues.replaceAll(",", ""))
                                : otherIssues}{" "}
                              {item.unit}
                            </span>
                            {" · อ่านอย่างเดียว"}
                          </p>
                        )}
                        {otherIssuesError && (
                          <p role="alert" className="mt-1 text-xs text-danger">
                            {otherIssuesError}
                          </p>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        </div>
      </SectionCard>
      <SectionCard title={`${text.prepared} / ${text.checked}`}>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="min-w-0 space-y-2">
            <label htmlFor="wip-prepared-by" className="text-sm font-medium">{text.prepared}</label>
            <Input
              id="wip-prepared-by"
              value={sheet.prepared_by}
              disabled={disabled}
              onChange={(event) => onChange({ ...sheet, prepared_by: event.currentTarget.value })}
              placeholder={text.preparedPlaceholder}
              className="w-full border-border bg-surface"
            />
          </div>
          <div className="min-w-0 space-y-2">
            <label htmlFor="wip-checked-by" className="text-sm font-medium">{text.checked}</label>
            <Input
              id="wip-checked-by"
              value={sheet.checked_by}
              disabled={disabled}
              onChange={(event) => onChange({ ...sheet, checked_by: event.currentTarget.value })}
              placeholder={text.checkedPlaceholder}
              className="w-full border-border bg-surface"
            />
          </div>
        </div>
      </SectionCard>
      <div className="flex flex-wrap items-center justify-end gap-3">
        {sheet.id && <Button type="button" variant="outline" disabled={disabled} onClick={onReset}>{text.cancel}</Button>}
        <Button type="submit" disabled={saveDisabled} className="factory-itech-button-primary">
          {sheet.id ? text.saveEdit : text.save}
        </Button>
      </div>
      <p className="text-center text-xs text-muted-foreground">{text.mock}</p>
    </form>
  );
}

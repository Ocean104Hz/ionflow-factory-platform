"use client";

import { Pencil, Printer, X } from "lucide-react";

import { Button } from "@/src/components/ui/button";
import {
  Dialog,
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
  WIP_ALL_QUANTITY_FIELDS,
  WIP_FORM_CODE,
  calculateWipClosingBalance,
  formatWipDate,
  formatWipDateTime,
  getWipItemDisplayName,
  getWipQuantityValue,
  getWipSheetMasterItems,
  type WipAllQuantityField,
  type WipReceivingIssuingSheet,
} from "./wip_receiving_issuing_domain";
import { WipReceivingIssuingPaper } from "./wip_receiving_issuing_paper";

/* ---------------- types ---------------- */

type Props = {
  sheet: WipReceivingIssuingSheet | null;
  /** @deprecated Units are determined per item by the saved WIP layout. */
  unitName?: string;
  print?: boolean;
  onClose: () => void;
  onEdit: (sheet: WipReceivingIssuingSheet) => void;
  onPrint: (sheet: WipReceivingIssuingSheet) => void;
};

type IssueColumn = {
  field: WipAllQuantityField;
  label: string;
};

/* ---------------- labels ---------------- */

const labels = {
  detailTitle: "รายละเอียดเอกสารรับ-จ่าย WIP",
  printTitle: "พรีวิวเอกสาร WIP",
  detailDescription: "แสดงข้อมูลแบบอ่านอย่างเดียว",
  printDescription: "พรีวิวเอกสารก่อนพิมพ์",
  mock: "เอกสารชุดอินทรีย์",
  document: "บันทึกการรับ-จ่าย WIP",
  documentDate: "วันที่เอกสาร",
  documentId: "รหัสเอกสารภายใน",
  count: "จำนวนรายการ WIP",
  prepared: "ผู้จัดทำ",
  checked: "ผู้ตรวจสอบ",
  created: "วันที่บันทึก",
  updated: "อัปเดตล่าสุด",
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
  edit: "แก้ไข",
  preview: "พรีวิวก่อนพิมพ์",
  close: "ปิด",
} as const;

// Match the receiving/issuing form and printable document order.
const issueColumns: readonly IssueColumn[] = [
  { field: "issued_for_production", label: labels.production },
  { field: "issued_as_product", label: labels.product },
  { field: "transfer_kan_1", label: "โอน กาญ 1" },
  { field: "transfer_kan_3", label: "โอน กาญ 3" },
  { field: "transfer_ico", label: "โอน ICO" },
  { field: "transfer_bio", label: "โอน BIO" },
  { field: "other_issues", label: "จ่ายอื่นๆ" },
];

const legacyColumn: IssueColumn = {
  field: "transferred_out",
  label: labels.legacyTransfer,
};

/* ---------------- styles ---------------- */

const headerClass =
  "border border-border bg-muted/40 px-3 py-3 " +
  "text-center align-middle text-xs font-semibold text-foreground whitespace-normal";

const cellClass = "border border-border p-2 align-middle text-sm";
const numberCellClass = `${cellClass} text-right tabular-nums whitespace-normal wrap-anywhere`;

/* ---------------- helpers ---------------- */

function displayText(value: string): string {
  return value.trim() || "-";
}

function displayQuantity(value: string): string {
  const trimmed = value.trim();

  if (!trimmed) {
    return "-";
  }

  const normalized = trimmed.replaceAll(",", "");
  const [whole, fraction] = normalized.split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");

  return fraction === undefined ? grouped : `${grouped}.${fraction}`;
}

/* ---------------- component ---------------- */

export function WipReceivingIssuingDetail({
  sheet,
  print = false,
  onClose,
  onEdit,
  onPrint,
}: Props) {
  const masterItems = sheet ? getWipSheetMasterItems(sheet) : [];
  const showLegacyTransfer = sheet?.rows.some(
    (row) => getWipQuantityValue(row, "transferred_out").trim() !== "",
  ) ?? false;
  const displayedIssueColumns = showLegacyTransfer
    ? [...issueColumns, legacyColumn]
    : issueColumns;

  return (
    <Dialog
      open={sheet !== null}
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
    >
      <DialogContent
        variant={print ? "preview" : "default"}
        className="factory-itech-theme flex max-h-[94dvh] w-[96vw] max-w-none flex-col gap-4 overflow-hidden p-4 sm:max-w-350 sm:p-6"
      >
        <DialogHeader className="shrink-0 pr-8">
          <DialogTitle>{print ? labels.printTitle : labels.detailTitle}</DialogTitle>
          <DialogDescription>
            {print ? labels.printDescription : labels.detailDescription}
            {" · "}
            {labels.mock}
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 min-w-0 flex-1 overflow-auto rounded-lg border border-border bg-muted/20 p-3">
          {sheet &&
            (print ? (
              <div className="min-w-max">
                <WipReceivingIssuingPaper sheet={sheet} />
              </div>
            ) : (
              <div className="min-w-0 space-y-5">
                <section className="rounded-lg border border-border bg-surface p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h2 className="text-base font-semibold">{labels.document}</h2>
                      {sheet.doc_no && (
                        <p className="mt-1 text-sm">เอกสารเลขที่: {sheet.doc_no}</p>
                      )}
                      <p className="mt-1 text-xs text-muted-foreground">
                        {WIP_FORM_CODE}
                      </p>
                    </div>
                    <p className="text-sm font-medium">
                      {labels.documentDate}: {formatWipDate(sheet.document_date) || "-"}
                    </p>
                  </div>

                  <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
                    {[
                      { label: labels.documentId, value: sheet.id },
                      { label: labels.prepared, value: sheet.prepared_by },
                      { label: labels.checked, value: sheet.checked_by },
                      { label: labels.created, value: formatWipDateTime(sheet.created_at) },
                      { label: labels.updated, value: formatWipDateTime(sheet.updated_at) },
                      { label: labels.count, value: String(sheet.rows.length) },
                    ].map((field) => (
                      <div key={field.label} className="min-w-0">
                        <dt className="text-xs text-muted-foreground">{field.label}</dt>
                        <dd className="mt-1 wrap-break-word font-medium">
                          {displayText(field.value)}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </section>

                <section className="min-w-0 rounded-lg border border-border bg-surface p-4">
                  <h3 className="mb-3 font-semibold">{labels.count}</h3>
                  {showLegacyTransfer && (
                    <p className="mb-3 text-xs text-muted-foreground">
                      โอน (เดิม) เป็นยอดที่บันทึกไว้โดยไม่ได้แยกปลายทาง
                      ระบบจะแสดงข้อมูลตามเอกสารเดิม
                    </p>
                  )}
                  <div className="min-w-0 max-w-full rounded-lg border border-border">
                    <Table
                      className={[
                        "w-full table-fixed border-collapse",
                        showLegacyTransfer ? "min-w-[1776px]" : "min-w-[1664px]",
                      ].join(" ")}
                    >
                      <caption className="sr-only">{labels.document}</caption>
                      <colgroup>
                        <col className="w-14" />
                        <col className="w-52" />
                        <col className="w-16" />
                        <col className="w-32" />
                        <col className="w-28" />
                        {displayedIssueColumns.map((column) => (
                          <col key={column.field} className="w-28" />
                        ))}
                        <col className="w-32" />
                        <col className="w-46" />
                      </colgroup>
                      <TableHeader>
                        <TableRow>
                          <TableHead rowSpan={2} scope="col" className={headerClass}>{labels.number}</TableHead>
                          <TableHead rowSpan={2} scope="col" className={headerClass}>{labels.item}</TableHead>
                          <TableHead rowSpan={2} scope="col" className={headerClass}>{labels.unit}</TableHead>
                          <TableHead rowSpan={2} scope="col" className={headerClass}>{labels.opening}</TableHead>
                          <TableHead rowSpan={2} scope="col" className={headerClass}>{labels.received}</TableHead>
                          <TableHead colSpan={displayedIssueColumns.length} className={headerClass}>{labels.issued}</TableHead>
                          <TableHead rowSpan={2} scope="col" className={headerClass}>{labels.closing}</TableHead>
                          <TableHead rowSpan={2} scope="col" className={headerClass}>{labels.remark}</TableHead>
                        </TableRow>
                        <TableRow>
                          {displayedIssueColumns.map((column) => (
                            <TableHead key={column.field} scope="col" className={headerClass}>
                              {column.label}
                            </TableHead>
                          ))}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {masterItems.map((item, index) => {
                          const row = sheet.rows.find((entry) => entry.item_id === item.id);
                          const hasAmounts = row && WIP_ALL_QUANTITY_FIELDS.some(
                            (field) => getWipQuantityValue(row, field).trim() !== "",
                          );
                          const balance = row && hasAmounts
                            ? calculateWipClosingBalance(row)
                            : null;

                          return (
                            <TableRow key={item.id} className="align-middle">
                              <TableCell className={`${cellClass} text-center tabular-nums`}>
                                {index + 1}
                              </TableCell>
                              <TableCell className={`${cellClass} whitespace-normal wrap-break-word`}>
                                {getWipItemDisplayName(item.id, masterItems)}
                              </TableCell>
                              <TableCell className={`${cellClass} text-center`}>
                                {item.unit}
                              </TableCell>
                              <TableCell className={numberCellClass}>
                                {displayQuantity(row?.opening_balance ?? "")}
                              </TableCell>
                              <TableCell className={numberCellClass}>
                                {displayQuantity(row?.received ?? "")}
                              </TableCell>
                              {displayedIssueColumns.map((column) => (
                                <TableCell key={column.field} className={numberCellClass}>
                                  {displayQuantity(row ? getWipQuantityValue(row, column.field) : "")}
                                </TableCell>
                              ))}
                              <TableCell className={`${numberCellClass} font-semibold`}>
                                {displayQuantity(balance ?? "")}
                              </TableCell>
                              <TableCell className={`${cellClass} whitespace-pre-wrap wrap-break-word`}>
                                {displayText(row?.remark ?? "")}
                              </TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  </div>
                </section>
              </div>
            ))}
        </div>

        <DialogFooter className="shrink-0 gap-2">
          {sheet && (
            <>
              <Button type="button" variant="outline" onClick={() => onEdit(sheet)}>
                <Pencil className="size-4" aria-hidden="true" />
                {labels.edit}
              </Button>
              {!print && (
                <Button type="button" onClick={() => onPrint(sheet)}>
                  <Printer className="size-4" aria-hidden="true" />
                  พิมพ์เอกสาร
                </Button>
              )}
            </>
          )}
          <DialogClose asChild>
            <Button type="button" variant="outline">
              <X className="size-4" aria-hidden="true" />
              {labels.close}
            </Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

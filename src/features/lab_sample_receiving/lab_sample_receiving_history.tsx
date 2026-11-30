
// NAN_LAB_ITECH_THEME_V1

"use client";

import { useState } from "react";

import {
  Download,
  FileText,
  Pencil,
  Printer,
  Trash2,
} from "lucide-react";

import { Button } from "@/src/components/ui/button";

import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/src/components/ui/card";



import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/src/components/ui/table";

import { DropdownMenuItem } from "@/src/components/ui/dropdown-menu";
import { RowActionMenu } from "@/src/components/factory/row-action-menu";

import { HistoryFilterBar, Pagination } from "@/src/components/factory/patterns";

import {
  emptyLabFilters,
  filterLabSheets,
  labFilterError,
  paginateLabSheets,
  formatLabDateTime,
  type LabSampleReceivingSheet,
  type LabSampleHistoryFilters,
} from "./lab_sample_receiving_domain";

const headClass = "whitespace-nowrap px-4 py-3";

const cellClass =
  "px-4 py-3 align-top text-sm";

/* ---------------- types ---------------- */

type Props = {
  records: LabSampleReceivingSheet[];

  onEdit: (sheet: LabSampleReceivingSheet) => void;
  onView: (sheet: LabSampleReceivingSheet) => void;
  onPrint: (sheet: LabSampleReceivingSheet) => void;
  onDelete: (sheet: LabSampleReceivingSheet) => void;
};

/* ---------------- helpers ---------------- */

function getUniqueValues(
  sheet: LabSampleReceivingSheet,
  field: "request_no" | "sample_code",
): string[] {
  return [
    ...new Set(
      sheet.rows
        .map((row) => row[field].trim())
        .filter(Boolean),
    ),
  ];
}

function summarizeValues(values: string[]): string {
  if (values.length === 0) {
    return "-";
  }

  if (values.length === 1) {
    return values[0];
  }

  return `${values[0]} (+${values.length - 1})`;
}

function getSampleNames(
  sheet: LabSampleReceivingSheet,
): string {
  const names = sheet.rows
    .map((row) => row.sample_name.trim())
    .filter(Boolean);

  return names.length > 0
    ? names.join(", ")
    : "-";
}

/* ---------------- component ---------------- */

export function LabSampleReceivingHistory({
  records,
  onEdit,
  onView,
  onPrint,
  onDelete,
}: Props) {
  const [filters, setFilters] =
    useState<LabSampleHistoryFilters>(() => ({
      ...emptyLabFilters,
    }));

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const filterError = labFilterError(filters);

  const filteredRecords = filterError
    ? []
    : filterLabSheets(records, filters);

  const paginated = paginateLabSheets(
    filteredRecords,
    page,
    pageSize,
  );

  const activeFilter = Boolean(
    filters.search ||
    filters.from ||
    filters.to,
  );

  function updateFilter<K extends keyof LabSampleHistoryFilters>(
    key: K,
    value: LabSampleHistoryFilters[K],
  ) {
    setFilters((previous) => ({
      ...previous,
      [key]: value,
    }));

    setPage(1);
  }

  return (
    <Card className="min-w-0 gap-0 rounded-xl border bg-card py-0 shadow-sm">
      <CardHeader className="border-b px-4 py-3 [.border-b]:pb-3">
        <CardTitle className="text-base font-semibold">
          <h2>ข้อมูลที่บันทึก</h2>
        </CardTitle>
      </CardHeader>

      <CardContent className="min-w-0 space-y-3 p-4">
        {/* Search and Filters */}

        <HistoryFilterBar
          search={filters.search}
          from={filters.from}
          to={filters.to}
          pageSize={pageSize}
          searchPlaceholder="ค้นหา (เลขที่คำขอ/ชื่อ/รหัสตัวอย่าง)"
          dateError={filterError || undefined}
          onSearchChange={(value) => updateFilter("search", value)}
          onFromChange={(value) => updateFilter("from", value)}
          onToChange={(value) => updateFilter("to", value)}
          onPageSizeChange={(value) => { setPageSize(value); setPage(1); }}
        />

        {filterError && (
          <p role="alert" className="text-sm text-danger">
            {filterError}
          </p>
        )}

        {/* History Table */}

        <Table
          className="min-w-225 table-fixed text-foreground"
          containerProps={{
            className: "rounded-lg border",
            role: "region",
            "aria-label":
              "ตารางประวัติแบบบันทึกรับตัวอย่าง เลื่อนแนวนอนเพื่อดูข้อมูล",
            tabIndex: 0,
          }}
        >
          <TableHeader variant="history">
            <TableRow className="border-0">
              <TableHead className={`${headClass} w-[18%]`}>
                เลขที่คำขอ
              </TableHead>

              <TableHead className={`${headClass} w-[13%]`}>
                วันที่บันทึก
              </TableHead>

              <TableHead className={`${headClass} w-[13%] text-center`}>
                จำนวนตัวอย่าง
              </TableHead>

              <TableHead className={`${headClass} w-[19%]`}>
                ชื่อตัวอย่าง
              </TableHead>

              <TableHead className={`${headClass} w-[13%]`}>
                รหัสตัวอย่าง
              </TableHead>

              <TableHead className={`${headClass} w-[12%]`}>
                อัปเดตล่าสุด
              </TableHead>

              <TableHead className={`${headClass} w-[12%] text-center`}>
                จัดการ
              </TableHead>
            </TableRow>
          </TableHeader>

          <TableBody>
            {paginated.items.map((sheet) => {
              const requestNumbers = getUniqueValues(
                sheet,
                "request_no",
              );

              const sampleCodes = getUniqueValues(
                sheet,
                "sample_code",
              );

              const sampleNames = getSampleNames(sheet);

              return (
                <TableRow
                  key={sheet.id}
                  className="border-border/60 hover:bg-muted/40"
                >
                  {/* Request Number */}

                  <TableCell className={cellClass}>
                    <Button
                      type="button"
                      variant="link"
                      onClick={() => onView(sheet)}
                      className="block h-auto w-full overflow-hidden text-ellipsis whitespace-nowrap p-0 text-left font-medium text-foreground"
                      title={requestNumbers.join(", ")}
                    >
                      {summarizeValues(requestNumbers)}
                    </Button>

                    <p
                      className="truncate text-xs text-muted-foreground"
                      title={sheet.id}
                    >
                      ID: {sheet.id}
                    </p>
                  </TableCell>

                  {/* Created Date */}

                  <TableCell className={cellClass}>
                    <span className="whitespace-nowrap">
                      {formatLabDateTime(sheet.created_at)}
                    </span>
                  </TableCell>

                  {/* Sample Count */}

                  <TableCell className={`${cellClass} text-center`}>
                    <span className="font-medium tabular-nums">
                      {sheet.rows.length}
                    </span>
                  </TableCell>

                  {/* Sample Name */}

                  <TableCell className={cellClass}>
                    <p
                      className="truncate font-medium"
                      title={sampleNames}
                    >
                      {sampleNames}
                    </p>
                  </TableCell>

                  {/* Sample Code */}

                  <TableCell className={cellClass}>
                    <p
                      className="truncate font-medium"
                      title={sampleCodes.join(", ")}
                    >
                      {summarizeValues(sampleCodes)}
                    </p>
                  </TableCell>

                  {/* Updated Date */}

                  <TableCell className={cellClass}>
                    <span className="whitespace-nowrap">
                      {formatLabDateTime(sheet.updated_at)}
                    </span>
                  </TableCell>

                  {/* Actions */}

                  <TableCell className={`${cellClass} text-center`}>
                    <RowActionMenu appearance="itech" label={`จัดการ ${summarizeValues(requestNumbers)}`}>
                        <DropdownMenuItem
                                                    onSelect={() => onView(sheet)}
                        >
                          <FileText
                            aria-hidden="true"
                            className="text-current"
                          />
                          ดูรายงาน
                        </DropdownMenuItem>

                        <DropdownMenuItem
                                                    onSelect={() => onPrint(sheet)}
                        >
                          <Printer
                            aria-hidden="true"
                            className="text-current"
                          />
                          พิมพ์เอกสาร
                        </DropdownMenuItem>

                        <DropdownMenuItem
                                                    onSelect={() => onEdit(sheet)}
                        >
                          <Pencil
                            aria-hidden="true"
                            className="text-current"
                          />
                          แก้ไข
                        </DropdownMenuItem>

                        <DropdownMenuItem
                                                    disabled
                          title="ยังไม่เปิดใช้งานการนำออก Excel"
                        >
                          <Download
                            aria-hidden="true"
                            className="text-current"
                          />
                          นำออก Excel
                        </DropdownMenuItem>

                        <DropdownMenuItem
                          variant="destructive"
                                                    onSelect={() => onDelete(sheet)}
                        >
                          <Trash2 aria-hidden="true" />
                          ลบเอกสาร
                        </DropdownMenuItem>
                      </RowActionMenu>
                  </TableCell>
                </TableRow>
              );
            })}

            {!paginated.items.length && (
              <TableRow>
                <TableCell
                  colSpan={7}
                  className="py-12 text-center text-sm text-muted-foreground"
                >
                  {filterError
                    ? "กรุณาตรวจสอบช่วงวันที่"
                    : records.length
                      ? "ไม่พบข้อมูลตามตัวกรอง"
                      : "ยังไม่มีข้อมูลในประวัติ"}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>

        <Pagination
          variant="history"
          page={paginated.page}
          pageSize={pageSize}
          total={filteredRecords.length}
          onChange={setPage}
          summary={<>ทั้งหมด{" "}
            <strong>{filteredRecords.length}</strong>{" "}
            รายการ

            {activeFilter && (
              <span className="ml-1 text-muted-foreground">
                (จาก {records.length})
              </span>
            )}</>}
        />
      </CardContent>
    </Card>
  );
}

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
  emptyQcWeightFilters,
  filterQcWeightDocuments,
  formatQcWeightDate,
  paginateQcWeightDocuments,
  qcWeightFilterError,
  type QcProductWeightCheckDocument,
  type QcWeightHistoryFilters,
} from "./qc_product_weight_check_domain";

const headClass = "whitespace-nowrap px-4 py-3";

const cellClass =
  "px-4 py-3 align-top text-sm";

/* ---------------- types ---------------- */

type Props = {
  records: QcProductWeightCheckDocument[];

  onEdit: (
    document: QcProductWeightCheckDocument,
  ) => void;

  onView: (
    document: QcProductWeightCheckDocument,
  ) => void;

  onPrint: (
    document: QcProductWeightCheckDocument,
  ) => void;

  onDelete: (
    document: QcProductWeightCheckDocument,
  ) => void;
};

/* ---------------- helpers ---------------- */

function getResultCounts(
  document: QcProductWeightCheckDocument,
) {
  return {
    passed: document.rows.filter(
      (row) => row.result === "PASS",
    ).length,

    failed: document.rows.filter(
      (row) => row.result === "FAIL",
    ).length,

    pending: document.rows.filter(
      (row) => row.result === "",
    ).length,
  };
}

function formatUpdatedAt(value: string): string {
  if (
    !value ||
    !Number.isFinite(Date.parse(value))
  ) {
    return "-";
  }

  return new Intl.DateTimeFormat("th-TH", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Bangkok",
    hourCycle: "h23",
  }).format(new Date(value));
}

/* ---------------- component ---------------- */

export function QcProductWeightCheckHistory({
  records,
  onEdit,
  onView,
  onPrint,
  onDelete,
}: Props) {
  /* ---------------- filter state ---------------- */

  const [filters, setFilters] =
    useState<QcWeightHistoryFilters>(() => ({
      ...emptyQcWeightFilters,
    }));

  /* ---------------- pagination ---------------- */

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  /* ---------------- derived data ---------------- */

  const filterError =
    qcWeightFilterError(filters);

  const filteredRecords = filterError
    ? []
    : filterQcWeightDocuments(records, filters);

  const paginated =
    paginateQcWeightDocuments(
      filteredRecords,
      page,
      pageSize,
    );

  const activeFilter = Boolean(
    filters.search ||
    filters.from ||
    filters.to,
  );

  /* ---------------- live search ---------------- */

  function updateFilter<
    K extends keyof QcWeightHistoryFilters,
  >(
    key: K,
    value: QcWeightHistoryFilters[K],
  ) {
    setFilters((previous) => ({
      ...previous,
      [key]: value,
    }));

    setPage(1);
  }

  /* ---------------- render ---------------- */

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
          pageSizeOptions={[5, 10, 20, 50]}
          searchPlaceholder="ค้นหา (เลขที่เอกสาร/ผลิตภัณฑ์/หมายเลขบ็อกซ์)"
          dateError={filterError || undefined}
          onSearchChange={(value) => updateFilter("search", value)}
          onFromChange={(value) => updateFilter("from", value)}
          onToChange={(value) => updateFilter("to", value)}
          onPageSizeChange={(value) => { setPageSize(value); setPage(1); }}
        />

        {/* Filter Error */}

        {filterError && (
          <p
            id="qc-weight-history-filter-error"
            role="alert"
            className="text-sm text-danger"
          >
            {filterError}
          </p>
        )}

        {/* History Table */}

        <Table
          className="min-w-275 table-fixed text-foreground"
          containerProps={{
            className: "rounded-lg border",
            role: "region",
            "aria-label":
              "ตารางประวัติการตรวจเช็คน้ำหนักผลิตภัณฑ์ เลื่อนแนวนอนเพื่อดูข้อมูล",
            tabIndex: 0,
          }}
        >
          <TableHeader variant="history">
            <TableRow className="border-0">
              <TableHead className={`${headClass} w-[14%]`}>
                เลขที่เอกสาร
              </TableHead>

              <TableHead className={`${headClass} w-[12%]`}>
                วันที่เอกสาร
              </TableHead>

              <TableHead className={`${headClass} w-[17%]`}>
                ชื่อผลิตภัณฑ์
              </TableHead>

              <TableHead className={`${headClass} w-[11%]`}>
                หมายเลขบ็อกซ์
              </TableHead>

              <TableHead className={`${headClass} w-[11%] text-center`}>
                จำนวนรอบตรวจ
              </TableHead>

              <TableHead className={`${headClass} w-[13%]`}>
                ผลการตรวจสอบ
              </TableHead>

              <TableHead className={`${headClass} w-[12%]`}>
                แก้ไขล่าสุด
              </TableHead>

              <TableHead className={`${headClass} w-[10%] text-center`}>
                จัดการ
              </TableHead>
            </TableRow>
          </TableHeader>

          <TableBody>
            {paginated.items.map((document) => {
              const counts =
                getResultCounts(document);

              return (
                <TableRow
                  key={document.id}
                  className="border-border/60 hover:bg-muted/40"
                >
                  {/* Document Number */}

                  <TableCell className={cellClass}>
                    <Button
                      type="button"
                      variant="link"
                      onClick={() => onView(document)}
                      className="block h-auto w-full overflow-hidden text-ellipsis whitespace-nowrap p-0 text-left font-medium text-foreground"
                      title={document.doc_no}
                    >
                      {document.doc_no || "-"}
                    </Button>
                  </TableCell>

                  {/* Document Date */}

                  <TableCell className={cellClass}>
                    <span className="whitespace-nowrap">
                      {formatQcWeightDate(
                        document.doc_date,
                      ) || "-"}
                    </span>
                  </TableCell>

                  {/* Product Name */}

                  <TableCell className={cellClass}>
                    <p
                      className="truncate font-medium"
                      title={document.product_name}
                    >
                      {document.product_name || "-"}
                    </p>
                  </TableCell>

                  {/* Box Number */}

                  <TableCell className={cellClass}>
                    <p
                      className="truncate"
                      title={document.lot_no}
                    >
                      {document.lot_no || "-"}
                    </p>
                  </TableCell>

                  {/* Check Count */}

                  <TableCell className={`${cellClass} text-center`}>
                    <span className="font-medium tabular-nums">
                      {document.rows.length}
                    </span>
                  </TableCell>

                  {/* Check Results */}

                  <TableCell className={cellClass}>
                    <div className="flex min-w-0 flex-col gap-1 text-xs">
                      <span className="text-success">
                        ผ่าน {counts.passed} รอบ
                      </span>

                      <span className="text-danger">
                        ไม่ผ่าน {counts.failed} รอบ
                      </span>

                      <span className="text-muted-foreground">
                        ยังไม่ระบุ {counts.pending} รอบ
                      </span>
                    </div>
                  </TableCell>

                  {/* Updated Date */}

                  <TableCell className={cellClass}>
                    <span className="whitespace-normal wrap-break-word">
                      {formatUpdatedAt(
                        document.updated_at,
                      )}
                    </span>
                  </TableCell>


                  {/* Actions */}

                  <TableCell className={`${cellClass} text-center`}>
                    <RowActionMenu appearance="itech" label={`จัดการ ${document.doc_no}`}>
                        <DropdownMenuItem
                                                    onSelect={() => onView(document)}
                        >
                          <FileText
                            aria-hidden="true"
                            className="text-current"
                          />
                          ดูรายงาน
                        </DropdownMenuItem>

                        <DropdownMenuItem
                                                    onSelect={() => onPrint(document)}
                        >
                          <Printer
                            aria-hidden="true"
                            className="text-current"
                          />
                          พิมพ์เอกสาร
                        </DropdownMenuItem>

                        <DropdownMenuItem
                                                    onSelect={() => onEdit(document)}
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
                          onSelect={() => onDelete(document)}
                        >
                          <Trash2 aria-hidden="true" />
                          ลบเอกสาร
                        </DropdownMenuItem>
                      </RowActionMenu>
                  </TableCell>
                </TableRow>
              );
            })}

            {/* Empty State */}

            {!paginated.items.length && (
              <TableRow>
                <TableCell
                  colSpan={8}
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

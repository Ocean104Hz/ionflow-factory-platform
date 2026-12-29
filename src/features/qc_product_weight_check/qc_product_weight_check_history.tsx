"use client";
import { DocumentHistoryActions } from "@/src/components/factory/row-action-menu";

import { useState } from "react";



import { Button } from "@/src/components/ui/button";










import { FactoryDataTable, HistoryFilterBar, Pagination } from "@/src/components/factory/patterns";

import {
  emptyQcWeightFilters,
  filterQcWeightDocuments,
  formatQcWeightDate,
  paginateQcWeightDocuments,
  qcWeightFilterError,
  type QcProductWeightCheckDocument,
  type QcWeightHistoryFilters,
} from "./qc_product_weight_check_domain";
import { qcProductWeightCheckExport } from "./qc_product_weight_check_export";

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
    <div className="factory-itech-theme min-w-0 space-y-4">
        <HistoryFilterBar
          title="ประวัติการตรวจเช็คน้ำหนักผลิตภัณฑ์"
          filteredCount={filteredRecords.length}
          totalCount={records.length}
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
        <FactoryDataTable variant="history"
          selection={{ ...qcProductWeightCheckExport, allRows: filteredRecords }} rows={paginated.items} rowKey={(document) => document.id} minWidth={1100} emptyMessage={filterError
                    ? "กรุณาตรวจสอบช่วงวันที่"
                    : records.length
                      ? "ไม่พบข้อมูลตามตัวกรอง"
                      : "ยังไม่มีข้อมูลในประวัติ"} columns={[
{ key: "doc_no", label: "เลขที่เอกสาร", width: 154, textOverflow: "wrap", render: (document) => (<><Button
                      type="button"
                      variant="link"
                      onClick={() => onView(document)}
                      className="block h-auto w-full overflow-hidden text-ellipsis whitespace-nowrap p-0 text-left font-medium text-foreground"
                      title={document.doc_no}
                    >
                      {document.doc_no || "-"}
                    </Button></>) },
{ key: "doc_date", label: "วันที่เอกสาร", width: 132, textOverflow: "wrap", render: (document) => (<><span className="whitespace-nowrap">
                      {formatQcWeightDate(
                        document.doc_date,
                      ) || "-"}
                    </span></>) },
{ key: "product_name", label: "ชื่อผลิตภัณฑ์", width: 187, textOverflow: "wrap", render: (document) => (<><p
                      className="truncate font-medium"
                      title={document.product_name}
                    >
                      {document.product_name || "-"}
                    </p></>) },
{ key: "lot_no", label: "หมายเลขบ็อกซ์", width: 121, textOverflow: "wrap", render: (document) => (<><p
                      className="truncate"
                      title={document.lot_no}
                    >
                      {document.lot_no || "-"}
                    </p></>) },
{ key: "round_count", label: "จำนวนรอบตรวจ", width: 121, textOverflow: "wrap", render: (document) => (<><span className="font-medium tabular-nums">
                      {document.rows.length}
                    </span></>) },
{ key: "results", label: "ผลการตรวจสอบ", width: 143, textOverflow: "wrap", render: (document) => { const counts =
                getResultCounts(document);
return (<><div className="flex min-w-0 flex-col gap-1 text-xs">
                      <span className="text-success">
                        ผ่าน {counts.passed} รอบ
                      </span>

                      <span className="text-danger">
                        ไม่ผ่าน {counts.failed} รอบ
                      </span>

                      <span className="text-muted-foreground">
                        ยังไม่ระบุ {counts.pending} รอบ
                      </span>
                    </div></>); } },
{ key: "updated_at", label: "แก้ไขล่าสุด", width: 132, textOverflow: "wrap", render: (document) => (<><span className="whitespace-normal wrap-break-word">
                      {formatUpdatedAt(
                        document.updated_at,
                      )}
                    </span></>) },
{ key: "actions", label: "จัดการ", width: 140, textOverflow: "wrap", render: (document) => (<><DocumentHistoryActions label={`จัดการ ${document.doc_no}`} onView={() => onView(document)} onPrint={() => onPrint(document)} onEdit={() => onEdit(document)} onDelete={() => onDelete(document)} /></>) }
]} pagination={<Pagination
          page={paginated.page}
          pageSize={pageSize}
          total={filteredRecords.length}
          onChange={setPage} />} />
    </div>
  );
}

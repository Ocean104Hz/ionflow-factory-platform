
// NAN_LAB_ITECH_THEME_V1

"use client";
import { DocumentHistoryActions } from "@/src/components/factory/row-action-menu";

import { useState } from "react";



import { Button } from "@/src/components/ui/button";










import { FactoryDataTable, HistoryFilterBar, Pagination } from "@/src/components/factory/patterns";

import {
  emptyLabFilters,
  filterLabSheets,
  labFilterError,
  paginateLabSheets,
  formatLabDate,
  formatLabDateTime,
  type LabSampleReceivingSheet,
  type LabSampleHistoryFilters,
} from "./lab_sample_receiving_domain";
import { labSampleReceivingExport } from "./lab_sample_receiving_export";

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
    <div className="factory-itech-theme min-w-0 space-y-4">
        <HistoryFilterBar
          title="ประวัติแบบบันทึกรับตัวอย่าง"
          filteredCount={filteredRecords.length}
          totalCount={records.length}
          search={filters.search}
          from={filters.from}
          to={filters.to}
          pageSize={pageSize}
          searchPlaceholder="ค้นหา (เลขที่เอกสาร/เลขที่คำขอ/ชื่อ/รหัสตัวอย่าง)"
          dateError={filterError || undefined}
          onSearchChange={(value) => updateFilter("search", value)}
          onFromChange={(value) => updateFilter("from", value)}
          onToChange={(value) => updateFilter("to", value)}
          onPageSizeChange={(value) => { setPageSize(value); setPage(1); }}
        />
        <FactoryDataTable variant="history"
          selection={{ ...labSampleReceivingExport, allRows: filteredRecords }} rows={paginated.items} rowKey={(sheet) => sheet.id} minWidth={1080} emptyMessage={filterError
                    ? "กรุณาตรวจสอบช่วงวันที่"
                    : records.length
                      ? "ไม่พบข้อมูลตามตัวกรอง"
                      : "ยังไม่มีข้อมูลในประวัติ"} columns={[
{ key: "doc_no", label: "เลขที่เอกสาร", width: 140, textOverflow: "wrap", render: (sheet) => (<Button
                      type="button"
                      variant="link"
                      onClick={() => onView(sheet)}
                      className="block h-auto w-full overflow-hidden text-ellipsis whitespace-nowrap p-0 text-left font-medium text-foreground"
                      title={sheet.doc_no}
                    >
                      {sheet.doc_no || "-"}
                    </Button>) },
{ key: "doc_date", label: "วันที่เอกสาร", width: 117, textOverflow: "wrap", render: (sheet) => (<span className="whitespace-nowrap">{formatLabDate(sheet.doc_date ?? "") || "-"}</span>) },
{ key: "request_no", label: "เลขที่คำขอ", width: 140, textOverflow: "wrap", render: (sheet) => { const requestNumbers = getUniqueValues(
                sheet,
                "request_no",
              );
return (<p className="truncate" title={requestNumbers.join(", ")}>{summarizeValues(requestNumbers)}</p>); } },
{ key: "created_at", label: "วันที่บันทึก", width: 117, textOverflow: "wrap", render: (sheet) => (<><span className="whitespace-nowrap">
                      {formatLabDateTime(sheet.created_at)}
                    </span></>) },
{ key: "sample_count", label: "จำนวนตัวอย่าง", width: 117, textOverflow: "wrap", render: (sheet) => (<><span className="font-medium tabular-nums">
                      {sheet.rows.length}
                    </span></>) },
{ key: "sample_name", label: "ชื่อตัวอย่าง", width: 171, textOverflow: "wrap", render: (sheet) => { const sampleNames = getSampleNames(sheet);
return (<><p
                      className="truncate font-medium"
                      title={sampleNames}
                    >
                      {sampleNames}
                    </p></>); } },
{ key: "sample_code", label: "รหัสตัวอย่าง", width: 117, textOverflow: "wrap", render: (sheet) => { const sampleCodes = getUniqueValues(
                sheet,
                "sample_code",
              );
return (<><p
                      className="truncate font-medium"
                      title={sampleCodes.join(", ")}
                    >
                      {summarizeValues(sampleCodes)}
                    </p></>); } },
{ key: "updated_at", label: "อัปเดตล่าสุด", width: 108, textOverflow: "wrap", render: (sheet) => (<><span className="whitespace-nowrap">
                      {formatLabDateTime(sheet.updated_at)}
                    </span></>) },
{ key: "actions", label: "จัดการ", width: 140, textOverflow: "wrap", render: (sheet) => (<DocumentHistoryActions label={`จัดการ ${sheet.doc_no || summarizeValues(getUniqueValues(sheet, "request_no"))}`} onView={() => onView(sheet)} onPrint={() => onPrint(sheet)} onEdit={() => onEdit(sheet)} onDelete={() => onDelete(sheet)} />) }
]} pagination={<Pagination
          page={paginated.page}
          pageSize={pageSize}
          total={filteredRecords.length}
          onChange={setPage} />} />
    </div>
  );
}

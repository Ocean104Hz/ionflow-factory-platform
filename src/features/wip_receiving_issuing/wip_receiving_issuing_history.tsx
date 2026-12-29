"use client";

import { DocumentHistoryActions } from "@/src/components/factory/row-action-menu";
import { useState } from "react";

import {
  Search,
} from "lucide-react";

import { Button } from "@/src/components/ui/button";
import { Input } from "@/src/components/ui/input";
import { Label } from "@/src/components/ui/label";

import {
  FactoryDataTable,
  Pagination,
  SectionCard,
  SelectField,
} from "@/src/components/factory/patterns";
import { ThaiDateInput } from "@/src/components/ui/thai-date-input";

import {
  emptyWipFilters,
  filterWipSheets,
  formatWipDate,
  formatWipDateTime,
  paginateWipSheets,
  wipFilterError,
  type WipHistoryFilters,
  type WipReceivingIssuingSheet,
} from "./wip_receiving_issuing_domain";
import { wipReceivingIssuingExport } from "./wip_receiving_issuing_export";

/* ---------------- types ---------------- */

type Props = {
  records: WipReceivingIssuingSheet[];
  onEdit: (sheet: WipReceivingIssuingSheet) => void;
  onView: (sheet: WipReceivingIssuingSheet) => void;
  onPrint: (sheet: WipReceivingIssuingSheet) => void;
  onDelete: (sheet: WipReceivingIssuingSheet) => void;
};

/* ---------------- helpers ---------------- */

function displayText(value: string): string {
  return value.trim() || "-";
}

/* ---------------- component ---------------- */

export function WipReceivingIssuingHistory({
  records,
  onEdit,
  onView,
  onPrint,
  onDelete,
}: Props) {
  /* ---------------- filter state ---------------- */

  const [draftFilters, setDraftFilters] =
    useState<WipHistoryFilters>(() => ({ ...emptyWipFilters }));

  const [filters, setFilters] =
    useState<WipHistoryFilters>(() => ({ ...emptyWipFilters }));

  const [filterError, setFilterError] = useState("");

  /* ---------------- pagination state ---------------- */

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  /* ---------------- derived data ---------------- */

  const filteredRecords = filterWipSheets(records, filters);
  const paginated = paginateWipSheets(filteredRecords, page, pageSize);

  /* ---------------- filter actions ---------------- */

  function handleSearch() {
    const error = wipFilterError(draftFilters);
    setFilterError(error);

    if (error) {
      return;
    }

    setFilters({ ...draftFilters });
    setPage(1);
  }

  function handleResetFilters() {
    setDraftFilters({ ...emptyWipFilters });
    setFilters({ ...emptyWipFilters });
    setFilterError("");
    setPage(1);
  }

  /* ---------------- render ---------------- */

  return (
    <div className="min-w-0 space-y-4">
      {/* Search and Filters */}
      <SectionCard
        title="ประวัติแบบบันทึกการรับ-จ่าย WIP"
        subtitle={`พบ ${filteredRecords.length} จาก ${records.length} เอกสาร`}
      >
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            handleSearch();
          }}
        >
          <div className="grid items-end gap-4 sm:grid-cols-2 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)_minmax(0,1fr)_auto]">
            {/* Search */}
            <div className="grid min-w-0 content-start gap-2">
              <Label htmlFor="wip-history-search">ค้นหา</Label>
              <Input
                id="wip-history-search"
                value={draftFilters.search}
                onChange={(event) =>
                  setDraftFilters((current) => ({
                    ...current,
                    search: event.currentTarget.value,
                  }))
                }
                placeholder="รหัสเอกสาร / ชื่อ WIP / ผู้จัดทำ / หมายเหตุ"
              />
            </div>
            {/* From Date */}
            <div className="grid min-w-0 content-start gap-2">
              <Label htmlFor="wip-history-from">
                จากวันที่เอกสาร
              </Label>
              <ThaiDateInput
                id="wip-history-from"
                type="date"
                value={draftFilters.from}
                aria-invalid={Boolean(filterError)}
                aria-describedby={
                  filterError ? "wip-history-filter-error" : undefined
                }
                onValueChange={(value) =>
                  setDraftFilters((current) => ({
                    ...current,
                    from: value,
                  }))
                }
              />
            </div>

            {/* To Date */}
            <div className="grid min-w-0 content-start gap-2">
              <Label htmlFor="wip-history-to">
                ถึงวันที่เอกสาร
              </Label>
              <ThaiDateInput
                id="wip-history-to"
                type="date"
                value={draftFilters.to}
                aria-invalid={Boolean(filterError)}
                aria-describedby={
                  filterError ? "wip-history-filter-error" : undefined
                }
                onValueChange={(value) =>
                  setDraftFilters((current) => ({
                    ...current,
                    to: value,
                  }))
                }
              />
            </div>

            {/* Actions */}
            <div className="flex flex-wrap items-end gap-2 xl:flex-nowrap xl:justify-end">
              <Button type="submit" className="factory-itech-button-primary">
                <Search className="size-4" aria-hidden="true" />
                ค้นหา
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={handleResetFilters}
              >
                ล้างตัวกรอง
              </Button>
            </div>
          </div>

          {filterError && (
            <p
              id="wip-history-filter-error"
              role="alert"
              className="text-sm text-danger"
            >
              {filterError}
            </p>
          )}
        </form>
      </SectionCard>

      {/* Page Size */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="text-sm text-muted-foreground">
          ทั้งหมด{" "}
          <span className="font-semibold text-foreground">
            {filteredRecords.length}
          </span>{" "}
          เอกสาร
        </div>

        <div className="w-40">
          <SelectField
            label="แสดงต่อหน้า"
            value={String(pageSize)}
            onChange={(value) => {
              setPageSize(Number(value));
              setPage(1);
            }}
            options={[5, 10, 20, 50, 100].map((number) => ({
              value: String(number),
              label: `${number} รายการ`,
            }))}
          />
        </div>
      </div>

      {/* History Table */}
      <FactoryDataTable variant="history"
        selection={{ ...wipReceivingIssuingExport, allRows: filteredRecords }}
        rows={paginated.items}
        rowKey={(sheet) => sheet.id}
        minWidth={1080}
        columns={[
          {
            key: "doc_no",
            label: "เลขที่เอกสาร",
            render: (sheet) => (
              <Button
                type="button"
                variant="link"
                className="h-auto max-w-full justify-start whitespace-normal break-all p-0 text-left"
                title={sheet.doc_no || sheet.id}
                onClick={() => onView(sheet)}
                aria-label={`ดูเอกสาร ${sheet.doc_no || `WIP วันที่ ${formatWipDate(sheet.document_date)}`}`}
              >
                {sheet.doc_no || "-"}
              </Button>
            ),
          },
          {
            key: "document_date",
            label: "วันที่เอกสาร",
            render: (sheet) => (
              <span className="whitespace-nowrap">
                {formatWipDate(sheet.document_date) || "-"}
              </span>
            ),
          },
          {
            key: "wip_count",
            label: "จำนวนรายการ WIP",
            numeric: true,
            render: (sheet) => (
              <span className="font-medium tabular-nums">
                {sheet.rows.length}
              </span>
            ),
          },
          {
            key: "prepared_by",
            label: "ผู้จัดทำ",
            render: (sheet) => (
              <span className="block max-w-40 whitespace-normal wrap-break-word">
                {displayText(sheet.prepared_by)}
              </span>
            ),
          },
          {
            key: "checked_by",
            label: "ผู้ตรวจสอบ",
            render: (sheet) => (
              <span className="block max-w-40 whitespace-normal wrap-break-word">
                {displayText(sheet.checked_by)}
              </span>
            ),
          },
          {
            key: "updated_at",
            label: "อัปเดตล่าสุด",
            render: (sheet) => (
              <span className="whitespace-nowrap">
                {formatWipDateTime(sheet.updated_at)}
              </span>
            ),
          },
          {
            key: "actions",
            label: "จัดการ",
            render: (sheet) => (
              <DocumentHistoryActions onView={() => onView(sheet)} onPrint={() => onPrint(sheet)} onEdit={() => onEdit(sheet)} onDelete={() => onDelete(sheet)} />
            ),
          },
        ]}
        pagination={
          <Pagination
            variant="history"
            page={paginated.page}
            pageSize={pageSize}
            total={filteredRecords.length}
            onChange={setPage}
          />
        }
      />
    </div>
  );
}

"use client";
import { DocumentHistoryActions } from "@/src/components/factory/row-action-menu";
import { SlidersHorizontal } from "lucide-react";

import { useRef, useState } from "react";



import { Button } from "@/src/components/ui/button";

import { FactoryDataTable, HistoryFilterBar, Pagination } from "@/src/components/factory/patterns";

import { Label } from "@/src/components/ui/label";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/src/components/ui/select";





import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/src/components/ui/popover";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/src/components/ui/alert-dialog";

import { formatThaiDate } from "@/src/lib/date/thai-date";

import {
  ncDecisions,
  type NCDecision,
  type NCFilters,
  type NCReport,
} from "./nc-report-types";

import {
  emptyNCFilters,
  filterNC,
  paginateNC,
  ncFilterError,
  validNCDate,
} from "./nc-report-mock-helpers";

const decisionStyles: Record<NCDecision, string> = {
  accept_concession:
    "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-700 dark:bg-emerald-950 dark:text-emerald-200",
  rework:
    "border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-700 dark:bg-sky-950 dark:text-sky-200",
  return_back:
    "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-200",
  reproduce:
    "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-200",
  scrap:
    "border-red-200 bg-red-50 text-red-800 dark:border-red-700 dark:bg-red-950 dark:text-red-200",
};

export function NCReportHistory({
  records,
  readOnly = false,
  onView,
  onEdit,
  onPrint,
  onDelete,
}: {
  records: NCReport[];
  readOnly?: boolean;
  onView: (r: NCReport) => void;
  onEdit: (r: NCReport) => void;
  onPrint: (r: NCReport) => void;
  onDelete: (r: NCReport) => void;
}) {
  const [filters, setFilters] = useState<NCFilters>({
    ...emptyNCFilters,
  });

  const [page, setPage] = useState(1);
  const [size, setSize] = useState(10);
  const [filterReset, setFilterReset] = useState(0);

  const [deleteTarget, setDeleteTarget] =
    useState<NCReport | null>(null);

  const searchRef = useRef<HTMLDivElement>(null);

  const deleteTrigger =
    useRef<HTMLButtonElement | null>(null);

  const manageTriggers = useRef(
    new Map<string, HTMLButtonElement>(),
  );

  const rows = filterNC(records, filters);
  const paged = paginateNC(rows, page, size);
  const filterError = ncFilterError(filters);


  const activeFilter =
    filters.search !== "" ||
    filters.from !== "" ||
    filters.to !== "" ||
    filters.department !== "all";

  const departments = Array.from(
    new Set(
      records
        .map((r) => r.department)
        .filter((v) => v.trim() && v !== "all"),
    ),
  );

  if (
    filters.department !== "all" &&
    !departments.includes(filters.department)
  ) {
    departments.push(filters.department);
  }

  function updateFilter<K extends keyof NCFilters>(
    key: K,
    value: NCFilters[K],
  ) {
    setFilters((previous) => ({
      ...previous,
      [key]: value,
    }));

    setPage(1);
  }

  function clearFilters() {
    setFilters({ ...emptyNCFilters });
    setPage(1);
  }

  return (
    <div className="factory-itech-theme min-w-0 space-y-4">
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Popover>
          <PopoverTrigger asChild>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="rounded-lg"
              aria-label="ตัวกรองเพิ่มเติม"
            >
              <SlidersHorizontal aria-hidden="true" />
              ตัวกรองเพิ่มเติม
              {filters.department !== "all" ? " (1)" : ""}
            </Button>
          </PopoverTrigger>

          <PopoverContent
            align="end"
            className="w-72 max-w-[calc(100vw-32px)] space-y-3"
          >
            <div className="space-y-2">
              <Label htmlFor="nc-filter-department">
                กรองแผนก
              </Label>

              <Select
                value={filters.department}
                onValueChange={(v) =>
                  updateFilter("department", v)
                }
              >
                <SelectTrigger
                  id="nc-filter-department"
                  className="w-full"
                >
                  <SelectValue />
                </SelectTrigger>

                <SelectContent>
                  <SelectItem value="all">
                    ทุกแผนก
                  </SelectItem>

                  {departments.map((v) => (
                    <SelectItem key={v} value={v}>
                      {v}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <Button
              type="button"
              variant="outline"
              className="w-full"
              onClick={() => { clearFilters(); setFilterReset((v) => v + 1); }}
              disabled={!activeFilter}
            >
              ล้างตัวกรอง
            </Button>
          </PopoverContent>
        </Popover>
      </div>
      <div ref={searchRef}>
        <HistoryFilterBar
          key={filterReset}
          title="ประวัติใบ NC"
          filteredCount={rows.length}
          totalCount={records.length}
          search={filters.search}
          from={filters.from}
          to={filters.to}
          pageSize={size}
          pageSizeOptions={[5, 10, 20, 50, 100]}
          searchPlaceholder="ค้นหาเลขที่เอกสาร / ชื่อสินค้า / แผนก / ผู้พบ..."
          dateError={filterError || undefined}
          onSearchChange={(value) => updateFilter("search", value)}
          onFromChange={(value) => updateFilter("from", value)}
          onToChange={(value) => updateFilter("to", value)}
          onPageSizeChange={(value) => { setSize(value); setPage(1); }}
          onClear={clearFilters}
        />
      </div>
      {filters.department !== "all" && <p className="text-xs text-muted-foreground">แผนกที่เลือก: {filters.department}</p>}
      <FactoryDataTable variant="history" rows={paged.rows} rowKey={(r) => r.id} minWidth={850} emptyMessage={filterError
                    ? "กรุณาตรวจสอบช่วงวันที่"
                    : records.length
                      ? "ไม่พบข้อมูลตามตัวกรอง"
                      : "ยังไม่มีข้อมูลในประวัติ"} columns={[
{ key: "doc_no", label: "เลขที่เอกสาร", width: 119, textOverflow: "wrap", render: (r) => (<><Button
                      type="button"
                      variant="link"
                      onClick={() => onView(r)}
                      className="h-auto max-w-full whitespace-normal p-0 text-left font-medium text-foreground wrap-break-word"
                    >
                      {r.doc_no || "-"}
                    </Button></>) },
{ key: "doc_date", label: "วันที่", width: 102, textOverflow: "wrap", render: (r) => (<>{validNCDate(r.doc_date)
                      ? formatThaiDate(r.doc_date)
                      : "-"}</>) },
{ key: "department", label: "แผนก", width: 119, textOverflow: "wrap", render: (r) => (<>{r.department || "-"}</>) },
{ key: "summary", label: "รายการ/ปัญหา (ย่อ)", width: 264, textOverflow: "wrap", render: (r) => { const summary = [
                r.product_name,
                r.problem_defect,
              ]
                .map((v) => v.trim())
                .filter(Boolean)
                .join(" · ");
return (<><p
                      className="line-clamp-2 text-xs leading-relaxed"
                      title={summary}
                    >
                      {summary || "-"}
                    </p>

                    <p className="mt-1 text-xs text-muted-foreground">
                      {[r.quantity, r.unit]
                        .filter(Boolean)
                        .join(" ") || "-"}
                    </p></>); } },
{ key: "decision", label: "ผลตัดสินใจ", width: 136, textOverflow: "wrap", render: (r) => { const selected = ncDecisions.filter(([k]) => r.decisions[k]);
return (<><div className="flex flex-wrap gap-1">
                      {selected.length ? selected.map(([k, label]) => (
                        <span
                          key={k}
                          className={`inline-flex rounded-full border px-2 py-0.5 text-xs leading-relaxed ${decisionStyles[k]}`}
                          title={label}
                        >
                          {k === "reproduce"
                            ? "ผลิตใหม่"
                            : label}
                        </span>
                      )) : (
                        <span className="text-muted-foreground">
                          -
                        </span>
                      )}
                    </div></>); } },
{ key: "actions", label: "จัดการ", width: 140, textOverflow: "wrap", render: (r) => (<><DocumentHistoryActions label={`จัดการ ${r.doc_no}`} onView={() => onView(r)} onPrint={() => onPrint(r)} onEdit={() => onEdit(r)} readOnly={readOnly} triggerRef={(node) => { if (node) manageTriggers.current.set(r.id, node); else manageTriggers.current.delete(r.id); }} onCloseAutoFocus={(event) => { if (deleteTrigger.current) event.preventDefault(); }} onDelete={() => { deleteTrigger.current = manageTriggers.current.get(r.id) ?? null; setDeleteTarget(r); }} /></>) }
]} pagination={<Pagination page={paged.page} pageSize={size} total={rows.length} onChange={setPage} />} />

      <AlertDialog
        open={!readOnly && !!deleteTarget}
        onOpenChange={(open) => {
          if (!open) {
            setDeleteTarget(null);
          }
        }}
      >
        <AlertDialogContent
          onCloseAutoFocus={(event) => {
            event.preventDefault();

            if (deleteTrigger.current?.isConnected) {
              deleteTrigger.current.focus();
            } else {
              searchRef.current?.querySelector("input")?.focus();
            }

            deleteTrigger.current = null;
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>
              ลบเอกสาร {deleteTarget?.doc_no}?
            </AlertDialogTitle>

            <AlertDialogDescription>
              นำเอกสารออกจากรายการและเก็บประวัติการลบ
            </AlertDialogDescription>
          </AlertDialogHeader>

          <AlertDialogFooter>
            <AlertDialogCancel>
              ยกเลิก
            </AlertDialogCancel>

            <AlertDialogAction
              disabled={readOnly}
              onClick={() => {
                if (!readOnly && deleteTarget) {
                  onDelete(deleteTarget);
                }

                setDeleteTarget(null);
              }}
            >
              ยืนยัน
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
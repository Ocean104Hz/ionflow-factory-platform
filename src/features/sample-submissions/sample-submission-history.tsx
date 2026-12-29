"use client";
import { ThaiDateInput } from "@/src/components/ui/thai-date-input";
import { RowActionItem, RowActionMenu } from "@/src/components/factory/row-action-menu";
import { useState } from "react";
import { Button } from "@/src/components/ui/button";
import { Input } from "@/src/components/ui/input";
import { Label } from "@/src/components/ui/label";
import { ConfirmDialog } from "@/src/components/factory/confirm-dialog";
import {
  FactoryDataTable,
  Pagination,
  SelectField,
  SectionCard,
} from "@/src/components/factory/patterns";
import {
  emptySubmissionFilters,
  filterSubmissions,
  pageSubmissions,
  submissionFilterError,
  sampleDate,
  resultLabel,
  type SampleSubmission,
} from "./sample-submission-domain";
import { sampleSubmissionExport } from "./sample-submission-export";

export function SampleSubmissionHistory({
  records,
  readOnly = false,
  onEdit,
  onView,
  onPrint,
  onDelete,
}: {
  records: SampleSubmission[];
  readOnly?: boolean;
  onEdit: (r: SampleSubmission) => void;
  onView: (r: SampleSubmission) => void;
  onPrint: (r: SampleSubmission) => void;
  onDelete: (r: SampleSubmission) => void;
}) {
  const [filters, setFilters] = useState({ ...emptySubmissionFilters }),
    [page, setPage] = useState(1),
    [size, setSize] = useState(5);
  const rows = filterSubmissions(records, filters),
    paged = pageSubmissions(rows, page, size),
    error = submissionFilterError(filters);
  return (
    <div className="min-w-0 space-y-4">
      <SectionCard
        title="ประวัติใบส่งตัวอย่าง"
        subtitle={readOnly ? "ข้อมูลทดสอบบนเครื่อง · ดูและพิมพ์ตัวอย่างได้" : `พบ ${rows.length} จาก ${records.length} เอกสาร`}
      >
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="space-y-2">
            <Label htmlFor="submission-search">ค้นหาใบส่งตัวอย่าง</Label>
            <Input
              id="submission-search"
              placeholder="เลขที่เอกสาร ชื่อตัวอย่าง Lot หรือผู้เกี่ยวข้อง"
              value={filters.search}
              onChange={(e) => {
                setFilters({ ...filters, search: e.target.value });
                setPage(1);
              }}
            />
          </div>
          {(
            [
              ["from", "ตั้งแต่วันที่"],
              ["to", "ถึงวันที่"],
            ] as const
          ).map(([key, label]) => (
            <div key={key} className="space-y-2">
              <Label htmlFor={`submission-filter-${key}`}>{label}</Label>
              <ThaiDateInput id={`submission-filter-${key}`} type="date" value={filters[key]} aria-invalid={!!error} aria-describedby={error ? "submission-filter-error" : undefined} onValueChange={(nanDateValue) => {
                  setFilters({ ...filters, [key]: nanDateValue });
                  setPage(1);
                }} />
            </div>
          ))}
        </div>
        {error && (
          <p
            role="alert"
            id="submission-filter-error"
            className="mt-3 text-sm text-danger"
          >
            {error}
          </p>
        )}
        <div className="mt-4 flex flex-wrap items-end justify-between gap-3">
          <Button
            variant="outline"
            onClick={() => {
              setFilters({ ...emptySubmissionFilters });
              setPage(1);
            }}
          >
            ล้างตัวกรอง
          </Button>
          <div className="w-36">
            <SelectField
              label="จำนวนต่อหน้า"
              value={String(size)}
              onChange={(v) => {
                setSize(Number(v));
                setPage(1);
              }}
              options={[5, 10, 20].map((n) => ({
                value: String(n),
                label: `${n} รายการ`,
              }))}
            />
          </div>
        </div>
      </SectionCard>
      <FactoryDataTable
        variant="history"
        selection={{ ...sampleSubmissionExport, allRows: rows }}
        emptyMessage={records.length ? "ไม่พบรายการที่ตรงกับตัวกรอง" : "ยังไม่มีใบส่งตัวอย่าง"}
        rows={paged.rows}
        rowKey={(r) => r.id}
        minWidth={1000}
        columns={[
          {
            key: "doc",
            label: "เลขที่เอกสาร",
            render: (r) => (
              <Button
                variant="link"
                className="h-auto max-w-48 whitespace-normal break-all p-0 text-left"
                onClick={() => onView(r)}
              >
                {r.doc_no}
              </Button>
            ),
          },
          {
            key: "date",
            label: "วันที่",
            render: (r) => sampleDate(r.doc_date),
          },
          {
            key: "samples",
            textOverflow: "wrap",
            label: "ตัวอย่าง / Lot",
            render: (r) => (
              <div className="max-w-64 space-y-1 whitespace-normal [overflow-wrap:anywhere]">
                {r.rows.map((s) => (
                  <p key={s.id}>
                    {s.product_name}
                    <span className="block text-xs text-muted-foreground">
                      {s.lot_no} · {resultLabel(s.analysis_result_status)}
                    </span>
                  </p>
                ))}
              </div>
            ),
          },
          {
            key: "count",
            label: "จำนวนตัวอย่าง",
            render: (r) => String(r.rows.length),
          },
          {
            key: "actions",
            label: "จัดการ",
            render: (r) => (
              <RowActionMenu readOnly={readOnly} containsDialog>
                <RowActionItem onClick={() => onView(r)}>
                  ดูรายละเอียด
                </RowActionItem>
                {!readOnly && <RowActionItem onClick={() => onEdit(r)}>
                  แก้ไข
                </RowActionItem>}
                <RowActionItem onClick={() => onPrint(r)}>
                  พรีวิวพิมพ์
                </RowActionItem>
                {!readOnly && <ConfirmDialog
                  title={`ลบ ${r.doc_no}?`}
                  description="นำเอกสารออกจากรายการและเก็บประวัติการลบ"
                  trigger={
                    <RowActionItem className="w-full justify-start text-destructive">
                      ลบ
                    </RowActionItem>
                  }
                  onConfirm={() => onDelete(r)}
                />}
              </RowActionMenu>
            ),
          },
        ]}
        pagination={
          <Pagination
            page={paged.page}
            pageSize={size}
            total={rows.length}
            onChange={setPage}
          />
        }
      />
    </div>
  );
}

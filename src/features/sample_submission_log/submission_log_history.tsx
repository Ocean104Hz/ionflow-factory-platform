"use client";
import { DocumentHistoryActions } from "@/src/components/factory/row-action-menu";
import { useRef, useState } from "react";

import { Button } from "@/src/components/ui/button";
import { FactoryDataTable, HistoryFilterBar, Pagination } from "@/src/components/factory/patterns";


import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/src/components/ui/alert-dialog";
import { formatThaiDate } from "@/src/lib/date/thai-date";
import {
  emptyLogFilters, filterLogs, logFilterError, pageLogs,
  validLogDate, selectedAnalysis, type SubmissionLog,
} from "./submission_log_domain";

export function SubmissionLogHistory({ records, onEdit, onView, onPrint, onDelete }: {
  records: SubmissionLog[];
  onEdit: (r: SubmissionLog) => void;
  onView: (r: SubmissionLog) => void;
  onPrint: (r: SubmissionLog) => void;
  onDelete: (r: SubmissionLog) => void;
}) {
  const [filters, setFilters] = useState({ ...emptyLogFilters });
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(10);
  const [deleteTarget, setDeleteTarget] = useState<SubmissionLog | null>(null);
  const searchRef = useRef<HTMLDivElement>(null);
  const deleteTrigger = useRef<HTMLButtonElement | null>(null);
  const manageTriggers = useRef(new Map<string, HTMLButtonElement>());
  const filtered = filterLogs(records, filters);
  const paged = pageLogs(filtered, page, size);
  const error = logFilterError(filters);

  function updateFilter<K extends keyof typeof emptyLogFilters>(key: K, value: (typeof emptyLogFilters)[K]) {
    setFilters(previous => ({ ...previous, [key]: value }));
    setPage(1);
  }

  return (
    <div className="factory-itech-theme min-w-0 space-y-4">
      <div ref={searchRef}>
        <HistoryFilterBar
          title="ประวัติแบบบันทึกการนำส่งตัวอย่างวิเคราะห์"
          filteredCount={filtered.length}
          totalCount={records.length}
          search={filters.search}
          from={filters.from}
          to={filters.to}
          pageSize={size}
          pageSizeOptions={[5, 10, 20]}
          searchPlaceholder="ค้นหา (เลขที่เอกสาร/ชื่อ/รหัสตัวอย่าง)"
          dateError={error || undefined}
          onSearchChange={(value) => updateFilter("search", value)}
          onFromChange={(value) => updateFilter("from", value)}
          onToChange={(value) => updateFilter("to", value)}
          onPageSizeChange={(value) => { setSize(value); setPage(1); }}
          onClear={() => { setFilters({ ...emptyLogFilters }); setPage(1); }}
        />
      </div>
      <FactoryDataTable variant="history" rows={paged.rows} rowKey={(r) => r.id} minWidth={900} emptyMessage={error ? "กรุณาตรวจสอบช่วงวันที่" : records.length ? "ไม่พบข้อมูลตามตัวกรอง" : "ยังไม่มีข้อมูลในประวัติ"} columns={[
{ key: "doc_no", label: "เลขที่เอกสาร", width: 171, textOverflow: "wrap", render: (r) => (<><Button type="button" variant="link" onClick={() => onView(r)} className="block h-auto w-full overflow-hidden text-ellipsis whitespace-nowrap p-0 text-left font-medium text-foreground" title={r.doc_no}>{r.doc_no || "-"}</Button>
                    <p className="truncate text-xs text-muted-foreground" title={r.id}>ID: {r.id}</p></>) },
{ key: "date", label: "วันที่คำขอ", width: 108, textOverflow: "wrap", render: (r) => (<>{validLogDate(r.sender_sign.signed_date) ? formatThaiDate(r.sender_sign.signed_date) : "-"}</>) },
{ key: "requester", label: "ผู้ยื่นคำขอ", width: 180, textOverflow: "wrap", render: (r) => (<><p className="truncate font-medium" title={r.requester_name}>{r.requester_name || "-"}</p>
                    {r.sender_sign.signer_name && r.sender_sign.signer_name !== r.requester_name && <p className="truncate text-xs text-muted-foreground" title={r.sender_sign.signer_name}>ผู้ส่ง: {r.sender_sign.signer_name}</p>}</>) },
{ key: "sample", label: "รหัส/ชื่อตัวอย่าง", width: 207, textOverflow: "wrap", render: (r) => (<><p className="truncate font-medium" title={r.sample_code}>{r.sample_code || "-"}</p>
                    <p className="truncate text-xs text-muted-foreground" title={r.sample_name}>{r.sample_name || "-"}</p></>) },
{ key: "analysis", label: "รายการตรวจวิเคราะห์", width: 126, textOverflow: "wrap", render: (r) => { const analysis = selectedAnalysis(r);
const analysisLabels = analysis.map(([, label]) => label).join(" · ");
return (<><p className="font-medium">{analysis.length} รายการ</p>
                    <p className="truncate text-xs text-muted-foreground" title={analysisLabels}>{analysisLabels || "-"}</p></>); } },
{ key: "actions", label: "จัดการ", width: 140, textOverflow: "wrap", render: (r) => (<><DocumentHistoryActions label={`จัดการ ${r.doc_no}`} onView={() => onView(r)} onPrint={() => onPrint(r)} onEdit={() => onEdit(r)} triggerRef={(node) => { if (node) manageTriggers.current.set(r.id, node); else manageTriggers.current.delete(r.id); }} onCloseAutoFocus={(event) => { if (deleteTrigger.current) event.preventDefault(); }} onDelete={() => { deleteTrigger.current = manageTriggers.current.get(r.id) ?? null; setDeleteTarget(r); }} /></>) }
]} pagination={<Pagination page={paged.page} pageSize={size} total={filtered.length} onChange={setPage} />} />
      <AlertDialog open={!!deleteTarget} onOpenChange={open => { if (!open) setDeleteTarget(null); }}>
        <AlertDialogContent onCloseAutoFocus={event => {
          event.preventDefault();
          if (deleteTrigger.current?.isConnected) deleteTrigger.current.focus();
          else searchRef.current?.querySelector("input")?.focus();
          deleteTrigger.current = null;
        }}>
          <AlertDialogHeader>
            <AlertDialogTitle>ลบเอกสาร {deleteTarget?.doc_no}?</AlertDialogTitle>
            <AlertDialogDescription>นำเอกสารออกจากรายการและเก็บประวัติการลบ</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>ยกเลิก</AlertDialogCancel>
            <AlertDialogAction onClick={() => { if (deleteTarget) onDelete(deleteTarget); setDeleteTarget(null); }}>ยืนยัน</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

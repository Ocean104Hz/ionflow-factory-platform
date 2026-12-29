"use client";
import { useDocumentHeading } from "@/src/components/factory/branding-provider";

import { DocumentEditBanner } from "@/src/components/factory/document-edit-banner";
import { useEffect, useState } from "react";
import { DocumentViewActions, FactoryDataTable, HistoryFilterBar, PageHeader, Pagination } from "@/src/components/factory/patterns";
import { DocumentHistoryActions } from "@/src/components/factory/row-action-menu";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/src/components/ui/alert-dialog";
import { Button } from "@/src/components/ui/button";
import { formatThaiDate } from "@/src/lib/date/thai-date";
import { deleteReport, loadReports } from "./movement-report-client";
import { filterReports, groupLines, productTypes, type MovementReport } from "./movement-report-domain";
import { MovementReportForm } from "./movement-report-form";
import { formCode, MovementReportDialog, MovementReportPrint } from "./movement-report-paper";
import { movementReportExport } from "./movement-report-export";

const title = "ใบรายงานรับ-จ่ายสินค้าสำเร็จรูป";
const noFilters = { search: "", from: "", to: "" };
const nameOf = (report: MovementReport) => `${report.documentNumber} · ${productTypes[report.productType]} วันที่ ${formatThaiDate(report.date)}`;

export function MovementReportWorkspace() {
  const { factoryName } = useDocumentHeading();
  const [reports, setReports] = useState<MovementReport[] | null>(null);
  const [loadError, setLoadError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [form, setForm] = useState<{ editing: MovementReport | null } | null>(null);
  const [dirty, setDirty] = useState(false);
  const [filters, setFilters] = useState(noFilters);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [notice, setNotice] = useState("");
  const [viewing, setViewing] = useState<MovementReport | null>(null);
  const [printing, setPrinting] = useState<MovementReport | null>(null);
  const [target, setTarget] = useState<MovementReport | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    loadReports(controller.signal).then((rows) => { setReports(rows); setLoadError(""); }).catch((reason: unknown) => {
      if (!controller.signal.aborted) setLoadError(reason instanceof Error ? reason.message : "โหลดประวัติไม่สำเร็จ");
    });
    return () => controller.abort();
  }, [attempt]);

  const filtered = filterReports(reports ?? [], filters);
  const activePage = Math.min(page, Math.max(1, Math.ceil(filtered.length / pageSize)));
  function changeFilter(patch: Partial<typeof filters>) { setFilters((current) => ({ ...current, ...patch })); setPage(1); }
  function openForm(editing: MovementReport | null) { setNotice(""); setDirty(false); setForm({ editing }); }
  function saved(report: MovementReport) {
    setReports((current) => [report, ...(current ?? []).filter((row) => row.id !== report.id)].sort((a, b) => b.date.localeCompare(a.date) || b.documentNumber.localeCompare(a.documentNumber)));
    setNotice(`${form?.editing ? "แก้ไข" : "บันทึก"}ใบรายงาน ${nameOf(report)} แล้ว`);
    setFilters(noFilters); setPage(1); setForm(null);
  }
  async function confirmDelete() {
    if (!target || deleting) return;
    setDeleting(true);
    try {
      await deleteReport(target);
      setReports((current) => (current ?? []).filter((row) => row.id !== target.id));
      setNotice(`ลบใบรายงาน ${nameOf(target)} แล้ว`);
    } catch (reason) { setNotice(reason instanceof Error ? reason.message : "ลบใบรายงานไม่สำเร็จ"); }
    finally { setDeleting(false); setTarget(null); }
  }

  return (
    <div className="factory-itech-theme min-w-0 space-y-5">
      {form?.editing && (
        <DocumentEditBanner
          documentNumber={form.editing.documentNumber}
          unsaved={dirty}
          onCancel={() => {
            setForm(null);
          }}
        />
      )}
      <PageHeader title={title} description={`${formCode} · ${factoryName}`} actions={
        <DocumentViewActions showingForm={form !== null} disabled={reports === null} onCreate={() => openForm(null)} unsaved={dirty}
          unsavedMessage="ข้อมูลที่กรอกหรือแก้ไขไว้ยังไม่ได้บันทึกและจะหายไป" onHistory={() => setForm(null)} />} />
      {notice && <p role="status" className="rounded-xl border bg-surface p-3 text-sm text-primary">{notice}</p>}
      {loadError && <div role="alert" className="flex items-center gap-2 text-sm text-danger">{loadError}<Button type="button" variant="outline" onClick={() => setAttempt((value) => value + 1)}>ลองใหม่</Button></div>}
      {form ? (
        <MovementReportForm key={form.editing?.id ?? "new"} editing={form.editing} onSaved={saved} onDirty={() => setDirty(true)} />
      ) : (
        <div className="min-w-0 space-y-4">
          <HistoryFilterBar title={`ประวัติ${title}`} filteredCount={filtered.length} totalCount={reports?.length ?? 0} {...filters} pageSize={pageSize}
            searchPlaceholder="ค้นหา (เลขที่/รหัส/สินค้า/กลุ่ม/ผู้จัดทำ)" onSearchChange={(search) => changeFilter({ search })} onFromChange={(from) => changeFilter({ from })}
            onToChange={(to) => changeFilter({ to })} onPageSizeChange={(value) => { setPageSize(value); setPage(1); }} onClear={() => changeFilter(noFilters)} />
          <FactoryDataTable<MovementReport> variant="history" minWidth={840}
            selection={{ ...movementReportExport, allRows: filtered }} rows={filtered.slice((activePage - 1) * pageSize, activePage * pageSize)} rowKey={(row) => row.id}
            emptyMessage={loadError ? "โหลดประวัติไม่สำเร็จ" : reports === null ? "กำลังโหลดประวัติ..." : "ไม่พบใบรายงาน"}
            pagination={<Pagination variant="history" page={activePage} pageSize={pageSize} total={filtered.length} onChange={setPage} />}
            columns={[
              { key: "number", label: "เลขที่เอกสาร", render: (row) => row.documentNumber },
              { key: "date", label: "วันที่", render: (row) => formatThaiDate(row.date) },
              { key: "type", label: "ประเภทสินค้า", render: (row) => productTypes[row.productType] },
              { key: "groups", label: "กลุ่ม / ลูกค้า", render: (row) => groupLines(row.lines).map((group) => group.name).filter(Boolean).join(", ") || "-" },
              { key: "count", label: "จำนวนรายการ", render: (row) => row.lines.length },
              { key: "prepared", label: "ผู้จัดทำ", render: (row) => row.preparedBy || "-" },
              { key: "action", label: "จัดการ", render: (row) => <DocumentHistoryActions label={`จัดการ ${nameOf(row)}`} disabled={deleting}
                onView={() => setViewing(row)} onPrint={() => setPrinting(row)} onEdit={() => openForm(row)} onDelete={() => setTarget(row)} /> },
            ]} />
        </div>
      )}
      <MovementReportDialog report={viewing} onClose={() => setViewing(null)} onPrint={(report) => { setViewing(null); setPrinting(report); }} />
      {printing && <MovementReportPrint key={printing.id} report={printing} onDone={(error) => { setPrinting(null); if (error) setNotice(error); }} />}
      <AlertDialog open={target !== null} onOpenChange={(open) => { if (!open && !deleting) setTarget(null); }}>
        <AlertDialogContent appearance="destructive">
          <AlertDialogHeader>
            <AlertDialogTitle>ต้องการลบใบรายงานนี้หรือไม่?</AlertDialogTitle>
            <AlertDialogDescription>{target ? nameOf(target) : ""}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>ยกเลิก</AlertDialogCancel>
            <AlertDialogAction variant="destructive" disabled={deleting} onClick={(event) => { event.preventDefault(); void confirmDelete(); }}>{deleting ? "กำลังลบ..." : "ลบใบรายงาน"}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

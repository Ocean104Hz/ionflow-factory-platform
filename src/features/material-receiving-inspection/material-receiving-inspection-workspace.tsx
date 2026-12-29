"use client";

import { canApplyNumberDate, numberMatchesDraft, type NumberReservation } from "@/src/lib/document-number/contract";
import { DocumentEditBanner } from "@/src/components/factory/document-edit-banner";
import { useCallback, useState } from "react";
import { Printer } from "lucide-react";
import { PageHeader, DocumentViewActions, FactoryDataTable, HistoryFilterBar, Pagination } from "@/src/components/factory/patterns";
import { DocumentHistoryActions } from "@/src/components/factory/row-action-menu";
import { Button } from "@/src/components/ui/button";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/src/components/ui/alert-dialog";
import { useQcDocuments } from "@/src/features/qc-documents/use-qc-documents";
import { formatThaiDate, todayInBangkok } from "@/src/lib/date/thai-date";
import { blankInspection, INSPECTION_KIND, INSPECTION_TITLE, INSPECTION_FORM_CODE, inspectionQuantity, summarizeDocument, validateInspection, type InspectionErrors, type MaterialReceivingInspection } from "./material-receiving-inspection-domain";
import { MaterialReceivingInspectionForm } from "./material-receiving-inspection-form";
import { MaterialReceivingInspectionPrint } from "./material-receiving-inspection-print";
import { materialReceivingInspectionExport } from "./material-receiving-inspection-export";

export function MaterialReceivingInspectionWorkspace() {
  const { records, persist, remove, loading, loadError, busy } = useQcDocuments<MaterialReceivingInspection>(INSPECTION_KIND);
  const [draft, setDraft] = useState(() => blankInspection());
  const [numberReservation, setNumberReservation] = useState<NumberReservation | null>(null);
  const [baseline, setBaseline] = useState(() => JSON.stringify(blankInspection()));
  const [screen, setScreen] = useState<"history" | "form" | "detail">("history");
  const [detailId, setDetailId] = useState("");
  const [, setPending] = useState<MaterialReceivingInspection | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<MaterialReceivingInspection | null>(null);
  const [printing, setPrinting] = useState<MaterialReceivingInspection | null>(null);
  const [errors, setErrors] = useState<InspectionErrors>({});
  const [message, setMessage] = useState("");
  const finishPrint = useCallback((error?: string) => { setPrinting(null); if (error) setMessage(error); }, []);
  const [search, setSearch] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const disabled = busy || loading || Boolean(loadError);
  const dateError = from && to && from > to ? "วันที่สิ้นสุดต้องไม่น้อยกว่าวันที่เริ่มต้น" : undefined;
  const keyword = search.trim().toLowerCase();
  const filtered = dateError ? [] : records.filter((row) =>
    (!from || row.receive_date >= from) && (!to || row.receive_date <= to) &&
    [row.document_no ?? "", row.doc_no, row.supplier, row.inspector].some((value) => value.toLowerCase().includes(keyword)));
  const currentPage = Math.min(page, Math.max(1, Math.ceil(filtered.length / pageSize)));
  const detail = records.find((row) => row.id === detailId);

  function applyNumber(reservation: NumberReservation) {
    if (draft.id || !canApplyNumberDate(draft.receive_date, reservation.documentDate)) return;
    setNumberReservation(reservation);
    setDraft((current) => ({ ...current, document_no: reservation.documentNo, receive_date: reservation.documentDate }));
    setErrors((current) => Object.fromEntries(Object.entries(current).filter(([key]) => key !== "document_no")));
    setMessage("");
  }
  function clearNumber() {
    setNumberReservation(null);
    setDraft((current) => ({ ...current, document_no: "" }));
  }
  /** A number belongs to its date, so changing the date of a new document drops it. */
  function changeDraft(next: MaterialReceivingInspection) {
    const dropNumber = !next.id && next.receive_date !== draft.receive_date;
    if (dropNumber) setNumberReservation(null);
    setDraft(dropNumber ? { ...next, document_no: "" } : next);
  }
  function numberError(): string {
    if (draft.id || numberMatchesDraft(numberReservation, draft.document_no, draft.receive_date, "")) return "";
    return draft.document_no ? "เลขที่เอกสารหมดอายุ กรุณาล้างเลขแล้วสร้างใหม่" : "กรุณาสร้างเลขที่เอกสาร";
  }

  function open(next: MaterialReceivingInspection) {
    setNumberReservation(null); setDraft(structuredClone(next)); setBaseline(JSON.stringify(next)); setErrors({}); setMessage(""); setScreen("form");
  }
  function requestOpen(next: MaterialReceivingInspection) {
    if (disabled) return;
    if (JSON.stringify(draft) !== baseline) setPending(next); else open(next);
  }
  // The draft is dropped here: a kept one would block opening any other document.
  function backToHistory() {
    const next = blankInspection();
    setNumberReservation(null); setDraft(next); setBaseline(JSON.stringify(next)); setErrors({}); setScreen("history");
  }
  async function save() {
    if (disabled) return;
    const issues = validateInspection(draft, records);
    const invalidNumber = numberError();
    if (invalidNumber) issues.document_no = invalidNumber;
    setErrors(issues);
    if (Object.keys(issues).length) { setMessage("ยังบันทึกไม่ได้ กรุณาตรวจสอบข้อมูล"); return; }
    try {
      const saved = await persist(draft, draft.id ? undefined : numberReservation?.id);
      setNumberReservation(null); setDraft(saved); setBaseline(JSON.stringify(saved)); setErrors({}); setScreen("history"); setMessage("บันทึกเอกสารแล้ว"); setPage(1);
    } catch (error) { setMessage(error instanceof Error ? error.message : "บันทึกเอกสารไม่สำเร็จ"); }
  }
  async function deleteDocument() {
    if (disabled || !deleteTarget) return;
    try {
      await remove(deleteTarget.id);
      if (draft.id === deleteTarget.id) { const next = blankInspection(); setNumberReservation(null); setDraft(next); setBaseline(JSON.stringify(next)); setErrors({}); }
      if (detailId === deleteTarget.id) { setDetailId(""); setScreen("history"); }
      setMessage("ลบเอกสารจากรายการแล้ว");
    } catch (error) { setMessage(error instanceof Error ? error.message : "ลบเอกสารไม่สำเร็จ"); }
    finally { setDeleteTarget(null); }
  }
  return <div className="factory-itech-theme min-w-0 space-y-4">
    {screen === "form" && draft.id && (
      <DocumentEditBanner
        documentNumber={draft.document_no || draft.doc_no}
        unsaved={JSON.stringify(draft) !== baseline}
        disabled={disabled}
        onCancel={backToHistory}
      />
    )}
    <PageHeader title={INSPECTION_TITLE} description={`จัดการเอกสารการตรวจรับวัสดุ · ${INSPECTION_FORM_CODE}`}
      actions={<>
        {screen === "detail" && detail && <Button type="button" variant="outline" disabled={disabled || printing !== null} onClick={() => setPrinting(detail)}><Printer aria-hidden="true" />พิมพ์เอกสาร</Button>}
        <DocumentViewActions showingForm={screen !== "history"} disabled={disabled}
        onCreate={() => requestOpen(blankInspection(todayInBangkok()))} unsaved={screen === "form" && JSON.stringify(draft) !== baseline} unsavedMessage="ข้อมูลที่กรอกหรือแก้ไขไว้ยังไม่ได้บันทึกและจะหายไป" onHistory={backToHistory} />
      </>} />
    {printing && <MaterialReceivingInspectionPrint record={printing} onFinish={finishPrint} />}
    {loading && <p role="status">กำลังโหลดเอกสาร…</p>}
    {loadError && <p role="alert" className="text-danger">{loadError} กรุณารีเฟรชหน้า</p>}
    {message && <p role="status" className="rounded-lg border bg-muted/40 p-3 text-sm">{message}</p>}
    {screen === "form" && <form noValidate className="min-w-0 space-y-4" onSubmit={(event) => { event.preventDefault(); void save(); }}>
      {Object.keys(errors).length > 0 && <div role="alert" className="rounded-lg border border-danger/30 p-3 text-sm text-danger"><ul className="list-inside list-disc">{Object.entries(errors).map(([key, error]) => <li key={key}>{error}</li>)}</ul></div>}
      <fieldset disabled={disabled} className="min-w-0 space-y-4">
        <MaterialReceivingInspectionForm draft={draft} errors={errors} onChange={changeDraft} onNumberApply={applyNumber} onNumberClear={clearNumber} />
        <div className="flex justify-end"><Button type="submit" disabled={disabled}>บันทึก</Button></div>
      </fieldset>
    </form>}
    {screen === "detail" && (detail ? <MaterialReceivingInspectionForm draft={detail} errors={{}} readOnly onChange={() => { }} /> : <p role="status">ไม่พบเอกสาร</p>)}
    {screen === "history" && <div className="min-w-0 space-y-4">
      <HistoryFilterBar title={`ประวัติ${INSPECTION_TITLE}`} filteredCount={filtered.length} totalCount={records.length}
        search={search} from={from} to={to} pageSize={pageSize} pageSizeOptions={[5, 10, 20, 50, 100]}
        searchPlaceholder="เลขที่เอกสาร เลขที่ PR/PO ผู้ส่งมอบ ผู้ตรวจรับ" dateError={dateError}
        onSearchChange={(value) => { setSearch(value); setPage(1); }} onFromChange={(value) => { setFrom(value); setPage(1); }}
        onToChange={(value) => { setTo(value); setPage(1); }} onPageSizeChange={(value) => { setPageSize(value); setPage(1); }}
        onClear={() => { setSearch(""); setFrom(""); setTo(""); setPage(1); }} />
      <FactoryDataTable variant="history" rows={filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize)} rowKey={(row) => row.id}
        selection={{ ...materialReceivingInspectionExport, allRows: filtered }}
        minWidth={1100} state={loading ? "loading" : loadError ? "error" : "normal"}
        columns={[
          { key: "document_no", label: "เลขที่เอกสาร", render: (row) => row.document_no || "-" },
          { key: "date", label: "วันที่รับ", render: (row) => formatThaiDate(row.receive_date) },
          { key: "prpo", label: "เลขที่ PR/PO", render: (row) => row.doc_no },
          { key: "supplier", label: "ผู้ส่งมอบ", render: (row) => row.supplier },
          { key: "quantity", label: "จำนวน", numeric: true, render: (row) => inspectionQuantity(row) },
          { key: "pass", label: "ผ่าน", numeric: true, render: (row) => summarizeDocument(row).pass },
          { key: "fail", label: "ไม่ผ่าน", numeric: true, render: (row) => summarizeDocument(row).fail },
          { key: "inspector", label: "ผู้ตรวจรับ", render: (row) => row.inspector },
          {
            key: "actions", label: "จัดการ", render: (row) => <DocumentHistoryActions disabled={disabled} label={`จัดการ ${row.document_no || row.doc_no}`}
              onView={() => { setDetailId(row.id); setScreen("detail"); }} onPrint={printing ? undefined : () => setPrinting(row)} onEdit={() => requestOpen(row)} onDelete={() => setDeleteTarget(row)} />
          },
        ]}
        pagination={<Pagination variant="history" page={currentPage} pageSize={pageSize} total={filtered.length} onChange={setPage} />} />
    </div>}
    <AlertDialog
      open={deleteTarget !== null}
      onOpenChange={(value) => {
        if (!value && !busy) setDeleteTarget(null);
      }}
    >
      <AlertDialogContent appearance="destructive">
        <AlertDialogHeader>
          <AlertDialogTitle>
            ต้องการลบเอกสารนี้หรือไม่?
          </AlertDialogTitle>
          <AlertDialogDescription>
            {`คุณกำลังจะลบเอกสารเลขที่ ${deleteTarget?.document_no || deleteTarget?.doc_no || ""}\nนำเอกสารออกจากรายการและเก็บประวัติการลบ`}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>
            ยกเลิก
          </AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={disabled}
            onClick={(event) => {
              event.preventDefault();
              void deleteDocument();
            }}
          >
            ลบเอกสาร
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>;
}

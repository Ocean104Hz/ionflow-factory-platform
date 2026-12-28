"use client";

import { DocumentEditBanner } from "@/src/components/factory/document-edit-banner";
import { canApplyNumberDate, numberMatchesDraft, type NumberReservation } from "@/src/lib/document-number/contract";
import { formatThaiDate, todayInBangkok } from "@/src/lib/date/thai-date";
import { useCallback, useEffect, useRef, useState } from "react";
import { useReactToPrint } from "react-to-print";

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
import {
  DocumentViewActions,
  PageHeader,
} from "@/src/components/factory/patterns";

import {
  OrganicLoadStatus,
  useOrganicDocuments,
} from "../organic-documents/use-organic-documents";

import {
  createBlankEffervescentMaterialLedgerSheet,
  EFFERVESCENT_MATERIAL_LEDGER_DOCUMENT,
  type EffervescentMaterialLedgerSheet,
} from "./effervescent_material_ledger_domain";

import { EffervescentMaterialLedgerDetail } from "./effervescent_material_ledger_detail";
import { EffervescentMaterialLedgerForm } from "./effervescent_material_ledger_form";
import { EffervescentMaterialLedgerHistory } from "./effervescent_material_ledger_history";
import { EffervescentMaterialLedgerPaper } from "./effervescent_material_ledger_paper";

/** A new form starts on the day it is opened. */
const newSheetToday = (documentKey: string) => ({
  ...createBlankEffervescentMaterialLedgerSheet(documentKey),
  record_date: todayInBangkok(),
});

type TabKey = "form" | "history";

const INITIAL_DOCUMENT_KEY = "effervescent-initial";

const PRINT_PAGE_STYLE = `
  @page {
    size: A4 portrait;
    margin: 10mm;
  }
`;

function EffervescentMaterialLedgerPrint({
  sheet,
  onFinish,
}: {
  sheet: EffervescentMaterialLedgerSheet;
  onFinish: (error?: string) => void;
}) {
  const paperRef = useRef<HTMLDivElement>(null);
  const startedRef = useRef(false);
  const finishedRef = useRef(false);

  const finish = useCallback(
    (error?: string) => {
      if (finishedRef.current) return;
      finishedRef.current = true;
      onFinish(error);
    },
    [onFinish],
  );

  const printDocument = useReactToPrint({
    contentRef: paperRef,
    documentTitle: EFFERVESCENT_MATERIAL_LEDGER_DOCUMENT.title,
    pageStyle: PRINT_PAGE_STYLE,
    onAfterPrint: () => finish(),
    onPrintError: () =>
      finish("ไม่สามารถพิมพ์เอกสารได้ กรุณาลองใหม่อีกครั้ง"),
  });

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      if (startedRef.current) return;
      startedRef.current = true;

      if (!paperRef.current) {
        finish("ไม่พบเอกสารสำหรับพิมพ์");
        return;
      }

      try {
        printDocument();
      } catch {
        finish("ไม่สามารถเปิดหน้าต่างพิมพ์ได้");
      }
    });

    return () => window.cancelAnimationFrame(frame);
  }, [printDocument, finish]);

  return (
    <div hidden>
      <div ref={paperRef} className="min-w-max print:min-w-0">
        <EffervescentMaterialLedgerPaper sheet={sheet} />
      </div>
    </div>
  );
}

export function EffervescentMaterialLedgerWorkspace() {
  const documents = useOrganicDocuments<EffervescentMaterialLedgerSheet>(
    "effervescent_material_ledger",
  );

  const { records, busy, loading, loadError } = documents;

  const [draft, setDraft] = useState<EffervescentMaterialLedgerSheet>(() =>
    newSheetToday(INITIAL_DOCUMENT_KEY),
  );

  const [numberReservation, setNumberReservation] = useState<NumberReservation | null>(null);
  const [docNoError, setDocNoError] = useState("");
  const [baseline, setBaseline] = useState(() =>
    JSON.stringify(
      newSheetToday(INITIAL_DOCUMENT_KEY),
    ),
  );

  const [tab, setTab] = useState<TabKey>("history");
  const [message, setMessage] = useState("");
  const [messageError, setMessageError] = useState(false);

  const [pendingSheet, setPendingSheet] =
    useState<EffervescentMaterialLedgerSheet | null>(null);

  const [deleteSheet, setDeleteSheet] =
    useState<EffervescentMaterialLedgerSheet | null>(null);

  const [activeDetailId, setActiveDetailId] = useState<string | null>(null);

  const [activePrintSheet, setActivePrintSheet] =
    useState<EffervescentMaterialLedgerSheet | null>(null);
  const printPendingRef = useRef(false);

  const hasUnsavedChanges = JSON.stringify(draft) !== baseline;

  const activeDetailSheet = activeDetailId
    ? (records.find((sheet) => sheet.id === activeDetailId) ?? null)
    : null;

  function applyNumber(reservation: NumberReservation) {
    if (draft.id || !canApplyNumberDate(draft.record_date, reservation.documentDate)) return;
    setNumberReservation(reservation);
    setDraft((current) => ({ ...current, doc_no: reservation.documentNo, record_date: reservation.documentDate }));
    setDocNoError("");
    setMessage("");
  }
  function clearNumber() {
    setNumberReservation(null);
    setDraft((current) => ({ ...current, doc_no: "" }));
  }
  /** A number belongs to its date, so changing the date of a new document drops it. */
  function changeDraft(next: EffervescentMaterialLedgerSheet) {
    const dropNumber = !next.id && next.record_date !== draft.record_date;
    if (dropNumber) setNumberReservation(null);
    setDraft(dropNumber ? { ...next, doc_no: "" } : next);
  }
  function numberError(): string {
    if (draft.id || numberMatchesDraft(numberReservation, draft.doc_no, draft.record_date, "")) return "";
    return draft.doc_no ? "เลขที่เอกสารหมดอายุ กรุณาล้างเลขแล้วสร้างใหม่" : "กรุณาสร้างเลขที่เอกสาร";
  }

  function openSheet(sheet: EffervescentMaterialLedgerSheet) {
    const next = structuredClone(sheet);

    setDraft(next);
    setNumberReservation(null);
    setDocNoError("");
    setBaseline(JSON.stringify(next));
    setTab("form");
    setMessage("");
  }

  function requestOpenSheet(sheet: EffervescentMaterialLedgerSheet) {
    if (hasUnsavedChanges) {
      setPendingSheet(structuredClone(sheet));
      return;
    }

    openSheet(sheet);
  }

  function handleNew() {
    requestOpenSheet(
      newSheetToday(crypto.randomUUID()),
    );
  }

  async function handleSave() {
    if (busy || loading || loadError) return;
    const invalidNumber = numberError();
    setDocNoError(invalidNumber);
    if (invalidNumber) {
      setMessageError(true);
      setMessage("ยังบันทึกไม่ได้ กรุณาตรวจสอบข้อมูล");
      return;
    }

    try {
      const saved = await documents.save(draft, draft.id ? undefined : numberReservation?.id);
      setNumberReservation(null);

      setDraft(saved);
      setBaseline(JSON.stringify(saved));
      setMessageError(false);
      setMessage("บันทึกเอกสารเรียบร้อยแล้ว");
      setTab("history");
    } catch (error) {
      setMessageError(true);

      setMessage(
        error instanceof Error ? error.message : "ไม่สามารถบันทึกเอกสารได้",
      );
    }
  }

  function handleEdit(sheet: EffervescentMaterialLedgerSheet) {
    setActiveDetailId(null);
    requestOpenSheet(sheet);
  }

  function handleView(sheet: EffervescentMaterialLedgerSheet) {
    setActiveDetailId(sheet.id);
  }

  function handlePrintPreview(sheet: EffervescentMaterialLedgerSheet) {
    if (printPendingRef.current) return;
    printPendingRef.current = true;
    setActiveDetailId(null);
    setActivePrintSheet(sheet);
  }

  const finishPrint = useCallback((error?: string) => {
    printPendingRef.current = false;
    setActivePrintSheet(null);

    if (error) {
      setMessageError(true);
      setMessage(error);
    }
  }, []);

  async function handleConfirmDelete() {
    if (!deleteSheet || busy || loading || loadError) {
      return;
    }

    const deletedId = deleteSheet.id;

    try {
      await documents.remove(deleteSheet);
    } catch (error) {
      setMessageError(true);

      setMessage(
        error instanceof Error ? error.message : "ไม่สามารถลบเอกสารได้",
      );

      return;
    }

    if (draft.id === deletedId) {
      const next = newSheetToday(
        crypto.randomUUID(),
      );

      setDraft(next);
      setNumberReservation(null);
      setBaseline(JSON.stringify(next));
    }

    setActiveDetailId(null);
    setDeleteSheet(null);
    setMessageError(false);
    setMessage("ลบเอกสารออกจากประวัติแล้ว");
  }

  return (
    <div className="factory-itech-theme min-w-0 space-y-5">
      <OrganicLoadStatus {...documents} />

      {tab === "form" && draft.id && (
        <DocumentEditBanner
          label={draft.doc_no ? undefined : "กำลังแก้ไขเอกสารวันที่:"}
          documentNumber={draft.doc_no || formatThaiDate(draft.record_date) || draft.id}
          unsaved={hasUnsavedChanges}
          disabled={busy}
          onCancel={() => {
            openSheet(newSheetToday(crypto.randomUUID()));
            setTab("history");
          }}
        />
      )}
      <PageHeader
        title="บันทึกการรับ - จ่าย วัตถุดิบเม็ดฟู่"
        description="แบบบันทึกวัตถุดิบเม็ดฟู่ตามเอกสาร FR-P2-36/Rev.00"
        actions={
          <DocumentViewActions
            showingForm={tab === "form"}
            disabled={busy || loading || !!loadError}
            onCreate={handleNew}
            unsaved={hasUnsavedChanges}
            onHistory={() => setTab("history")}
          />
        }
      />

      <div className="min-w-0">
        {message && (
          <p
            role={messageError ? "alert" : "status"}
            className={
              messageError ? "text-sm text-destructive" : "text-sm text-primary"
            }
          >
            {message}
          </p>
        )}

        {/* Document form */}
        {tab === "form" && (
          <div className="mt-3 min-w-0 space-y-4">
            <fieldset
              disabled={busy || loading || Boolean(loadError)}
              className="min-w-0"
            >
              <EffervescentMaterialLedgerForm
                sheet={draft}
                onChange={(next) => {
                  changeDraft(next);
                  setMessage("");
                }}
                onSave={handleSave}
                onReset={handleNew}
                numberError={docNoError}
                onNumberApply={applyNumber}
                onNumberClear={clearNumber}
              />
            </fieldset>
          </div>
        )}

        {/* Document history */}
        {tab === "history" && (
          <div className="mt-3 min-w-0">
            <EffervescentMaterialLedgerHistory
              records={records}
              onView={handleView}
              onEdit={handleEdit}
              onPrint={handlePrintPreview}
              onDelete={(sheet) => setDeleteSheet(sheet)}
            />
          </div>
        )}
      </div>

      {/* Document detail */}
      <EffervescentMaterialLedgerDetail
        sheet={activeDetailSheet}
        onClose={() => setActiveDetailId(null)}
        onEdit={handleEdit}
        onPrint={handlePrintPreview}
      />

      {activePrintSheet && (
        <EffervescentMaterialLedgerPrint
          key={activePrintSheet.id}
          sheet={activePrintSheet}
          onFinish={finishPrint}
        />
      )}

      {/* Unsaved changes confirmation */}
      <AlertDialog
        open={pendingSheet !== null}
        onOpenChange={(open) => {
          if (!open) {
            setPendingSheet(null);
          }
        }}
      >
        <AlertDialogContent className="factory-itech-theme">
          <AlertDialogHeader>
            <AlertDialogTitle>
              ต้องการละทิ้งข้อมูลที่ยังไม่ได้บันทึก?
            </AlertDialogTitle>

            <AlertDialogDescription>
              หากดำเนินการต่อ ข้อมูลที่กำลังแก้ไขและยังไม่ได้บันทึกจะหายไป
            </AlertDialogDescription>
          </AlertDialogHeader>

          <AlertDialogFooter>
            <AlertDialogCancel>กลับไปแก้ไข</AlertDialogCancel>

            <AlertDialogAction
              onClick={() => {
                if (pendingSheet) {
                  openSheet(pendingSheet);
                }

                setPendingSheet(null);
              }}
            >
              ยืนยัน
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>


      {/* Delete confirmation */}
      <AlertDialog
        open={deleteSheet !== null}
        onOpenChange={(open) => {
          if (!open && !busy) {
            setDeleteSheet(null);
          }
        }}
      >
        <AlertDialogContent appearance="destructive">
          <AlertDialogHeader>
            <AlertDialogTitle>
              ต้องการลบเอกสารนี้หรือไม่?
            </AlertDialogTitle>

            <AlertDialogDescription>
              คุณกำลังจะลบเอกสารเลขที่{" "}
              {deleteSheet?.doc_no || "-"}
            </AlertDialogDescription>
          </AlertDialogHeader>

          <div className="space-y-2 text-center text-sm text-muted-foreground">
            <p>เอกสารนี้จะไม่แสดงในประวัติ</p>
          </div>

          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>
              ยกเลิก
            </AlertDialogCancel>

            <AlertDialogAction
              variant="destructive"
              disabled={
                busy ||
                loading ||
                Boolean(loadError) ||
                !deleteSheet
              }
              onClick={(event) => {
                event.preventDefault();
                void handleConfirmDelete();
              }}
            >
              {busy ? "กำลังลบ..." : "ลบเอกสาร"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

// NAN_LAB_ITECH_THEME_V1

"use client";

import { ConfirmDialog } from "@/src/components/factory/confirm-dialog";
import { DocumentEditBanner } from "@/src/components/factory/document-edit-banner";
import { canApplyNumberDate, type NumberReservation } from "@/src/lib/document-number/contract";
import { todayInBangkok } from "@/src/lib/date/thai-date";
import { useRef, useState } from "react";

import { PageHeader, DocumentViewActions } from "@/src/components/factory/patterns";

import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogAction,
  AlertDialogCancel,
} from "@/src/components/ui/alert-dialog";


import { useQcDocuments } from "@/src/features/qc-documents/use-qc-documents";

import {
  blankLabSheet,
  validateLabSheet,
  type LabSampleReceivingSheet,
  type LabSampleErrors,
} from "./lab_sample_receiving_domain";

import { LabSampleReceivingForm } from "./lab_sample_receiving_form";
import { LabSampleReceivingHistory } from "./lab_sample_receiving_history";
import { LabSampleReceivingDetail } from "./lab_sample_receiving_detail";
import { LabSampleReceivingPrint } from "./lab_sample_receiving_print";

/** A new form and its first row start on the day it is opened. */
const newSheetToday = (rowId: string) => {
  const sheet = blankLabSheet(rowId);
  return {
    ...sheet,
    doc_date: todayInBangkok(),
    rows: sheet.rows.map((row) => ({ ...row, sent_date: todayInBangkok() })),
  };
};

/* ---------------- types ---------------- */

type TabKey = "form" | "history";

type ActiveView = {
  id: string;
};

/* ---------------- initial state ---------------- */

const INITIAL_ROW_ID = "initial-lab-row";

/* ---------------- component ---------------- */

export function LabSampleReceivingWorkspace() {
  /* ---------------- document state ---------------- */

  const { records, persist, remove, loading, loadError, busy } = useQcDocuments<LabSampleReceivingSheet>("lab_sample_receiving");

  const [draft, setDraft] =
    useState<LabSampleReceivingSheet>(() =>
      newSheetToday(INITIAL_ROW_ID),
    );

  const [baseline, setBaseline] = useState(() =>
    JSON.stringify(newSheetToday(INITIAL_ROW_ID)),
  );

  /* ---------------- UI state ---------------- */

  const [tab, setTab] = useState<TabKey>("history");

  const [numberReservation, setNumberReservation] =
    useState<NumberReservation | null>(null);

  const [errors, setErrors] =
    useState<LabSampleErrors>({});

  const [message, setMessage] = useState("");

  const [pendingSheet, setPendingSheet] =
    useState<LabSampleReceivingSheet | null>(null);

  const [deleteSheet, setDeleteSheet] =
    useState<LabSampleReceivingSheet | null>(null);

  const [activeView, setActiveView] =
    useState<ActiveView | null>(null);
  const [printSheet, setPrintSheet] = useState<LabSampleReceivingSheet | null>(null);

  const errorSummaryRef = useRef<HTMLDivElement>(null);

  /* ---------------- derived state ---------------- */

  const isEditing = Boolean(draft.id);

  const hasUnsavedChanges =
    JSON.stringify(draft) !== baseline;

  const activeSheet = activeView
    ? records.find(
      (sheet) => sheet.id === activeView.id,
    ) ?? null
    : null;

  /* ---------------- open document ---------------- */

  function openSheet(sheet: LabSampleReceivingSheet) {
    const next = structuredClone(sheet);

    setNumberReservation(null);
    setDraft(next);
    setBaseline(JSON.stringify(next));

    setErrors({});
    setMessage("");
    setTab("form");
  }

  function requestOpenSheet(
    sheet: LabSampleReceivingSheet,
  ) {
    if (hasUnsavedChanges) {
      setPendingSheet(structuredClone(sheet));
      return;
    }

    openSheet(sheet);
  }

  /* ---------------- new document ---------------- */

  function handleNew() {
    requestOpenSheet(
      newSheetToday(crypto.randomUUID()),
    );
  }

  /* ---------------- save ---------------- */

  async function handleSave() {
    const validationErrors = validateLabSheet(draft);

    if (
      !draft.id &&
      (!numberReservation ||
        numberReservation.documentNo !== draft.doc_no ||
        numberReservation.documentDate !== draft.doc_date ||
        Date.parse(numberReservation.expiresAt) <= Date.now())
    ) {
      validationErrors.doc_no = draft.doc_no
        ? "เลขที่เอกสารหมดอายุ กรุณาล้างเลขแล้วสร้างใหม่"
        : "กรุณาสร้างเลขที่เอกสาร";
    }

    setErrors(validationErrors);

    if (Object.keys(validationErrors).length > 0) {
      setMessage(
        "ยังบันทึกไม่ได้ กรุณาตรวจสอบข้อมูลที่ระบุ",
      );

      errorSummaryRef.current?.focus();

      return;
    }

    try {
      const saved = await persist(draft, draft.id ? undefined : numberReservation?.id);
      setNumberReservation(null);
      setDraft(saved);

      setBaseline(JSON.stringify(saved));

      setErrors({});

      setMessage(
        "บันทึกเอกสารแล้ว",
      );

      setTab("history");
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "ไม่สามารถบันทึกได้",
      );
    }
  }

  /* ---------------- edit ---------------- */

  function handleEdit(sheet: LabSampleReceivingSheet) {
    setActiveView(null);
    requestOpenSheet(sheet);
  }

  /* ---------------- view ---------------- */

  function handleView(sheet: LabSampleReceivingSheet) {
    setActiveView({ id: sheet.id });
  }

  /* ---------------- print ---------------- */

  function handlePrint(sheet: LabSampleReceivingSheet) {
    setPrintSheet(current => current ?? sheet);
  }

  /* ---------------- delete ---------------- */

  async function handleDeleteConfirm() {
    if (!deleteSheet) {
      return;
    }

    const deletedId = deleteSheet.id;

    try { await remove(deletedId); }
    catch (error) {
      setMessage(error instanceof Error ? error.message : "ลบเอกสารไม่สำเร็จ");
      return;
    }

    if (draft.id === deletedId) {
      const next = newSheetToday(
        crypto.randomUUID(),
      );

      setDraft(next);
      setBaseline(JSON.stringify(next));

      setErrors({});
    }

    if (activeView?.id === deletedId) {
      setActiveView(null);
    }

    setDeleteSheet(null);

    setMessage(
      "ลบเอกสารจากรายการแล้ว",
    );
  }

  /* ---------------- render ---------------- */

  return (
    <div className="factory-itech-theme min-w-0 space-y-3 pt-3">
      {loading && <p role="status">กำลังโหลดเอกสาร…</p>}
      {loadError && <p role="alert" className="text-danger">{loadError} กรุณารีเฟรชหน้าเพื่อโหลดอีกครั้ง</p>}
      {tab === "form" && isEditing && (
        <DocumentEditBanner
          documentNumber={draft.doc_no || draft.id}
          unsaved={hasUnsavedChanges}
          disabled={busy}
          onCancel={() => {
            openSheet(newSheetToday(crypto.randomUUID()));
            setTab("history");
          }}
        />
      )}
      <fieldset disabled={busy} className="min-w-0">
        <PageHeader
          title="แบบบันทึกรับตัวอย่าง"
          description="จัดการเอกสารบันทึกการรับตัวอย่าง"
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
        <div className="min-w-0 space-y-4">

          {/* Message */}

          {message && (
            <p
              role="status"
              className="text-sm text-primary"
            >
              {message}
            </p>
          )}

          {/* Form Tab */}

          {tab === "form" && (<div className="min-w-0 space-y-4">
            {/* Error Summary */}

            {Object.keys(errors).length > 0 && (
              <div
                ref={errorSummaryRef}
                tabIndex={-1}
                role="alert"
                className="scroll-mt-20 rounded-lg border border-danger/30 bg-danger/5 p-4 outline-none"
              >
                <p className="font-medium text-danger">
                  กรุณาตรวจสอบข้อมูลต่อไปนี้
                </p>

                <ul className="mt-2 list-inside list-disc space-y-1 text-sm text-danger">
                  {Object.entries(errors).map(
                    ([key, error]) => (
                      <li key={key}>
                        {error}
                      </li>
                    ),
                  )}
                </ul>
              </div>
            )}

            {/* Form Component */}

            <LabSampleReceivingForm
              sheet={draft}
              errors={errors}
              onNumberApply={(reservation) => {
                if (draft.id || !canApplyNumberDate(draft.doc_date, reservation.documentDate)) return;
                setNumberReservation(reservation);
                setDraft((current) => ({ ...current, doc_no: reservation.documentNo, doc_date: reservation.documentDate }));
                setErrors((current) => Object.fromEntries(Object.entries(current).filter(([key]) => key !== "doc_no")));
              }}
              onNumberClear={() => {
                setNumberReservation(null);
                setDraft((current) => ({ ...current, doc_no: "" }));
              }}
              onChange={(nextSheet) => {
                // The number belongs to the document date's month.
                if (!draft.id && nextSheet.doc_date !== draft.doc_date) {
                  setNumberReservation(null);
                  nextSheet = { ...nextSheet, doc_no: "" };
                }
                setDraft(nextSheet);
                setMessage("");
              }}
              onSave={handleSave}
            // onReset={handleNew}
            />
          </div>)}

          {/* History Tab */}

          {tab === "history" && (<div className="min-w-0">
            <LabSampleReceivingHistory
              records={records}
              onEdit={handleEdit}
              onView={handleView}
              onPrint={handlePrint}
              onDelete={(sheet) =>
                setDeleteSheet(sheet)
              }
            />
          </div>)}
        </div>
      </fieldset>

      {/* Confirm Unsaved Changes */}

      <AlertDialog
        open={pendingSheet !== null}
        onOpenChange={(open) => {
          if (!open) {
            setPendingSheet(null);
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              ต้องการละทิ้งข้อมูลที่ยังไม่ได้บันทึก?
            </AlertDialogTitle>

            <AlertDialogDescription>
              คุณมีข้อมูลที่แก้ไขค้างอยู่
              หากดำเนินการต่อ
              การเปลี่ยนแปลงที่ยังไม่ได้บันทึกจะหายไป
            </AlertDialogDescription>
          </AlertDialogHeader>

          <AlertDialogFooter>
            <AlertDialogCancel>
              กลับไปแก้ไข
            </AlertDialogCancel>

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

      {/* Confirm Delete */}

      <ConfirmDialog
        live
        variant="destructive"
        open={deleteSheet !== null}
        onOpenChange={(open) => { if (!open) setDeleteSheet(null); }}
        title="ต้องการลบเอกสารนี้หรือไม่?"
        description={`คุณกำลังจะลบเอกสารเลขที่ ${deleteSheet?.doc_no || "-"}\nการลบนี้จะนำเอกสารออกจากประวัติ`}
        onConfirm={() => void handleDeleteConfirm()}
      />

      <LabSampleReceivingDetail
        sheet={activeSheet}
        onClose={() => setActiveView(null)}
        onEdit={handleEdit}
        onPrint={handlePrint}
      />
      {printSheet && (
        <LabSampleReceivingPrint
          key={printSheet.id}
          sheet={printSheet}
          onFinish={(error) => {
            setPrintSheet(null);
            if (error) setMessage(error);
          }}
        />
      )}
    </div>
  );
}

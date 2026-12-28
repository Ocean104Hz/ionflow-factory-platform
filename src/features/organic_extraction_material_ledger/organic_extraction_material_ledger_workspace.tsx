"use client";

import { DocumentEditBanner } from "@/src/components/factory/document-edit-banner";
import { canApplyNumberDate, numberMatchesDraft, type NumberReservation } from "@/src/lib/document-number/contract";
import { formatThaiDate, todayInBangkok } from "@/src/lib/date/thai-date";
import {
  OrganicLoadStatus,
  useOrganicDocuments,
} from "../organic-documents/use-organic-documents";
import { useEffect, useRef, useState } from "react";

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
  ORGANIC_EXTRACTION_MATERIAL_LEDGER_TITLE,
  blankOrganicExtractionMaterialLedgerSheet,
  normalizeOrganicExtractionMaterialLedgerSheet,
  validateOrganicExtractionMaterialLedgerSheet,
  type OrganicExtractionMaterialLedgerErrors,
  type OrganicExtractionMaterialLedgerSheet,
} from "./organic_extraction_material_ledger_domain";
import { OrganicExtractionMaterialLedgerForm } from "./organic_extraction_material_ledger_form";
import { OrganicExtractionMaterialLedgerHistory } from "./organic_extraction_material_ledger_history";
import { OrganicExtractionMaterialLedgerDetail } from "./organic_extraction_material_ledger_detail";

/** A new form starts on the day it is opened. */
const newSheetToday = () => ({
  ...blankOrganicExtractionMaterialLedgerSheet(),
  document_date: todayInBangkok(),
});

type TabKey = "form" | "history";
type MessageKind = "success" | "error";

type ActiveView = {
  id: string;
  print: boolean;
};

export function OrganicExtractionMaterialLedgerWorkspace() {
  const documents = useOrganicDocuments<OrganicExtractionMaterialLedgerSheet>(
    "organic_extraction_material_ledger",
  );
  const { records, busy, loading, loadError } = documents;
  const [draft, setDraft] = useState<OrganicExtractionMaterialLedgerSheet>(
    newSheetToday,
  );
  const [numberReservation, setNumberReservation] = useState<NumberReservation | null>(null);
  const [baseline, setBaseline] = useState(() =>
    JSON.stringify(newSheetToday()),
  );
  const [tab, setTab] = useState<TabKey>("history");
  const [errors, setErrors] = useState<OrganicExtractionMaterialLedgerErrors>(
    {},
  );
  const [message, setMessage] = useState("");
  const [messageKind, setMessageKind] = useState<MessageKind>("success");
  const [pendingSheet, setPendingSheet] =
    useState<OrganicExtractionMaterialLedgerSheet | null>(null);
  const [deleteSheet, setDeleteSheet] =
    useState<OrganicExtractionMaterialLedgerSheet | null>(null);
  const [activeView, setActiveView] = useState<ActiveView | null>(null);
  const errorSummaryRef = useRef<HTMLDivElement>(null);

  const isEditing = Boolean(draft.id);
  const hasUnsavedChanges = JSON.stringify(draft) !== baseline;
  const selectedSheet = activeView
    ? (records.find((sheet) => sheet.id === activeView.id) ?? null)
    : null;

  const activeSheet = selectedSheet
    ? normalizeOrganicExtractionMaterialLedgerSheet(selectedSheet)
    : null;

  useEffect(() => {
    if (Object.keys(errors).length > 0) {
      errorSummaryRef.current?.focus();
    }
  }, [errors]);

  function applyNumber(reservation: NumberReservation) {
    if (draft.id || !canApplyNumberDate(draft.document_date, reservation.documentDate)) return;
    setNumberReservation(reservation);
    setDraft((current) => ({ ...current, doc_no: reservation.documentNo, document_date: reservation.documentDate }));
    setErrors((current) => Object.fromEntries(Object.entries(current).filter(([key]) => key !== "doc_no")));
    setMessage("");
  }
  function clearNumber() {
    setNumberReservation(null);
    setDraft((current) => ({ ...current, doc_no: "" }));
  }
  /** A number belongs to its date, so changing the date of a new document drops it. */
  function changeDraft(next: OrganicExtractionMaterialLedgerSheet) {
    const dropNumber = !next.id && next.document_date !== draft.document_date;
    if (dropNumber) setNumberReservation(null);
    setDraft(dropNumber ? { ...next, doc_no: "" } : next);
  }
  function numberError(): string {
    if (draft.id || numberMatchesDraft(numberReservation, draft.doc_no, draft.document_date, "")) return "";
    return draft.doc_no ? "เลขที่เอกสารหมดอายุ กรุณาล้างเลขแล้วสร้างใหม่" : "กรุณาสร้างเลขที่เอกสาร";
  }

  function openSheet(sheet: OrganicExtractionMaterialLedgerSheet) {
    const next = structuredClone(
      normalizeOrganicExtractionMaterialLedgerSheet(sheet),
    );

    setDraft(next);
    setNumberReservation(null);
    setBaseline(JSON.stringify(next));
    setErrors({});
    setMessage("");
    setTab("form");
  }

  function requestOpenSheet(sheet: OrganicExtractionMaterialLedgerSheet) {
    if (hasUnsavedChanges) {
      setPendingSheet(structuredClone(sheet));
      return;
    }

    openSheet(sheet);
  }

  function handleNew() {
    requestOpenSheet(newSheetToday());
  }

  async function handleSave() {
    if (busy || loading || loadError) return;
    const validationErrors =
      validateOrganicExtractionMaterialLedgerSheet(draft);
    const invalidNumber = numberError();
    if (invalidNumber) validationErrors.doc_no = invalidNumber;
    setErrors(validationErrors);

    if (Object.keys(validationErrors).length > 0) {
      setMessageKind("error");
      setMessage("ยังบันทึกไม่ได้ กรุณาตรวจสอบข้อมูลที่ระบุ");
      setTab("form");
      return;
    }

    try {
      const saved = await documents.save(draft, draft.id ? undefined : numberReservation?.id);
      setNumberReservation(null);
      setDraft(saved);
      setBaseline(JSON.stringify(saved));
      setErrors({});
      setMessageKind("success");
      setMessage("บันทึกเอกสารเรียบร้อยแล้ว");
      setTab("history");
    } catch (error) {
      setMessageKind("error");
      setMessage(
        error instanceof Error ? error.message : "ไม่สามารถบันทึกข้อมูลได้",
      );
      setTab("form");
    }
  }

  function handleEdit(sheet: OrganicExtractionMaterialLedgerSheet) {
    setActiveView(null);
    requestOpenSheet(sheet);
  }

  function handleView(sheet: OrganicExtractionMaterialLedgerSheet) {
    setActiveView({ id: sheet.id, print: false });
  }

  function handlePrint(sheet: OrganicExtractionMaterialLedgerSheet) {
    setActiveView({ id: sheet.id, print: true });
  }

  async function handleDeleteConfirm() {
    if (!deleteSheet || busy || loading || loadError) {
      return;
    }

    const deletedId = deleteSheet.id;
    try {
      await documents.remove(deleteSheet);
    } catch (error) {
      setMessageKind("error");
      setMessage(
        error instanceof Error ? error.message : "ไม่สามารถลบเอกสารได้",
      );
      return;
    }

    if (draft.id === deletedId) {
      const next = newSheetToday();
      setDraft(next);
      setNumberReservation(null);
      setBaseline(JSON.stringify(next));
      setErrors({});
    }

    if (activeView?.id === deletedId) {
      setActiveView(null);
    }

    setDeleteSheet(null);
    setMessageKind("success");
    setMessage("ลบเอกสารออกจากประวัติแล้ว");
  }

  return (
    <div className="factory-itech-theme min-w-0 space-y-5">
      <OrganicLoadStatus {...documents} />
      {tab === "form" && isEditing && (
        <DocumentEditBanner
          label={draft.doc_no ? undefined : "กำลังแก้ไขเอกสารวันที่:"}
          documentNumber={draft.doc_no || formatThaiDate(draft.document_date) || draft.id}
          unsaved={hasUnsavedChanges}
          disabled={busy}
          onCancel={() => {
            openSheet(newSheetToday());
            setTab("history");
          }}
        />
      )}
      <PageHeader
        title={ORGANIC_EXTRACTION_MATERIAL_LEDGER_TITLE}
        description="บันทึกยอดยกมา รับเข้า จ่ายใช้ผลิต ปรับค่า และยอดคงเหลือวัตถุดิบต้มสกัด"
        actions={
          <DocumentViewActions
            showingForm={tab === "form"}
            onCreate={handleNew}
            unsaved={hasUnsavedChanges}
            onHistory={() => setTab("history")}
          />
        }
      />

      <div className="min-w-0">
        {message && (
          <p
            role={messageKind === "error" ? "alert" : "status"}
            className={
              messageKind === "error"
                ? "mt-3 text-sm text-danger"
                : "mt-3 text-sm text-primary"
            }
          >
            {message}
          </p>
        )}

        {tab === "form" && (
          <div className="mt-3 min-w-0 space-y-4">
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
                  {Object.entries(errors).map(([key, error]) => (
                    <li key={key}>{error}</li>
                  ))}
                </ul>
              </div>
            )}

            <fieldset
              disabled={busy || loading || Boolean(loadError)}
              className="min-w-0"
            >
              <OrganicExtractionMaterialLedgerForm
                sheet={draft}
                errors={errors}
                onChange={(nextSheet: OrganicExtractionMaterialLedgerSheet) => {
                  changeDraft(nextSheet);
                  setMessage("");
                  if (Object.keys(errors).length > 0) {
                    setErrors({});
                  }
                }}
                onSave={handleSave}
                onReset={handleNew}
                onNumberApply={applyNumber}
                onNumberClear={clearNumber}
              />
            </fieldset>
          </div>
        )}

        {tab === "history" && (
          <div className="mt-3 min-w-0">
            <OrganicExtractionMaterialLedgerHistory
              records={records}
              onEdit={handleEdit}
              onView={handleView}
              onPrint={handlePrint}
              onDelete={(sheet: OrganicExtractionMaterialLedgerSheet) =>
                setDeleteSheet(sheet)
              }
            />
          </div>
        )}
      </div>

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
              ข้อมูลที่แก้ไขค้างอยู่จะหายไปเมื่อเปิดเอกสารอื่นหรือเริ่มเอกสารใหม่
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
                void handleDeleteConfirm();
              }}
            >
              {busy ? "กำลังลบ..." : "ลบเอกสาร"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>


      <OrganicExtractionMaterialLedgerDetail
        sheet={activeSheet}
        print={activeView?.print ?? false}
        onClose={() => setActiveView(null)}
        onEdit={handleEdit}
        onPrint={handlePrint}
      />
    </div>
  );
}

"use client";

import { OrganicLoadStatus, useOrganicDocuments } from "../organic-documents/use-organic-documents";
import { useRef, useState } from "react";
import { canApplyNumberDate, type NumberReservation } from "@/src/lib/document-number/contract";

import { Button } from "@/src/components/ui/button";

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

import { DocumentViewActions,
  PageHeader,
} from "@/src/components/factory/patterns";


import {
  blankWipSheet,
  validateWipSheet,
  type WipReceivingIssuingSheet,
  type WipErrors,
} from "./wip_receiving_issuing_domain";

import { WipReceivingIssuingForm } from "./wip_receiving_issuing_form";
import { WipReceivingIssuingHistory } from "./wip_receiving_issuing_history";
import { WipReceivingIssuingDetail } from "./wip_receiving_issuing_detail";

/* ---------------- types ---------------- */

type TabKey = "form" | "history";

type MessageKind = "success" | "error";

type ActiveView = {
  id: string;
  print: boolean;
};

/* ---------------- component ---------------- */

export function WipReceivingIssuingWorkspace() {
  /* ---------------- document state ---------------- */

  const documents = useOrganicDocuments<WipReceivingIssuingSheet>("wip_receiving_issuing");
  const { records, busy, loading, loadError } = documents;
  const [numberReservation, setNumberReservation] = useState<NumberReservation | null>(null);
  const [draft, setDraft] =
    useState<WipReceivingIssuingSheet>(() =>
      blankWipSheet(),
    );

  const [baseline, setBaseline] = useState(() =>
    JSON.stringify(blankWipSheet()),
  );

  /* ---------------- UI state ---------------- */

  const [tab, setTab] = useState<TabKey>("history");

  const [errors, setErrors] =
    useState<WipErrors>({});

  const [message, setMessage] = useState("");
  const [messageKind, setMessageKind] = useState<MessageKind>("success");

  const [pendingSheet, setPendingSheet] =
    useState<WipReceivingIssuingSheet | null>(null);

  const [deleteSheet, setDeleteSheet] =
    useState<WipReceivingIssuingSheet | null>(null);

  const [activeView, setActiveView] =
    useState<ActiveView | null>(null);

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

  function openSheet(sheet: WipReceivingIssuingSheet) {
    const next = structuredClone(sheet);
    setNumberReservation(null);

    setDraft(next);
    setBaseline(JSON.stringify(next));

    setErrors({});
    setMessage("");
    setTab("form");
  }

  function requestOpenSheet(
    sheet: WipReceivingIssuingSheet,
  ) {
    if (hasUnsavedChanges) {
      setPendingSheet(structuredClone(sheet));
      return;
    }

    openSheet(sheet);
  }

  /* ---------------- new document ---------------- */

  function handleNew() {
    requestOpenSheet(blankWipSheet());
  }

  /* ---------------- save ---------------- */

  async function handleSave() {
    if (busy || loading || loadError) return;
    const validationErrors = validateWipSheet(draft);
    if (!draft.id && (!numberReservation || numberReservation.documentNo !== draft.doc_no ||
      numberReservation.documentDate !== draft.document_date || Date.parse(numberReservation.expiresAt) <= Date.now())) {
      validationErrors.doc_no = "กรุณาสร้างและจองเลขเอกสารก่อนบันทึก";
    }

    setErrors(validationErrors);

    if (Object.keys(validationErrors).length > 0) {
      setMessageKind("error");
      setMessage(
        "ยังบันทึกไม่ได้ กรุณาตรวจสอบข้อมูลที่ระบุ",
      );

      errorSummaryRef.current?.focus();

      return;
    }

    try {
      const saved = await documents.save(draft, draft.id ? undefined : numberReservation?.id);
      setNumberReservation(null);
      setDraft(saved);

      setBaseline(JSON.stringify(saved));

      setErrors({});

      setMessageKind("success");
      setMessage(
        "บันทึกเอกสารเรียบร้อยแล้ว",
      );

      setTab("history");
    } catch (error) {
      setMessageKind("error");
      setMessage(
        error instanceof Error
          ? error.message
          : "ไม่สามารถบันทึกข้อมูลได้",
      );
    }
  }

  /* ---------------- edit ---------------- */

  function handleEdit(sheet: WipReceivingIssuingSheet) {
    setActiveView(null);
    requestOpenSheet(sheet);
  }

  /* ---------------- view ---------------- */

  function handleView(sheet: WipReceivingIssuingSheet) {
    setActiveView({
      id: sheet.id,
      print: false,
    });
  }

  /* ---------------- print ---------------- */

  function handlePrint(sheet: WipReceivingIssuingSheet) {
    setActiveView({
      id: sheet.id,
      print: true,
    });
  }

  /* ---------------- delete ---------------- */

  async function handleDeleteConfirm() {
    if (!deleteSheet || busy || loading || loadError) {
      return;
    }

    const deletedId = deleteSheet.id;

    try {
      await documents.remove(deleteSheet);
    } catch (error) {
      setMessageKind("error");
      setMessage(error instanceof Error ? error.message : "ไม่สามารถลบเอกสารได้");
      return;
    }

    if (draft.id === deletedId) {
      const next = blankWipSheet();

      setDraft(next);
      setBaseline(JSON.stringify(next));

      setErrors({});
    }

    if (activeView?.id === deletedId) {
      setActiveView(null);
    }

    setDeleteSheet(null);

    setMessageKind("success");
    setMessage(
      "ลบเอกสารออกจากประวัติแล้ว",
    );
  }

  /* ---------------- render ---------------- */

  return (
    <div className="factory-itech-theme min-w-0 space-y-5">
      <OrganicLoadStatus {...documents} />
      {/* Page Header */}

      <PageHeader
        title="บันทึกการรับ-จ่าย WIP"
        description="จัดการเอกสารรับ-จ่าย WIP รายวัน"
        actions={<DocumentViewActions showingForm={tab === "form"} createLabel="สร้างใบรับ-จ่าย WIP" disabled={busy} onCreate={handleNew} onHistory={() => setTab("history")} />}
      />

      <div className="min-w-0">


        {/* Message */}

        {message && (
          <p
            role={messageKind === "error" ? "alert" : "status"}
            className={messageKind === "error" ? "text-sm text-danger" : "text-sm text-primary"}
          >
            {message}
          </p>
        )}

        {/* Form Tab */}

        {tab === "form" && (<div className="mt-3 min-w-0 space-y-4">
          {isEditing && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-warning/30 bg-warning/5 px-4 py-3">
              <div className="text-sm text-foreground">
                กำลังแก้ไขแบบบันทึก
                <span className="ml-2 font-semibold">
                  {draft.doc_no || draft.id}
                </span>
              </div>

              <Button
                type="button"
                variant="outline"
                onClick={handleNew}
              >
                สร้างแบบบันทึกใหม่
              </Button>
            </div>
          )}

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

          <fieldset disabled={busy || loading || Boolean(loadError)} className="min-w-0">
            <WipReceivingIssuingForm
              sheet={draft}
              errors={errors}
              numberReservation={numberReservation}
              disabled={busy || loading || Boolean(loadError)}
              onNumberApply={(reservation) => {
                if (draft.id || !canApplyNumberDate(draft.document_date, reservation.documentDate)) return;
                setNumberReservation(reservation);
                setDraft(current => ({ ...current, doc_no: reservation.documentNo, document_date: reservation.documentDate }));
                setErrors(current => Object.fromEntries(Object.entries(current).filter(([key]) => key !== "doc_no" && key !== "document_date")));
                setMessage("");
              }}
              onChange={(nextSheet) => {
                if (!draft.id && nextSheet.document_date !== draft.document_date) {
                  setNumberReservation(null);
                  setDraft({ ...nextSheet, doc_no: "" });
                } else {
                  setDraft(nextSheet);
                }
                setMessage("");
              }}
              onSave={handleSave}
              onReset={handleNew}
            />
          </fieldset>
        </div>)}

        {/* History Tab */}

        {tab === "history" && (<div className="mt-3 min-w-0">
          <WipReceivingIssuingHistory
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

      {/* Confirm Unsaved Changes */}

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

      <AlertDialog
        open={deleteSheet !== null}
        onOpenChange={(open) => {
          if (!open) {
            setDeleteSheet(null);
          }
        }}
      >
        <AlertDialogContent className="factory-itech-theme">
          <AlertDialogHeader>
            <AlertDialogTitle>
              ต้องการลบแบบบันทึกนี้หรือไม่?
            </AlertDialogTitle>

            <AlertDialogDescription>
              เอกสารนี้จะไม่แสดงในประวัติ
              และไม่สามารถเรียกคืนจากสถานะปัจจุบันได้
            </AlertDialogDescription>
          </AlertDialogHeader>

          <AlertDialogFooter>
            <AlertDialogCancel>
              ยกเลิก
            </AlertDialogCancel>

            <AlertDialogAction
              disabled={busy || loading || Boolean(loadError)} onClick={() => void handleDeleteConfirm()}
            >
              ยืนยันการลบ
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* View / Print Modal */}

      <WipReceivingIssuingDetail
        sheet={activeSheet}
        print={activeView?.print ?? false}
        onClose={() => setActiveView(null)}
        onEdit={handleEdit}
        onPrint={handlePrint}
      />
    </div>
  );
}

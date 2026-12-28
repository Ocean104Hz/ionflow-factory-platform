
"use client";

import { DocumentEditBanner } from "@/src/components/factory/document-edit-banner";
import { canApplyNumberDate, type NumberReservation } from "@/src/lib/document-number/contract";
import { useRef, useState, useSyncExternalStore } from "react";
import { Button } from "@/src/components/ui/button";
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
  newLogDraft,
  validateLog,
  type SubmissionLog,
  type LogErrors,
} from "./submission_log_domain";

import { SubmissionLogSections } from "./submission_log_form";
import { SubmissionLogHistory } from "./submission_log_history";
import { SubmissionLogDetail } from "./submission_log_detail";
import { SubmissionLogPrintRequest } from "./submission_log_print";

// NAN_SAMPLE_LOG_DEFAULT_DATES_V6
const subscribeToHydration = () => () => {};
const getClientSnapshot = () => true;
const getServerSnapshot = () => false;

export function SubmissionLogWorkspace() {
  const hydrated = useSyncExternalStore(
    subscribeToHydration,
    getClientSnapshot,
    getServerSnapshot,
  );

  return hydrated
    ? <SubmissionLogWorkspaceContent />
    : <p role="status">กำลังโหลดเอกสาร…</p>;
}

function SubmissionLogWorkspaceContent() {
  const {
    records,
    persist,
    remove,
    loading,
    loadError,
    busy,
  } = useQcDocuments<SubmissionLog>("sample_submission_log");

  const [row, setRow] = useState(newLogDraft);
  const [numberReservation, setNumberReservation] = useState<NumberReservation | null>(null);
  const [baseline, setBaseline] = useState(
    () => JSON.stringify(row),
  );

  const [tab, setTab] = useState("history");
  const [errors, setErrors] = useState<LogErrors>({});
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState<SubmissionLog | null>(null);

  const [view, setView] = useState<{
    id: string;
  } | null>(null);
  const [printRow, setPrintRow] = useState<SubmissionLog | null>(null);

  const summary = useRef<HTMLDivElement>(null);

  function open(r: SubmissionLog) {
    setNumberReservation(null);
    setRow(structuredClone(r));
    setBaseline(JSON.stringify(r));
    setErrors({});
    setMessage("");
    setTab("form");
  }

  function request(r: SubmissionLog) {
    if (JSON.stringify(row) !== baseline) {
      setPending(r);
    } else {
      open(r);
    }
  }

  function changeTab(value: string) {
    if (busy || loading || loadError) return;

    // Refresh only an untouched NEW draft when re-entering the form.
    // Existing or user-edited drafts must never be reset automatically.
    if (
      value === "form" &&
      tab !== "form" &&
      !row.id &&
      JSON.stringify(row) === baseline
    ) {
      const next = newLogDraft();
      setRow(next);
      setBaseline(JSON.stringify(next));
    }

    setTab(value);
  }

  async function save() {
    const issues = validateLog(row, records);
    if (!row.id && (!numberReservation || numberReservation.documentNo !== row.doc_no || numberReservation.documentDate !== row.doc_date || Date.parse(numberReservation.expiresAt) <= Date.now())) {
      issues.doc_no = row.doc_no ? "เลขที่เอกสารหมดอายุ กรุณาล้างเลขแล้วสร้างใหม่" : "กรุณาสร้างเลขที่เอกสาร";
    }
    setErrors(issues);

    if (Object.keys(issues).length) {
      setMessage("ยังบันทึกไม่ได้ กรุณาแก้ไขช่องที่ระบุ");
      summary.current?.focus();
      return;
    }

    try {
      await persist(row, row.id ? undefined : numberReservation?.id);
      setNumberReservation(null);

      const next = newLogDraft();

      setRow(next);
      setBaseline(JSON.stringify(next));
      setErrors({});
      setTab("history");
      setMessage("บันทึกเอกสารแล้ว");
    } catch (e) {
      setMessage(
        e instanceof Error
          ? e.message
          : "บันทึกเอกสารไม่ได้",
      );
    }
  }

  return (
    <div className="min-w-0 space-y-5 pt-3">
      {tab === "form" && row.id && (
        <DocumentEditBanner
          documentNumber={row.doc_no}
          unsaved={JSON.stringify(row) !== baseline}
          disabled={busy}
          onCancel={() => {
            open(newLogDraft());
            setTab("history");
          }}
        />
      )}
      <PageHeader
        title="แบบบันทึกการนำส่งตัวอย่างวิเคราะห์"
        description="จัดการเอกสารการนำส่งตัวอย่างวิเคราะห์"
        actions={
          <DocumentViewActions
            showingForm={tab === "form"}
            disabled={busy || loading || !!loadError}
            onCreate={() => changeTab("form")}
            unsaved={JSON.stringify(row) !== baseline}
            onHistory={() => {
              // Close a saved document, so "สร้างเอกสาร" starts a blank one.
              if (row.id) open(newLogDraft());
              changeTab("history");
            }}
          />
        }
      />

      {loading && (
        <p role="status">กำลังโหลดเอกสาร…</p>
      )}

      {loadError && (
        <p role="alert" className="text-danger">
          {loadError} กรุณารีเฟรชหน้าเพื่อโหลดอีกครั้ง
        </p>
      )}

      <fieldset disabled={busy} className="min-w-0">
        <div className="min-w-0 space-y-4">
          <p
            role="status"
            className="text-sm text-primary empty:hidden"
          >
            {message}
          </p>

          {tab === "form" && (
            <form
              noValidate
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                void save();
              }}
            >
              <div
                ref={summary}
                tabIndex={-1}
                className="scroll-mt-20 outline-none"
              >
                {Object.keys(errors).length > 0 && (
                  <div
                    role="alert"
                    className="rounded-lg border border-danger/30 bg-danger/5 p-4 text-danger"
                  >
                    <p className="font-medium">
                      ยังบันทึกไม่ได้ กรุณาแก้ไขข้อมูลต่อไปนี้
                    </p>

                    <ul className="mt-2 list-inside list-disc text-sm">
                      {Object.entries(errors).map(([key, error]) => (
                        <li key={key}>
                          <a
                            className="underline"
                            href={`#log-${key}`}
                          >
                            {error}
                          </a>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>

              <SubmissionLogSections
                row={row}
                errors={errors}
                disabled={busy}
                onNumberApply={(reservation) => {
                  if (row.id || !canApplyNumberDate(row.doc_date ?? "", reservation.documentDate)) return;
                  setNumberReservation(reservation);
                  setRow(current => ({ ...current, doc_no: reservation.documentNo, doc_date: reservation.documentDate }));
                  setErrors(current => Object.fromEntries(Object.entries(current).filter(([key]) => key !== "doc_no")));
                }}
                onNumberClear={() => {
                  setNumberReservation(null);
                  setRow(current => ({ ...current, doc_no: "" }));
                }}
                onChange={(r) => {
                  if (!row.id && r.doc_date !== row.doc_date) {
                    setNumberReservation(null);
                    r = { ...r, doc_no: "" };
                  }
                  setRow(r);
                  setMessage("");
                }}
              />

              <div className="flex flex-wrap justify-end gap-2">
                <Button
                  type="submit"
                  disabled={busy || loading || !!loadError}
                  className="bg-[#173b63] text-white hover:bg-[#173b63]/90"
                >
                  บันทึก
                </Button>
              </div>
            </form>
          )}

          {tab === "history" && (
            <SubmissionLogHistory
              records={records}
              onEdit={request}
              onView={(r) => setView({ id: r.id })}
              onPrint={(r) => setPrintRow((current) => current ?? r)}
              onDelete={async (r) => {
                try {
                  await remove(r.id);
                } catch (error) {
                  setMessage(
                    error instanceof Error
                      ? error.message
                      : "ลบเอกสารไม่สำเร็จ",
                  );
                  return;
                }

                if (row.id === r.id) {
                  open(newLogDraft());
                }

                if (view?.id === r.id) {
                  setView(null);
                }

                setMessage("ลบเอกสารจากรายการแล้ว");
              }}
            />
          )}
        </div>
      </fieldset>

      <AlertDialog
        open={!!pending}
        onOpenChange={(open) => {
          if (!open) setPending(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              ละทิ้งข้อมูลที่ยังไม่บันทึก?
            </AlertDialogTitle>

            <AlertDialogDescription>
              การเปิดหรือล้างแบบฟอร์มจะทิ้งการแก้ไขปัจจุบัน
              ไม่มีการบันทึกอัตโนมัติ
              การสลับแท็บอย่างเดียวไม่ล้างข้อมูล
            </AlertDialogDescription>
          </AlertDialogHeader>

          <AlertDialogFooter>
            <AlertDialogCancel>
              กลับไปแก้ไข
            </AlertDialogCancel>

            <AlertDialogAction
              onClick={() => {
                if (pending) open(pending);
                setPending(null);
              }}
            >
              ยืนยันละทิ้งข้อมูล
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <SubmissionLogDetail
        row={records.find((r) => r.id === view?.id) ?? null}
        onClose={() => setView(null)}
      />
      {printRow && (
        <SubmissionLogPrintRequest
          key={printRow.id}
          row={printRow}
          onFinish={(error) => {
            setPrintRow(null);
            if (error) setMessage(error);
          }}
        />
      )}
    </div>
  );
}

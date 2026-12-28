
"use client";

import { DocumentEditBanner } from "@/src/components/factory/document-edit-banner";
import { todayInBangkok } from "@/src/lib/date/thai-date";
import { useState } from "react";
import { canApplyNumberDate, type NumberReservation } from "@/src/lib/document-number/contract";
import { PageHeader, DocumentViewActions } from "@/src/components/factory/patterns";
import { useLocalTablePreview } from "@/src/components/factory/use-local-table-preview";
import { localNCExamples } from "@/src/features/qc-documents/local-history-examples";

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
import { blankNC, validateNC } from "./nc-report-mock-helpers";
import type { NCReport, NCErrors } from "./nc-report-types";
import { NCReportForm } from "./nc-report-form";
import { NCReportHistory } from "./nc-report-history";
import { NCReportDetail } from "./nc-report-detail";
import { NCReportPrintPreview } from "./nc-report-print-preview";

/** A new form starts on the day it is opened. */
const newNCToday = () => ({
  ...blankNC(),
  doc_date: todayInBangkok(),
});

export function NCReportWorkspace() {
  const {
    records,
    persist,
    remove,
    loading,
    loadError,
    busy,
  } = useQcDocuments<NCReport>("nc_reports");

  const localPreview =
    useLocalTablePreview() &&
    !loading &&
    !loadError &&
    records.length === 0;

  const historyRecords = localPreview
    ? localNCExamples
    : records;

  const [report, setReport] = useState(newNCToday);
  const [numberReservation, setNumberReservation] = useState<NumberReservation | null>(null);

  const [baseline, setBaseline] = useState(
    () => JSON.stringify(newNCToday()),
  );

  const [tab, setTab] = useState("history");
  const [errors, setErrors] = useState<NCErrors>({});
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState<NCReport | null>(null);
  const [viewId, setViewId] = useState<string | null>(null);
  const [printId, setPrintId] = useState<string | null>(null);

  const dirty = JSON.stringify(report) !== baseline;

  function open(r: NCReport) {
    setNumberReservation(null);
    setReport(structuredClone(r));
    setBaseline(JSON.stringify(r));
    setErrors({});
    setMessage("");
    setTab("form");
  }

  function request(r: NCReport) {
    if (dirty) {
      setPending(r);
    } else {
      open(r);
    }
  }

  function changeTab(value: string) {
    if (busy || loading || loadError) return;

    if (value === "form" && tab !== "form") {
      request(newNCToday());
    } else if (value === "history") {
      setTab("history");
    }
  }

  async function save() {
    const nextErrors = validateNC(report, records);

    setErrors(nextErrors);

    if (Object.keys(nextErrors).length) {
      setMessage("กรุณาแก้ไขข้อมูลที่ระบุก่อนบันทึก");
      return;
    }

    if (!report.id && (!numberReservation || numberReservation.documentNo !== report.doc_no || numberReservation.documentDate !== report.doc_date || Date.parse(numberReservation.expiresAt) <= Date.now())) {
      setErrors({ doc_no: "กรุณาจองเลขเอกสารใหม่ก่อนบันทึก" });
      setMessage("เลขเอกสารไม่ได้จองหรือหมดอายุแล้ว");
      return;
    }

    try {
      await persist(report, report.id ? undefined : numberReservation?.id);

      const next = newNCToday();

      setNumberReservation(null);
      setReport(next);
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
      {tab === "form" && report.id && (
        <DocumentEditBanner
          documentNumber={report.doc_no}
          unsaved={dirty}
          disabled={busy}
          onCancel={() => {
            open(newNCToday());
            setTab("history");
          }}
        />
      )}
      <PageHeader
        title="ใบรายงาน NC"
        description="จัดการเอกสารรายงานผลิตภัณฑ์ที่ไม่เป็นไปตามข้อกำหนด"
        actions={
          <DocumentViewActions
            showingForm={tab === "form"}
            disabled={busy || loading || !!loadError}
            onCreate={() => changeTab("form")}
            unsaved={dirty}
            onHistory={() => changeTab("history")}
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
            <NCReportForm
              report={report}
              errors={errors}
              disabled={busy || loading || !!loadError}
              numberReservation={numberReservation}
              onNumberApply={(reservation) => {
                if (report.id || !canApplyNumberDate(report.doc_date, reservation.documentDate)) return;
                setNumberReservation(reservation);
                setReport(current => ({ ...current, doc_no: reservation.documentNo, doc_date: reservation.documentDate }));
                setErrors(current => ({ ...current, doc_no: undefined, doc_date: undefined }));
                setMessage("");
              }}
              onChange={(r) => {
                if (!report.id && r.doc_date !== report.doc_date) {
                  setNumberReservation(null);
                  setReport({ ...r, doc_no: "" });
                } else {
                  setReport(r);
                }
                setMessage("");
              }}
              onSave={save}
              onCancel={() => request(newNCToday())}
            />
          )}

          {tab === "history" && (
            <div className="min-w-0">
              {localPreview && (
                <p className="mb-3 text-sm text-muted-foreground">
                  ข้อมูลทดสอบบนเครื่อง · ดูและพิมพ์ตัวอย่างได้
                </p>
              )}

              <NCReportHistory
                records={historyRecords}
                readOnly={localPreview}
                onEdit={(r) => {
                  if (localPreview) return;
                  request(r);
                }}
                onView={(r) => setViewId(r.id)}
                onPrint={(r) => setPrintId(current => current ?? r.id)}
                onDelete={async (r) => {
                  if (localPreview) return;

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

                  if (report.id === r.id) {
                    open(newNCToday());
                  }

                  if (viewId === r.id) {
                    setViewId(null);
                  }

                  if (printId === r.id) {
                    setPrintId(null);
                  }

                  setMessage("ลบเอกสารจากรายการแล้ว");
                }}
              />
            </div>
          )}
        </div>
      </fieldset>

      <AlertDialog
        open={!!pending}
        onOpenChange={(v) => {
          if (!v) setPending(null);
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

      <NCReportDetail
        report={
          historyRecords.find((r) => r.id === viewId) ?? null
        }
        onClose={() => setViewId(null)}
      />

      <NCReportPrintPreview
        report={
          historyRecords.find((r) => r.id === printId) ?? null
        }
        isSample={localPreview}
        onClose={(error) => {
          setPrintId(null);
          if (error) setMessage(error);
        }}
      />
    </div>
  );
}

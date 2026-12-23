"use client";

import { useRef, useState } from "react";
import { Printer } from "lucide-react";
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
import { Button } from "@/src/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/src/components/ui/dialog";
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

type TabKey = "form" | "history";

const INITIAL_DOCUMENT_KEY = "effervescent-initial";

const PRINT_PAGE_STYLE = `
  @page {
    size: A4 portrait;
    margin: 10mm;
  }
`;

export function EffervescentMaterialLedgerWorkspace() {
  const documents = useOrganicDocuments<EffervescentMaterialLedgerSheet>(
    "effervescent_material_ledger",
  );

  const { records, busy, loading, loadError } = documents;

  const [draft, setDraft] = useState<EffervescentMaterialLedgerSheet>(() =>
    createBlankEffervescentMaterialLedgerSheet(INITIAL_DOCUMENT_KEY),
  );

  const [baseline, setBaseline] = useState(() =>
    JSON.stringify(
      createBlankEffervescentMaterialLedgerSheet(INITIAL_DOCUMENT_KEY),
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

  const [activePrintId, setActivePrintId] = useState<string | null>(null);

  // Print state
  const [printing, setPrinting] = useState(false);
  const [printError, setPrintError] = useState("");

  const paperRef = useRef<HTMLDivElement>(null);

  const hasUnsavedChanges = JSON.stringify(draft) !== baseline;

  const activeDetailSheet = activeDetailId
    ? (records.find((sheet) => sheet.id === activeDetailId) ?? null)
    : null;

  const activePrintSheet = activePrintId
    ? (records.find((sheet) => sheet.id === activePrintId) ?? null)
    : null;

  // React-to-print 3.3.0
  const handlePrint = useReactToPrint({
    contentRef: paperRef,

    documentTitle: EFFERVESCENT_MATERIAL_LEDGER_DOCUMENT.title,

    pageStyle: PRINT_PAGE_STYLE,

    onBeforePrint: async () => {
      setPrintError("");
      setPrinting(true);
    },

    onAfterPrint: () => {
      setPrinting(false);
    },

    onPrintError: () => {
      setPrinting(false);
      setPrintError("ไม่สามารถพิมพ์เอกสารได้ กรุณาลองใหม่อีกครั้ง");
    },
  });

  function openSheet(sheet: EffervescentMaterialLedgerSheet) {
    const next = structuredClone(sheet);

    setDraft(next);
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
      createBlankEffervescentMaterialLedgerSheet(crypto.randomUUID()),
    );
  }

  async function handleSave() {
    if (busy || loading || loadError) return;

    try {
      const saved = await documents.save(draft);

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
    setActivePrintId(null);
    requestOpenSheet(sheet);
  }

  function handleView(sheet: EffervescentMaterialLedgerSheet) {
    setActivePrintId(null);
    setActiveDetailId(sheet.id);
  }

  function handlePrintPreview(sheet: EffervescentMaterialLedgerSheet) {
    setPrintError("");
    setActiveDetailId(null);
    setActivePrintId(sheet.id);
  }

  function handlePrintOpenChange(open: boolean) {
    if (printing) return;

    if (!open) {
      setPrintError("");
      setActivePrintId(null);
    }
  }

  function handlePrintClick() {
    if (printing) return;

    if (!activePrintSheet || !paperRef.current) {
      setPrintError("ไม่พบเอกสารสำหรับพิมพ์");
      return;
    }

    setPrintError("");
    setPrinting(true);

    handlePrint();
  }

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
      const next = createBlankEffervescentMaterialLedgerSheet(
        crypto.randomUUID(),
      );

      setDraft(next);
      setBaseline(JSON.stringify(next));
    }

    setActiveDetailId(null);
    setActivePrintId(null);
    setDeleteSheet(null);
    setMessageError(false);
    setMessage("ลบเอกสารออกจากประวัติแล้ว");
  }

  return (
    <div className="factory-itech-theme min-w-0 space-y-5">
      <OrganicLoadStatus {...documents} />

      <PageHeader
        title="บันทึกการรับ - จ่าย วัตถุดิบเม็ดฟู่"
        description="แบบบันทึกวัตถุดิบเม็ดฟู่ตามเอกสาร FR-P2-36/Rev.00"
        actions={
          <DocumentViewActions
            showingForm={tab === "form"}
            createLabel="สร้างแบบบันทึกใหม่"
            disabled={busy || loading || !!loadError}
            onCreate={handleNew}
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
            {draft.id && (
              <div className="rounded-lg border border-warning/30 bg-warning/5 px-4 py-3 text-sm">
                กำลังแก้ไขเอกสาร{" "}
                <span className="break-all font-semibold">{draft.id}</span>
              </div>
            )}

            <fieldset
              disabled={busy || loading || Boolean(loadError)}
              className="min-w-0"
            >
              <EffervescentMaterialLedgerForm
                sheet={draft}
                onChange={(next) => {
                  setDraft(next);
                  setMessage("");
                }}
                onSave={handleSave}
                onReset={handleNew}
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

      {/* Print preview */}
      <Dialog
        open={activePrintId !== null}
        onOpenChange={handlePrintOpenChange}
      >
        <DialogContent
          showCloseButton={false}
          variant="preview"
          className="factory-itech-theme sm:max-w-330"
          onEscapeKeyDown={(event) => {
            if (printing) {
              event.preventDefault();
            }
          }}
          onInteractOutside={(event) => {
            if (printing) {
              event.preventDefault();
            }
          }}
        >
          <DialogHeader className="shrink-0">
            <DialogTitle>ตัวอย่างเอกสารก่อนพิมพ์</DialogTitle>

            <DialogDescription>
              แบบฟอร์ม FR-P2-36/Rev.00 · กระดาษ A4 แนวตั้ง
            </DialogDescription>
          </DialogHeader>

          {/* Printable document */}
          <div
            role="region"
            tabIndex={0}
            aria-label="ตัวอย่างเอกสารก่อนพิมพ์"
            className="min-h-0 flex-1 overflow-auto rounded-lg border border-border bg-muted/20 p-3"
          >
            {activePrintSheet ? (
              <div ref={paperRef} className="min-w-max print:min-w-0">
                <EffervescentMaterialLedgerPaper sheet={activePrintSheet} />
              </div>
            ) : (
              <p className="p-6 text-sm text-muted-foreground">
                ไม่พบเอกสารสำหรับพิมพ์
              </p>
            )}
          </div>

          {/* Print error */}
          {printError && (
            <p role="alert" className="shrink-0 text-sm text-destructive">
              {printError}
            </p>
          )}

          {/* Print actions */}
          <DialogFooter className="shrink-0 gap-2">
            <DialogClose asChild>
              <Button type="button" variant="outline" disabled={printing}>
                ปิด
              </Button>
            </DialogClose>

            <Button
              type="button"
              onClick={handlePrintClick}
              disabled={!activePrintSheet || printing}
            >
              <Printer className="size-4" aria-hidden="true" />

              {printing ? "กำลังเตรียมเอกสาร..." : "พิมพ์เอกสาร"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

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
              {deleteSheet?.id ?? ""}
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

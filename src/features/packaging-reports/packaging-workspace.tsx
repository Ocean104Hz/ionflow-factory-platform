"use client";
import { DocumentEditBanner } from "@/src/components/factory/document-edit-banner";
import { todayInBangkok } from "@/src/lib/date/thai-date";
import { useState } from "react";
import { DocumentNumberGeneratorDialog } from "@/src/components/factory/document-number-generator";
import type { NumberReservation } from "@/src/lib/document-number/contract";
import { Button } from "@/src/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  DialogClose,
} from "@/src/components/ui/dialog";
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
  SectionCard,
  InfoGrid,
  InfoRow,
  StatusBadge,
} from "@/src/components/factory/patterns";
import {
  newReport,
  recordLabel,
  thaiDate,
  type PackagingReport,
} from "./packaging-domain";
import { packagingProfiles } from "./packaging-profiles";
import { PackagingForm, PackagingSetContent } from "./packaging-form";
import { PackagingHistory } from "./packaging-history";
import { PackagingPrintPreview } from "./packaging-print-preview";
import { usePackaging } from "./packaging-provider";
import { PackagingLoadStatus } from "./packaging-client";

/** A new form starts on the day it is opened. */
const newReportToday = () => ({
  ...newReport(),
  documentDate: todayInBangkok(),
});
export function PackagingWorkspace() {
  const { records, loading, error, retry, busy } = usePackaging();
  const [tab, setTab] = useState("history"),
    [editorSession, setEditorSession] = useState(0),
    [report, setReport] = useState(newReportToday),
    [baseline, setBaseline] = useState(() => JSON.stringify(newReportToday())),
    [viewId, setViewId] = useState<string | null>(null),
    [pending, setPending] = useState<PackagingReport | null>(null);
  const [numberOpen, setNumberOpen] = useState(false);
  const [numberReservation, setNumberReservation] = useState<NumberReservation | null>(null);
  const viewed = records.find((r) => r.id === viewId),
    dirty = JSON.stringify(report) !== baseline;
  function open(r: PackagingReport) {
    setNumberReservation(null);
    setEditorSession((session) => session + 1);
    setReport(structuredClone(r));
    setBaseline(JSON.stringify(r));
    setViewId(null);
    setTab("form");
  }
  const request = (r: PackagingReport) => {
    if (dirty) setPending(r);
    else open(r);
  };
  return (
    <div className="min-w-0 space-y-5">
      {tab === "form" && report.id && records.some((r) => r.id === report.id) && (
        <DocumentEditBanner
          documentNumber={report.documentNumber}
          unsaved={dirty}
          disabled={busy}
          onCancel={() => {
            open(newReportToday());
            setTab("history");
          }}
        />
      )}
      <PageHeader
        title="ใบรายงานการบรรจุปุ๋ยอินทรีย์"
        description="บันทึกผลตรวจบรรจุ Load Cell และเทียบเครื่องชั่ง"
        actions={<DocumentViewActions showingForm={tab === "form"} disabled={busy || loading || !!error} onCreate={() => request(newReportToday())} unsaved={dirty} onHistory={() => setTab("history")} />}
      />
      <PackagingLoadStatus loading={loading} error={error} retry={retry} />
      <div className="min-w-0">

        {tab === "form" && (<div className="mt-5 min-w-0">
          {report.id && !records.some((r) => r.id === report.id) ? (
            <SectionCard title="รายงานนี้ถูกลบแล้ว">
              <Button onClick={() => open(newReportToday())}>
                เปิดแบบฟอร์มใหม่
              </Button>
            </SectionCard>
          ) : (
            <PackagingForm
              key={editorSession}
              report={report}
              numberReservation={numberReservation}
              onGenerateNumber={() => { if (!report.id) setNumberOpen(true); }}
              onChange={(next) => { if (!report.id && next.documentDate !== report.documentDate) setNumberReservation(null); setReport(next); }}
              onSaved={(r) => {
                setReport(r);
                setBaseline(JSON.stringify(r));
              }}
            />
          )}
        </div>)}
        {tab === "history" && (<div className="mt-5 min-w-0">
          <PackagingHistory onEdit={request} onView={(r) => setViewId(r.id)} />
        </div>)}
      </div>
      <AlertDialog
        open={pending !== null}
        onOpenChange={(v) => {
          if (!v) setPending(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>มีข้อมูลที่ยังไม่บันทึก</AlertDialogTitle>
            <AlertDialogDescription>
              การเปิดแบบฟอร์มอื่นจะละทิ้งข้อมูลที่ยังไม่บันทึกในหน้านี้
              ไม่มีการบันทึกอัตโนมัติ
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>กลับไปบันทึกก่อน</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (pending) open(pending);
                setPending(null);
              }}
            >
              ละทิ้งและเปิดแบบฟอร์ม
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <Dialog
        open={!!viewed}
        onOpenChange={(v) => {
          if (!v) setViewId(null);
        }}
      >
        <DialogContent className="flex max-h-[94dvh] w-[96vw] max-w-[96vw] flex-col overflow-hidden sm:max-w-7xl">
          <DialogHeader className="shrink-0 pr-8">
            <DialogTitle>
              รายละเอียด {viewed?.documentNumber || "แบบร่าง"}
            </DialogTitle>
            <DialogDescription>
              ผลตรวจและข้อมูลการบรรจุตามที่บันทึก
            </DialogDescription>
          </DialogHeader>
          {viewed && (
            <div className="min-h-0 min-w-0 space-y-5 overflow-y-auto pr-1">
              <StatusBadge>{recordLabel(viewed)}</StatusBadge>
              <InfoGrid>
                <InfoRow label="โรงงาน">
                  {packagingProfiles[viewed.profileId].label}
                </InfoRow>
                <InfoRow label="สถานที่">{viewed.location || "—"}</InfoRow>
                <InfoRow label="วันที่">
                  {thaiDate(viewed.documentDate)}
                </InfoRow>
                <InfoRow label="SET">{viewed.sets.length}</InfoRow>
              </InfoGrid>
              {viewed.sets.map((s) => (
                <PackagingSetContent key={s.id} report={viewed} set={s} />
              ))}
              <SectionCard title="ผู้ลงชื่อและหมายเหตุ">
                <InfoGrid>
                  {viewed.signers.map((s) => (
                    <InfoRow key={s.role} label={s.role}>
                      {s.name || "—"}
                      {s.date && (
                        <p className="text-xs text-muted-foreground">
                          {thaiDate(s.date)}
                        </p>
                      )}
                    </InfoRow>
                  ))}
                </InfoGrid>
                <p className="mt-4 whitespace-pre-wrap break-words">
                  {viewed.remarks || "—"}
                </p>
                <p className="mt-4 text-xs text-muted-foreground">
                  สร้าง {viewed.createdAt} · แก้ไข {viewed.updatedAt}
                </p>
              </SectionCard>
            </div>
          )}
          <DialogFooter className="shrink-0">
            {viewed && (
              <>
                <PackagingPrintPreview report={viewed} />
                <Button variant="outline" onClick={() => request(viewed)}>
                  แก้ไขรายงาน
                </Button>
              </>
            )}
            <DialogClose asChild>
              <Button>ปิดรายละเอียด</Button>
            </DialogClose>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <DocumentNumberGeneratorDialog type="packaging_report" date={report.documentDate} open={numberOpen} onOpenChange={setNumberOpen}
        onApply={(reservation) => {
          if (report.id) return;
          setReport(current => ({ ...current, documentDate: reservation.documentDate, documentNumber: reservation.documentNo }));
          setNumberReservation(reservation);
          setNumberOpen(false);
        }} />
    </div>
  );
}

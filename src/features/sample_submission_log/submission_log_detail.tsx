"use client";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  DialogClose,
} from "@/src/components/ui/dialog";
import { Button } from "@/src/components/ui/button";
import { SubmissionLogSections } from "./submission_log_form";
import { SubmissionLogAttachments } from "./submission_log_attachments";
import type { SubmissionLog } from "./submission_log_domain";

export function SubmissionLogDetail({
  row,
  onClose,
}: {
  row: SubmissionLog | null;
  onClose: () => void;
}) {
  return (
    <Dialog
      open={!!row}
      onOpenChange={(v) => {
        if (!v) onClose();
      }}
    >
      <DialogContent className="flex max-h-[94dvh] w-[96vw] flex-col sm:max-w-6xl">
        <DialogHeader className="shrink-0 pr-8">
          <DialogTitle>
            รายละเอียดแบบบันทึกการส่งตัวอย่าง
          </DialogTitle>
          <DialogDescription>
            รายละเอียดแบบบันทึกที่บันทึกไว้
          </DialogDescription>
        </DialogHeader>
        <div className="min-h-0 overflow-auto rounded-lg border bg-muted/20 p-3">
          {row && (
            <article className="min-w-0 space-y-4">
              <header className="space-y-2 border-b pb-3">
                <h2 className="text-lg font-semibold">
                  แบบบันทึกการนำเข้าส่งตัวอย่าง
                </h2>
                <p className="break-all text-sm">
                  เลขที่คำขอ {row.doc_no} · รหัสตัวอย่าง {row.sample_code}
                </p>
              </header>
              <SubmissionLogSections row={row} />
              <SubmissionLogAttachments documentId={row.id} items={row.attachments ?? []} disabled />
            </article>
          )}
        </div>
        <DialogFooter className="shrink-0">
          <DialogClose asChild>
            <Button>ปิดรายละเอียด</Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

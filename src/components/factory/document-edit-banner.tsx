"use client";

import { useState } from "react";
import { Button } from "../ui/button";
import { ConfirmDialog } from "./confirm-dialog";

type DocumentEditBannerProps = {
  documentNumber: string;
  label?: string;
  /** Asks before cancelling while the form holds changes that are not saved. */
  unsaved?: boolean;
  unsavedMessage?: string;
  onCancel: () => void;
  disabled?: boolean;
};

/** Shown above a form while it edits a document that is already saved. */
export function DocumentEditBanner({
  documentNumber,
  label = "กำลังแก้ไขเอกสาร:",
  unsaved = false,
  unsavedMessage = "ข้อมูลที่แก้ไขไว้ยังไม่ได้บันทึกและจะหายไป เอกสารเดิมยังอยู่",
  onCancel,
  disabled = false,
}: DocumentEditBannerProps) {
  const [cancelling, setCancelling] = useState(false);
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-300">
      <p role="status" className="min-w-0 break-words">
        {label} <strong>{documentNumber}</strong>
      </p>

      <Button
        type="button"
        variant="link"
        disabled={disabled}
        onClick={() => (unsaved ? setCancelling(true) : onCancel())}
        className="h-auto p-0 text-amber-800 underline hover:text-amber-950 dark:text-amber-300 dark:hover:text-amber-100"
      >
        ยกเลิกการแก้ไข
      </Button>
      <ConfirmDialog
        live
        variant="destructive"
        open={cancelling}
        onOpenChange={setCancelling}
        title="ยกเลิกการแก้ไข?"
        description={unsavedMessage}
        cancelLabel="แก้ไขต่อ"
        confirmLabel="ยกเลิกการแก้ไข"
        onConfirm={onCancel}
      />
    </div>
  );
}

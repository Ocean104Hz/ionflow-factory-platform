"use client";
import { useRef, useState } from "react";
import { DocumentNumberGeneratorDialog } from "@/src/components/factory/document-number-generator";
import type { NumberReservation } from "@/src/lib/document-number/contract";
import { MixingHeader } from "./mixing-header";
import { MixingMaterialTable } from "./mixing-material-table";
import { MixingRoundTable } from "./mixing-round-table";
import { MixingSigners } from "./mixing-signers";
import { useMixing } from "./mixing-provider";
import {
  MixingValidationError,
  type MixingReport,
  type FieldErrors,
} from "./mixing-domain";

export function MixingForm({
  initial,
  onSaved,
  onDirtyChange,
}: {
  initial: MixingReport;
  onSaved: () => void;
  onDirtyChange?: () => void;
}) {
  const [row, setRow] = useState(() => structuredClone(initial));
  const [numberOpen, setNumberOpen] = useState(false);
  const [numberReservation, setNumberReservation] = useState<NumberReservation | null>(null);
  const [errors, setErrors] = useState<FieldErrors>({});
  const summary = useRef<HTMLDivElement>(null);
  const submitting = useRef(false);
  const { save, busy, loading, error: loadError } = useMixing();
  const patch = (value: Partial<MixingReport>) => {
    if (submitting.current || busy) return;
    if (!row.id && value.report_date !== undefined && value.report_date !== row.report_date) setNumberReservation(null);
    setRow((r) => ({ ...r, ...value }));
    onDirtyChange?.();
  };
  return (
    <form
      id="mixing-editor"
      noValidate
      className="space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        if (submitting.current || busy || loading || loadError) return;
        submitting.current = true;
        setErrors({});
        try {
          if (!row.id && (!numberReservation || numberReservation.documentNo !== row.doc_no ||
            numberReservation.documentDate !== row.report_date || !(Date.parse(numberReservation.expiresAt) > Date.now()))) {
            setErrors({ doc_no: "Generate a new number matching the report date." });
            summary.current?.focus();
            return;
          }
          await save(row, numberReservation?.id);
          onSaved();
        } catch (error: unknown) {
          setErrors(
            error instanceof MixingValidationError
              ? error.fields
              : {
                  general:
                    error instanceof Error ? error.message : "บันทึกไม่สำเร็จ",
                },
          );
          summary.current?.focus();
        } finally {
          submitting.current = false;
        }
      }}
    >
      <div ref={summary} tabIndex={-1} className="scroll-mt-4 outline-none">
        {Object.keys(errors).length > 0 && (
          <div
            role="alert"
            className="rounded-lg border border-danger/30 bg-danger/5 p-4 text-danger"
          >
            <p className="font-medium">
              ยังบันทึกไม่ได้ กรุณาแก้ไขช่องที่ระบุด้านล่าง
            </p>
            <ul className="mt-2 list-inside list-disc text-sm">
              {Object.entries(errors).map(([key, message]) => (
                <li key={key}>{message}</li>
              ))}
            </ul>
          </div>
        )}
      </div>
      <MixingHeader row={row} onChange={patch} errors={errors} onGenerateNumber={() => { if (!row.id) setNumberOpen(true); }} />
      <section aria-label="ตารางรอบผสมและวัตถุดิบ" className="space-y-3 rounded-xl border border-border bg-card p-3 shadow-sm">
        <h2 className="border-b border-border pb-3 text-base font-semibold">ตารางรอบผสมและวัตถุดิบ</h2>
      <MixingMaterialTable
        rows={row.materials}
        onChange={(materials) => patch({ materials })}
        errors={errors}
      />
      <MixingRoundTable
        rows={row.mix_rounds}
        day={row.report_date}
        shift={row.shift}
        onChange={(mix_rounds) => patch({ mix_rounds })}
        errors={errors}
      />
      </section>
      <MixingSigners row={row} onChange={patch} errors={errors} />
      <DocumentNumberGeneratorDialog type="fertilizer_powder_mixing" date={row.report_date} open={numberOpen} onOpenChange={setNumberOpen}
        onApply={(reservation) => {
          if (row.id) return;
          patch({ report_date: reservation.documentDate, doc_no: reservation.documentNo });
          setNumberReservation(reservation);
          setNumberOpen(false);
        }} />
    </form>
  );
}

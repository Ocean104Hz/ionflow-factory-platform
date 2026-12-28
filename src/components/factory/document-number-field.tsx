"use client";

import { DocumentNumberGenerator } from "@/src/components/factory/document-number-generator";
import { Button } from "@/src/components/ui/button";
import { Input } from "@/src/components/ui/input";
import { Label } from "@/src/components/ui/label";
import type { DocumentNumberType, NumberReservation } from "@/src/lib/document-number/contract";

/** Read-only document number: generated or cleared on a new document, fixed once it is saved. */
export function DocumentNumberField({ id, type, value, date, saved, error, disabled, onApply, onClear }: {
  id: string;
  type: DocumentNumberType;
  value: string;
  date: string;
  saved: boolean;
  error?: string;
  disabled?: boolean;
  onApply?: (reservation: NumberReservation) => void;
  onClear?: () => void;
}) {
  return (
    <div className="min-w-0 space-y-2">
      <Label htmlFor={id} className="leading-5">เลขที่เอกสาร{!saved && <span className="text-danger"> *</span>}</Label>
      <div className="flex min-w-0 items-center gap-2 [&>button]:h-9! [&>button]:shrink-0 [&>button]:rounded-md!">
        <Input id={id} readOnly value={value} placeholder={saved ? "-" : "กรุณาสร้างเลขเอกสาร"}
          aria-invalid={Boolean(error)} aria-describedby={error ? `${id}-error` : undefined}
          className="h-9 min-w-0 flex-1 bg-muted/40" />
        {!saved && onApply && onClear && (value
          ? <Button type="button" variant="outline" disabled={disabled} onClick={onClear}>ล้างเลข</Button>
          : <DocumentNumberGenerator type={type} date={date} disabled={disabled} onApply={onApply} />)}
      </div>
      {error && <p id={`${id}-error`} role="alert" className="text-xs text-danger">{error}</p>}
    </div>
  );
}

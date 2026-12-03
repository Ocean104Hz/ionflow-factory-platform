"use client";

import { useId, useState, type ComponentProps } from "react";
import ThaiBuddhistDatePicker from "@/src/components/ui/thai-buddhist-date-picker";
import { Input } from "@/src/components/ui/input";
import { cn } from "@/src/lib/utils";
import { splitThaiDateInput, joinThaiDateInput } from "@/src/lib/date/thai-date-input";

type NativeProps = ComponentProps<typeof Input>;
type Props = Pick<NativeProps, "id" | "name" | "form" | "className" | "disabled" | "readOnly" | "required" | "min" | "max" | "step" | "placeholder" | "aria-label" | "aria-labelledby" | "aria-describedby" | "aria-invalid" | "aria-required"> & {
  "data-field"?: string;
  type?: "date" | "datetime-local";
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
};

/** Opt-in only: the existing Input and legacy QC picker defaults are unchanged. */
export function ThaiDateInput({
  id, name, form, className, disabled, readOnly, required, min, max, step,
  placeholder, type = "date", value, defaultValue = "", onValueChange,
  "aria-label": ariaLabel, "aria-labelledby": labelledBy,
  "aria-describedby": describedBy, "aria-invalid": invalid,
  "aria-required": ariaRequired, "data-field": dataField,
}: Props) {
  const uid = useId();
  const triggerId = id ?? `${uid}-date`;
  const [internal, setInternal] = useState(defaultValue);
  const actual = value ?? internal;
  const dateTime = type === "datetime-local";
  const [draft, setDraft] = useState(() => ({ source: actual, ...splitThaiDateInput(actual, dateTime) }));
  // Preserve an incomplete date/time pair while waiting for the other field.
  // Reset when a parent supplies a new value, without an effect or a fake time.
  const parts = draft.source === actual ? draft : { source: actual, ...splitThaiDateInput(actual, dateTime) };
  if (draft.source !== actual) setDraft(parts);
  const [validation, setValidation] = useState<{ value: string; message: string } | null>(null);
  const error = validation?.value === actual ? validation.message : undefined;
  const locked = Boolean(disabled || readOnly);

  function change(date: string, time: string) {
    if (locked) return;
    const next = joinThaiDateInput(date, time, dateTime);
    setDraft({ source: next, date, time });
    setValidation(null);
    if (value === undefined) setInternal(next);
    onValueChange?.(next);
  }

  return (
    <div className="relative min-w-0" data-thai-date-input={type}>
      <div className={dateTime ? "flex min-w-0 flex-wrap items-start gap-2" : "min-w-0"}>
        <div className={dateTime ? "min-w-32 flex-[1_1_8.5rem]" : "min-w-0"}>
          <ThaiBuddhistDatePicker
            label=""
            triggerId={triggerId}
            ariaLabel={ariaLabel}
            ariaLabelledBy={labelledBy}
            ariaDescribedBy={[describedBy, error ? `${uid}-error` : undefined].filter(Boolean).join(" ") || undefined}
            invalid={Boolean(invalid === true || invalid === "true" || error)}
            value={parts.date}
            onChange={(nextDate) => change(nextDate, parts.time)}
            disabled={locked}
            min={typeof min === "string" ? min.slice(0, 10) : undefined}
            max={typeof max === "string" ? max.slice(0, 10) : undefined}
            placeholder={placeholder}
            triggerClassName={cn(className, readOnly && !disabled && "disabled:opacity-100 disabled:cursor-default")}
            popupMode="popover"
          />
        </div>
        {dateTime && (
          <Input
            type="time"
            aria-label={ariaLabel ? `${ariaLabel} เวลา` : "เวลา"}
            value={parts.time}
            disabled={disabled}
            readOnly={readOnly}
            step={step}
            className={cn("min-w-24 flex-[1_1_6.5rem]", className)}
            onChange={(event) => change(parts.date, event.target.value)}
          />
        )}
      </div>
      {/* Retain native form serialization and constraint validation in ISO/CE.
          The visible control is the only keyboard tab stop for the date. */}
      <input
        type={type}
        name={name}
        form={form}
        value={actual}
        required={required}
        readOnly={readOnly}
        disabled={disabled}
        min={min}
        max={max}
        step={step}
        data-field={dataField}
        aria-required={ariaRequired}
        aria-hidden="true"
        tabIndex={-1}
        className="sr-only"
        onChange={(event) => {
          const next = splitThaiDateInput(event.target.value, dateTime);
          change(next.date, next.time);
        }}
        onInvalid={(event) => {
          event.preventDefault();
          const validity = event.currentTarget.validity;
          const message = validity.valueMissing ? (dateTime ? "กรุณาระบุวันที่และเวลา" : "กรุณาระบุวันที่")
            : validity.rangeUnderflow || validity.rangeOverflow ? "วันที่หรือเวลาอยู่นอกช่วงที่กำหนด"
            : "กรุณาระบุวันที่หรือเวลาให้ถูกต้อง";
          setValidation({ value: actual, message });
          document.getElementById(triggerId)?.focus();
        }}
      />
      {error && <p id={`${uid}-error`} role="alert" className="mt-1 text-xs text-danger">{error}</p>}
    </div>
  );
}

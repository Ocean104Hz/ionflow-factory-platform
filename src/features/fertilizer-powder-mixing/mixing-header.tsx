"use client";
import { ThaiDateInput } from "@/src/components/ui/thai-date-input";
import { useId, type ComponentProps, type ReactNode } from "react";
import { Input } from "@/src/components/ui/input";
import { Label } from "@/src/components/ui/label";
import { Button } from "@/src/components/ui/button";
import {
  SectionCard,
  SelectField,
  InfoGrid,
  InfoRow,
} from "@/src/components/factory/patterns";
import {
  mixingFormulas,
} from "@/src/lib/mock-data/fertilizer-powder-mixing";
import { date } from "@/src/lib/formatters";
import { type MixingReport, type FieldErrors } from "./mixing-domain";
import { MasterSelect } from "@/src/features/master-data/master-select";
import { useMasterData } from "@/src/features/master-data/master-provider";

export function MixingField({
  label,
  error,
  onDateChange,
  action,
  ...props
}: ComponentProps<typeof Input> & { label: string; error?: string; onDateChange?: (value: string) => void; action?: ReactNode }) {
  const id = useId();
  return (
    <div className="grid min-w-0 content-start gap-2">
      <Label htmlFor={id}>{label}</Label>
      {action ? <div className="flex min-w-0 gap-2"><Input {...props} id={id} aria-invalid={!!error} aria-describedby={error ? `${id}-error` : undefined} />{action}</div> : props.type === "date" && onDateChange ? <ThaiDateInput id={id} value={String(props.value ?? "")} onValueChange={onDateChange} disabled={props.disabled} readOnly={props.readOnly} required={props.required} min={props.min} max={props.max} name={props.name} form={props.form} className={props.className} aria-invalid={!!error} aria-describedby={error ? `${id}-error` : undefined} /> : (
      <Input
        {...props}
        id={id}
        aria-invalid={!!error}
        aria-describedby={error ? `${id}-error` : undefined}
      />
      )}
      {error && (
        <p id={`${id}-error`} className="text-xs text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
export function MixingHeader({
  row,
  onChange,
  errors = {},
  onGenerateNumber,
}: {
  row: MixingReport;
  onChange?: (patch: Partial<MixingReport>) => void;
  errors?: FieldErrors;
  onGenerateNumber?: () => void;
}) {
  const { state } = useMasterData();
  return (
    <SectionCard
      title="ส่วนหัวเอกสาร"
      className="gap-3 rounded-xl border bg-card py-3 shadow-sm [&_[data-slot=card-header]]:border-b [&_[data-slot=card-header]]:px-4 [&_[data-slot=card-header]]:pb-3 [&_[data-slot=card-content]]:px-4"
      subtitle={
        onChange ? "ระบุข้อมูลการผสม · ช่องที่มี * จำเป็นต้องกรอก" : undefined
      }
    >
      {!onChange ? (
        <InfoGrid>
          {(
            [
              ["วันที่รายงาน", date(row.report_date)],
              ["เลขที่เอกสาร", row.doc_no],
              ["สูตร / ผลิตภัณฑ์", row.fertilizer],
              ["Lot No.", row.lot_no],
              ["กะที่ผลิต", row.shift],
              ["สถานที่ผสม", row.location],
              ["หมายเลขรถตัก", row.loader_no],
              ["ระยะเวลาการผสม (ชั่วโมง)", row.mix_duration ?? "—"],
            ] as const
          ).map(([label, value]) => (
            <InfoRow key={label} label={label}>
              {value}
            </InfoRow>
          ))}
        </InfoGrid>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
          <MixingField onDateChange={(nanDateValue) => onChange({ report_date: nanDateValue })}
            label="วันที่รายงาน *"
            type="date"
            value={row.report_date}
            onChange={(e) => onChange({ report_date: e.target.value })}
            error={errors.report_date}
          />
          <MixingField
            label="Lot No. *"
            value={row.lot_no}
            onChange={(e) => onChange({ lot_no: e.target.value })}
            error={errors.lot_no}
          />
          <MixingField
            label="เลขที่เอกสาร *"
            value={row.doc_no}
            readOnly
            error={errors.doc_no}
            action={<Button type="button" variant="outline" disabled={Boolean(row.id)} onClick={onGenerateNumber}>Generate</Button>}
          />
          <div>
            <MasterSelect
              kind="areas"
              reference={row.masterRefs?.location}
              label="สถานที่ผสม *"
              value={row.location}
              onChange={(location) => onChange({ location })}
            />
            {errors.location && (
              <p className="mt-2 text-xs text-danger">{errors.location}</p>
            )}
          </div>
          <div>
            <SelectField
              label="สูตร / ผลิตภัณฑ์ *"
              value={row.fertilizer}
              onChange={(fertilizer) => onChange({ fertilizer })}
              options={mixingFormulas.map((value) => ({ value, label: value }))}
            />
            {errors.fertilizer && (
              <p className="mt-2 text-xs text-danger">{errors.fertilizer}</p>
            )}
          </div>
          <div>
            <MasterSelect
              kind="shifts"
              reference={row.masterRefs?.shift}
              label="กะที่ผลิต *"
              value={row.shift}
              onChange={(shift) => onChange({ shift })}
            />
            {errors.shift && (
              <p className="mt-2 text-xs text-danger">{errors.shift}</p>
            )}
          </div>
          <MasterSelect
            kind="vehicles"
            reference={row.masterRefs?.loader_no}
            filter={(id) => {
              const vehicle = state.rows.find((r) => r.id === id);
              return state.rows.some(
                (r) =>
                  r.id === vehicle?.typeId &&
                  r.kind === "vehicleTypes" &&
                  r.type === "รถตัก" &&
                  r.active,
              );
            }}
            label="หมายเลขรถตัก *"
            value={row.loader_no}
            onChange={(loader_no) => onChange({ loader_no })}
          />
          <MixingField
            label="ระยะเวลาการผสม (ชั่วโมง)"
            type="number"
            step="any"
            value={
              Number.isNaN(row.mix_duration) ? "" : (row.mix_duration ?? "")
            }
            onChange={(e) =>
              onChange({
                mix_duration:
                  e.target.value === "" ? null : e.target.valueAsNumber,
              })
            }
            error={errors.mix_duration}
          />
        </div>
      )}
    </SectionCard>
  );
}

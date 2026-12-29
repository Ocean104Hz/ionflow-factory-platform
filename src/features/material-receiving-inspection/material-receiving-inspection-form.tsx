"use client";

import { DocumentNumberField } from "@/src/components/factory/document-number-field";
import { MasterSelect } from "@/src/features/master-data/master-select";
import type { NumberReservation } from "@/src/lib/document-number/contract";
import { InspectionPurchasingReference } from "./inspection-purchasing-reference";
import { SectionCard } from "@/src/components/factory/patterns";
import { Input } from "@/src/components/ui/input";
import { Label } from "@/src/components/ui/label";
import { Textarea } from "@/src/components/ui/textarea";
import ThaiBuddhistDatePicker from "@/src/components/ui/thai-buddhist-date-picker";
import { INSPECTION_GROUPS, INSPECTION_FORM_CODE, MEASUREMENT_LABELS, summarizeInspection, type MaterialReceivingInspection, type InspectionErrors, type InspectionRow, type GroupKey } from "./material-receiving-inspection-domain";

export function MaterialReceivingInspectionForm({ draft, errors, onChange, readOnly = false, onNumberApply, onNumberClear }: {
  draft: MaterialReceivingInspection;
  errors: InspectionErrors;
  onChange: (next: MaterialReceivingInspection) => void;
  readOnly?: boolean;
  onNumberApply?: (reservation: NumberReservation) => void;
  onNumberClear?: () => void;
}) {
  function updateHeader(field: "doc_no" | "quantity" | "quantity_unit" | "supplier" | "inspector" | "receive_date", value: string) {
    onChange({ ...draft, [field]: value });
  }
  function updateRow(group: GroupKey, index: number, changes: Partial<InspectionRow>) {
    const current = draft.groups[group];
    onChange({ ...draft, groups: { ...draft.groups, [group]: { ...current, rows: current.rows.map((row, i) => i === index ? { ...row, ...changes } : row) } } });
  }
  function field(name: "doc_no" | "quantity" | "supplier" | "inspector", label: string, maxLength: number) {
    const id = `inspection-${name}`;
    return <div className="grid min-w-0 gap-2">
      <Label htmlFor={id}>{label} <span className="text-danger">*</span></Label>
      <Input id={id} value={draft[name]} maxLength={maxLength} inputMode={name === "quantity" ? "decimal" : undefined}
        aria-invalid={Boolean(errors[name])} onChange={(event) => updateHeader(name, event.target.value)} />
    </div>;
  }
  return (
    <fieldset disabled={readOnly} className="min-w-0 space-y-4">
      <SectionCard title="ข้อมูลการตรวจรับวัสดุ" subtitle={INSPECTION_FORM_CODE}>
        <div className="grid min-w-0 items-start gap-4 sm:grid-cols-2 xl:grid-cols-3 [&_label]:leading-5">
          <DocumentNumberField id="inspection-document-no" type="material_receiving_inspection" value={draft.document_no ?? ""} date={draft.receive_date}
            saved={Boolean(draft.id)} error={errors.document_no} disabled={readOnly} onApply={onNumberApply} onClear={onNumberClear} />
          <ThaiBuddhistDatePicker label="วันที่รับ *" value={draft.receive_date} error={errors.receive_date} disabled={readOnly} onChange={(value) => updateHeader("receive_date", value)} />
          <div className="grid min-w-0 grid-cols-2 items-start gap-3">
            {field("quantity", "จำนวน", 40)}
            <div className="min-w-0 **:data-[slot=select-trigger]:w-full">
              <MasterSelect kind="units" label="หน่วยนับ" value={draft.quantity_unit ?? ""} showCode={false}
                onChange={(value) => updateHeader("quantity_unit", value)} />
            </div>
          </div>
          <InspectionPurchasingReference value={draft.doc_no} invalid={Boolean(errors.doc_no)} readOnly={readOnly} onChange={(value) => updateHeader("doc_no", value)} />
          {field("supplier", "ผู้ส่งมอบ", 200)}
        </div>
      </SectionCard>
      {INSPECTION_GROUPS.map((config) => {
        const group = draft.groups[config.key];
        const totals = summarizeInspection(group);
        return <SectionCard key={config.key} title={config.title} subtitle="บันทึกผลตรวจรับตามแบบฟอร์ม 15 รายการ">
          <div className="space-y-4">
            <div className="grid gap-2">
              <Label htmlFor={`inspection-${config.key}-spec`}>{config.specLabel}</Label>
              <Textarea id={`inspection-${config.key}-spec`} value={group.spec} maxLength={1000} rows={2}
                aria-invalid={Boolean(errors[`${config.key}.spec`])}
                onChange={(event) => onChange({ ...draft, groups: { ...draft.groups, [config.key]: { ...group, spec: event.target.value } } })} />
            </div>
            <div className="max-w-full overflow-x-auto rounded-lg border">
              <table className="w-full min-w-max border-collapse text-sm">
                <thead className="bg-muted/40 text-foreground">
                  <tr>
                    <th scope="col" className="border-b border-r px-3 py-2 text-center">ลำดับที่</th>
                    {config.fields.map((key) => <th key={key} scope="col" className="border-b border-r px-3 py-2 text-center font-medium">{MEASUREMENT_LABELS[key]}</th>)}
                    <th scope="col" className="border-b border-r px-3 py-2 text-center">ผ่าน</th>
                    <th scope="col" className="border-b border-r px-3 py-2 text-center">ไม่ผ่าน</th>
                    <th scope="col" className="border-b px-3 py-2 text-left">หมายเหตุ</th>
                  </tr>
                </thead>
                <tbody>
                  {group.rows.map((row, index) => <tr key={index} className="border-b last:border-b-0">
                    <th scope="row" className="border-r px-3 py-2 text-center font-normal text-muted-foreground">{index + 1}</th>
                    {config.fields.map((key) => <td key={key} className="border-r p-1.5">
                      <Input className="h-8 min-w-20" aria-label={`${config.title} ${index + 1} ${MEASUREMENT_LABELS[key]}`} inputMode="decimal" maxLength={40}
                        value={row.measurements[key]} aria-invalid={Boolean(errors[`${config.key}.${index}.${key}`])}
                        onChange={(event) => updateRow(config.key, index, { measurements: { ...row.measurements, [key]: event.target.value } })} />
                    </td>)}
                    {(["pass", "fail"] as const).map((result) => <td key={result} className="border-r p-2 text-center">
                      <input type="checkbox" className="size-4 accent-primary" checked={row.result === result}
                        aria-label={`${config.title} ${index + 1} ${result === "pass" ? "ผ่าน" : "ไม่ผ่าน"}`}
                        aria-invalid={Boolean(errors[`${config.key}.${index}.result`])}
                        onChange={(event) => updateRow(config.key, index, { result: event.target.checked ? result : "" })} />
                    </td>)}
                    <td className="p-1.5"><Input className="h-8 min-w-40" aria-label={`${config.title} ${index + 1} หมายเหตุ`} maxLength={1000} value={row.note}
                      onChange={(event) => updateRow(config.key, index, { note: event.target.value })} /></td>
                  </tr>)}
                </tbody>
                <tfoot className="border-t bg-muted/30 font-medium">
                  <tr>
                    <th scope="row" colSpan={config.fields.length + 1} className="border-r px-3 py-2 text-right">สรุปผล</th>
                    <td className="border-r px-3 py-2 text-center tabular-nums">{totals.pass}</td>
                    <td className="border-r px-3 py-2 text-center tabular-nums">{totals.fail}</td>
                    <td className="px-3 py-2 text-xs text-muted-foreground">ตรวจแล้ว {totals.checked} / 15</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        </SectionCard>;
      })}
      <SectionCard title="ผู้ตรวจรับ">
        <div className="max-w-lg">{field("inspector", "ผู้ตรวจรับ", 200)}</div>
      </SectionCard>
    </fieldset>
  );
}

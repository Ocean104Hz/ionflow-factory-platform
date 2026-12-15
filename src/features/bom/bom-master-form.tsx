"use client";
import { useState } from "react";
import {
  blankMaster,
  masterErrors,
  productTypes,
  BOMValidationError,
  type Master,
  type FieldErrors,
} from "./bom-domain";
import { useBOM } from "./bom-provider";
import { MasterSelect } from "@/src/features/master-data/master-select";
const inputClass = "mt-1.5 h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-primary outline-none transition placeholder:text-slate-400 focus:border-accent focus:ring-4 focus:ring-ring/15";

export function BOMMasterForm({
  initial,
  onSaved,
  onClose,
}: {
  initial?: Master;
  onSaved: (id: string) => void;
  onClose: () => void;
}) {
  const { state, saveMaster } = useBOM();
  const [form, setForm] = useState(initial ?? blankMaster());
  const [errors, setErrors] = useState<FieldErrors>({});
  const [saving, setSaving] = useState(false);
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        if (saving) return;
        const issues = masterErrors(state, form);
        setErrors(issues);
        if (Object.keys(issues).length) return;
        setSaving(true);
        try {
          onSaved(await saveMaster(form));
        } catch (error) {
          setErrors(
            error instanceof BOMValidationError
              ? error.fields
              : {
                  form:
                    error instanceof Error ? error.message : "บันทึกไม่สำเร็จ",
                },
          );
        } finally { setSaving(false); }
      }}
    >
      {!!Object.keys(errors).length && (
        <div role="alert" className="mx-6 mt-5 whitespace-pre-line rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
          {errors.form ?? Object.values(errors).join("\n")}
        </div>
      )}
      <div className="grid gap-5 p-6 sm:grid-cols-2">
        <label className="block text-sm font-medium text-primary">
          รหัสสินค้า / วัตถุดิบ <span className="text-rose-500">*</span>
          <input className={inputClass} aria-invalid={Boolean(errors.code)} value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} placeholder="เช่น FG-1002" />
        </label>
        <label className="block text-sm font-medium text-primary">
          ชื่อรายการ <span className="text-rose-500">*</span>
          <input className={inputClass} aria-invalid={Boolean(errors.name)} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="ระบุชื่อรายการหลัก" />
        </label>
        <label className="block text-sm font-medium text-primary">
          ประเภท <span className="text-rose-500">*</span>
          <select className={inputClass} value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value as Master["type"] })}>
            {Object.entries(productTypes).filter(([value]) => value !== "RAW_MATERIAL").map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <div className="[&_button]:mt-1.5 [&_button]:h-11 [&_button]:rounded-xl [&_button]:border-slate-200 [&_button]:bg-white">
          <MasterSelect kind="units" label="หน่วยหลักสินค้า / สต็อก *" value={form.unit} reference={form.masterRefs?.unit} optional={false} onChange={(unit) => setForm({ ...form, unit })} />
        </div>
        <label className="block text-sm font-medium text-primary sm:col-span-2">
          ประเภทการใช้งาน
          <input className={inputClass} value={form.usageType} onChange={(e) => setForm({ ...form, usageType: e.target.value })} placeholder="เช่น บรรจุ Packing - FF" />
        </label>
        <label className="block text-sm font-medium text-primary sm:col-span-2">
          หมายเหตุ
          <textarea className={`${inputClass} h-24 resize-none py-3`} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="รายละเอียดเพิ่มเติมของรายการหลัก" />
        </label>
      </div>
      <div className="flex justify-end gap-3 border-t border-slate-100 bg-slate-50/70 px-6 py-4">
        <button type="button" disabled={saving} onClick={onClose} className="rounded-xl border border-slate-200 bg-white px-5 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50">ยกเลิก</button>
        <button type="submit" disabled={saving} className="rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-40">
          {saving ? "กำลังบันทึก..." : initial ? "บันทึกการแก้ไข" : "สร้างรายการหลัก"}
        </button>
      </div>
    </form>
  );
}

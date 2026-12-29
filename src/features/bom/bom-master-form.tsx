"use client";

import { useId, useState } from "react";
import { Search } from "lucide-react";
import { Button } from "@/src/components/ui/button";
import { MasterSelect } from "@/src/features/master-data/master-select";
import { PurchasingPickerDialog } from "@/src/features/purchasing/purchasing-ui";
import {
  blankMaster,
  masterErrors,
  productTypes,
  stockMasterSources,
  BOMValidationError,
  type Master,
  type FieldErrors,
  type StockMasterSource,
} from "./bom-domain";
import { useBOM } from "./bom-provider";

const inputClass =
  "mt-1.5 h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-primary outline-none transition placeholder:text-slate-400 focus:border-accent focus:ring-4 focus:ring-ring/15";

const sourceOrder: StockMasterSource[] = [
  "stock_products",
  "stock_products_bio",
  "stock_wip_ff",
  "stock_rm_ff",
  "pending_packing",
];

export function BOMMasterForm({
  initial,
  onSaved,
  onClose,
}: {
  initial?: Master;
  onSaved: (id: string) => void;
  onClose: () => void;
}) {
  const { state, masterOptions, saveMaster } = useBOM();
  const [form, setForm] = useState(initial ?? blankMaster());
  const [errors, setErrors] = useState<FieldErrors>({});
  const [saving, setSaving] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [sourceFilter, setSourceFilter] = useState<"all" | StockMasterSource>("all");
  const codeId = useId();
  const nameId = useId();

  const existingCodes = new Set(
    state.masters
      .filter((m) => m.id !== form.id)
      .map((m) => m.code.trim().toUpperCase())
      .filter(Boolean),
  );

  const selectedOption = masterOptions.find(
    (item) =>
      item.code.trim().toUpperCase() === form.code.trim().toUpperCase() &&
      item.name.trim().toUpperCase() === form.name.trim().toUpperCase(),
  );

  const sourceTabs = [
    {
      value: "all" as const,
      label: "ทั้งหมด",
      count: masterOptions.length,
    },
    ...sourceOrder.map((source) => ({
      value: source,
      label: stockMasterSources[source],
      count: masterOptions.filter((item) => item.source === source).length,
    })),
  ];

  const pickerRows = masterOptions
    .filter((item) => sourceFilter === "all" || item.source === sourceFilter)
    .map((item) => {
      const duplicated =
        item.code.trim() !== "" &&
        existingCodes.has(item.code.trim().toUpperCase());
      return {
        id: item.id,
        code: item.code || "-",
        name: item.name || "-",
        detail: [item.detail, duplicated ? "มีรหัสนี้ในรายการหลักแล้ว" : ""]
          .filter(Boolean)
          .join(" · "),
        option: item,
      };
    });

  function openPicker() {
    setSourceFilter("all");
    setPickerOpen(true);
  }

  return (
    <>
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
          } finally {
            setSaving(false);
          }
        }}
      >
        {!!Object.keys(errors).length && (
          <div
            role="alert"
            className="mx-6 mt-5 whitespace-pre-line rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"
          >
            {errors.form ?? Object.values(errors).join("\n")}
          </div>
        )}
        <div className="grid gap-5 p-6 sm:grid-cols-2">
          <div className="block min-w-0 text-sm font-medium text-primary">
            <label htmlFor={codeId}>
              รหัสสินค้า <span className="text-rose-500">*</span>
            </label>
            <div className="relative mt-1.5">
              <input
                id={codeId}
                className={`${inputClass} mt-0 pr-12`}
                aria-invalid={Boolean(errors.code)}
                value={form.code}
                onChange={(e) => setForm({ ...form, code: e.target.value })}
                placeholder="เช่น FG-1002"
              />
              <button
                type="button"
                disabled={saving}
                aria-haspopup="dialog"
                aria-label="ค้นหารหัสสินค้าจากคลัง"
                title="เลือกจากสต๊อกสินค้า / BIO / WIP / RM / สินค้ารอบรรจุ"
                onClick={openPicker}
                className="absolute inset-y-1.5 right-1.5 flex w-9 cursor-pointer items-center justify-center rounded-lg border-l border-slate-200 text-slate-400 transition hover:bg-slate-50 hover:text-primary disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Search className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>
          <div className="block min-w-0 text-sm font-medium text-primary">
            <label htmlFor={nameId}>
              ชื่อรายการ <span className="text-rose-500">*</span>
            </label>
            <div className="relative mt-1.5">
              <input
                id={nameId}
                className={`${inputClass} mt-0 pr-12`}
                aria-invalid={Boolean(errors.name)}
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="ระบุชื่อรายการหลัก"
              />
              <button
                type="button"
                disabled={saving}
                aria-haspopup="dialog"
                aria-label="ค้นหาชื่อรายการจากคลัง"
                title="เลือกจากสต๊อกสินค้า / BIO / WIP / RM / สินค้ารอบรรจุ"
                onClick={openPicker}
                className="absolute inset-y-1.5 right-1.5 flex w-9 cursor-pointer items-center justify-center rounded-lg border-l border-slate-200 text-slate-400 transition hover:bg-slate-50 hover:text-primary disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Search className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>
          <label className="block text-sm font-medium text-primary">
            ประเภท <span className="text-rose-500">*</span>
            <select
              className={inputClass}
              value={form.type}
              onChange={(e) =>
                setForm({ ...form, type: e.target.value as Master["type"] })
              }
            >
              {Object.entries(productTypes)
                .filter(([value]) => value !== "RAW_MATERIAL")
                .map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
            </select>
          </label>
          <div className="[&_button]:mt-1.5 [&_button]:h-11 [&_button]:rounded-xl [&_button]:border-slate-200 [&_button]:bg-white">
            <MasterSelect
              kind="units"
              label="หน่วยหลักสินค้า / สต็อก *"
              value={form.unit}
              reference={form.masterRefs?.unit}
              optional={false}
              showCode={false}
              onChange={(unit) => setForm({ ...form, unit })}
            />
          </div>
          <label className="block text-sm font-medium text-primary sm:col-span-2">
            ประเภทการใช้งาน
            <input
              className={inputClass}
              value={form.usageType}
              onChange={(e) => setForm({ ...form, usageType: e.target.value })}
              placeholder="เช่น บรรจุ Packing - FF"
            />
          </label>
          <label className="block text-sm font-medium text-primary sm:col-span-2">
            หมายเหตุ
            <textarea
              className={`${inputClass} h-24 resize-none py-3`}
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              placeholder="รายละเอียดเพิ่มเติมของรายการหลัก"
            />
          </label>
        </div>
        <div className="flex justify-end gap-3 border-t border-slate-100 bg-slate-50/70 px-6 py-4">
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="rounded-xl border border-slate-200 bg-white px-5 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50"
          >
            ยกเลิก
          </button>
          <button
            type="submit"
            disabled={saving}
            className="rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-40"
          >
            {saving
              ? "กำลังบันทึก..."
              : initial
                ? "บันทึกการแก้ไข"
                : "สร้างรายการหลัก"}
          </button>
        </div>
      </form>
      {pickerOpen && (
        <PurchasingPickerDialog
          title="เลือกรายการหลักจากสต๊อก"
          description="ดึงข้อมูลจากสต๊อกสินค้า, สต๊อกสินค้า BIO, สต๊อก WIP, สต๊อก RM และสินค้ารอบรรจุ (สามารถพิมพ์แก้ไขรหัสหรือชื่อเพิ่มเติมได้ภายหลัง)"
          rows={pickerRows}
          selectedId={selectedOption?.id}
          onClose={() => setPickerOpen(false)}
          onClear={() => {
            setForm((prev) => ({ ...prev, code: "", name: "" }));
            setPickerOpen(false);
          }}
          onSelect={(selected) => {
            const option = selected.option;
            setForm((prev) => ({
              ...prev,
              code: option.code,
              name: option.name,
              unit: option.unit || prev.unit,
            }));
            setPickerOpen(false);
          }}
          extraControls={
            <div
              className="flex shrink-0 flex-wrap items-center gap-2"
              role="group"
              aria-label="กรองแหล่งข้อมูลรายการหลัก"
            >
              {sourceTabs.map((tab) => (
                <Button
                  key={tab.value}
                  type="button"
                  size="sm"
                  variant={sourceFilter === tab.value ? "default" : "outline"}
                  className="rounded-full"
                  onClick={() => setSourceFilter(tab.value)}
                >
                  {tab.label}
                  <span
                    className={`ml-1.5 rounded-full px-1.5 text-xs tabular-nums ${
                      sourceFilter === tab.value
                        ? "bg-white/20 text-primary-foreground"
                        : "bg-muted text-muted-foreground"
                    }`}
                  >
                    {tab.count.toLocaleString("th-TH")}
                  </span>
                </Button>
              ))}
            </div>
          }
        />
      )}
    </>
  );
}
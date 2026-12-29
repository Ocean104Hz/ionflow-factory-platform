"use client";

import { useRef, useState, type ReactNode } from "react";
import { ClipboardList, Plus, Search, X } from "lucide-react";
import { Button } from "@/src/components/ui/button";
import ThaiBuddhistDatePicker from "@/src/components/ui/thai-buddhist-date-picker";
import { MasterSelect } from "@/src/features/master-data/master-select";
import { PurchasingPickerDialog } from "@/src/features/purchasing/purchasing-ui";
import {
  blankFormula,
  componentSources,
  formulaErrors,
  formulaStatuses,
  isOwnPendingPacking,
  isStockIngredientComponent,
  stockIngredientSources,
  BOMValidationError,
  type Formula,
  type Master,
  type FieldErrors,
  type Component,
  type StockIngredientOption,
  type StockIngredientSource,
} from "./bom-domain";
import { useBOM } from "./bom-provider";

const inputClass =
  "mt-1.5 h-11 w-full min-w-0 rounded-xl border border-slate-200 bg-white px-3 text-sm text-primary outline-none transition placeholder:text-slate-400 focus:border-primary focus:ring-4 focus:ring-ring/15 read-only:bg-slate-50";
const selectWrap =
  "min-w-0 [&_[data-slot=label]]:text-primary [&_[data-slot=select-trigger]]:h-11 [&_[data-slot=select-trigger]]:w-full [&_[data-slot=select-trigger]]:rounded-xl [&_[data-slot=select-trigger]]:border-slate-200 [&_[data-slot=select-trigger]]:bg-white";
const addClass =
  "inline-flex items-center gap-2 rounded-xl border border-primary bg-primary/10 px-3.5 py-2 text-sm font-semibold text-primary hover:bg-primary/20 disabled:opacity-50";

type Group = "ingredients" | "packaging";
const groupLabels: Record<Group, string> = {
  ingredients: "วัตถุดิบ",
  packaging: "บรรจุภัณฑ์",
};
type EditorRow = Component & { editorId: string };
const emptyRow = (editorId: string): EditorRow => ({
  editorId,
  materialId: "",
  quantity: 0,
  unit: "",
  remarks: "",
});

function Field({
  label,
  required,
  children,
}: {
  label: string;
  required?: boolean;
  children: ReactNode;
}) {
  return (
    <label className="block min-w-0 text-sm font-medium text-primary">
      {label}
      {required && <span className="text-rose-500"> *</span>}
      {children}
    </label>
  );
}

function resolveIngredientDisplay(
  row: Component,
  masters: Master[],
  stockOptions: StockIngredientOption[],
) {
  const masterItem = masters.find((m) => m.id === row.materialId);
  if (masterItem) {
    return {
      found: true,
      code: masterItem.code,
      name: masterItem.name,
      sourceLabel: "",
    };
  }
  const stockItem = stockOptions.find((item) => item.id === row.materialId);
  if (stockItem) {
    return {
      found: true,
      code: stockItem.code,
      name: stockItem.name,
      sourceLabel: stockIngredientSources[stockItem.source],
    };
  }
  if (isStockIngredientComponent(row)) {
    return {
      found: true,
      code: row.materialCode ?? "",
      name: row.materialName ?? "",
      sourceLabel: row.materialSource
        ? stockIngredientSources[row.materialSource]
        : "",
    };
  }
  return { found: false, code: "", name: "", sourceLabel: "" };
}

function stripEditor(rows: EditorRow[]): Component[] {
  return rows.map(
    ({
      materialId,
      quantity,
      unit,
      remarks,
      materialCode,
      materialName,
      materialSource,
    }) => ({
      materialId,
      quantity,
      unit,
      remarks,
      ...(materialSource ? { materialSource } : {}),
      ...(materialCode !== undefined ? { materialCode } : {}),
      ...(materialName !== undefined ? { materialName } : {}),
    }),
  );
}

export function BOMFormulaForm({
  master,
  initial,
  onSaved,
  onClose,
}: {
  master: Master;
  initial?: Formula;
  onSaved: (id: string) => void;
  onClose: () => void;
}) {
  const { state, ingredientOptions, saveFormula } = useBOM();
  const [form, setForm] = useState<Formula>(
    () =>
      initial ?? {
        ...blankFormula(master),
        code: master.code,
        name: master.name,
        status: "ACTIVE",
      },
  );
  const [ingredients, setIngredients] = useState<EditorRow[]>(() =>
    initial
      ? initial.ingredients.map((r, i) => ({ ...r, editorId: `ingredient-${i}` }))
      : [emptyRow("ingredient-0")],
  );
  const [packaging, setPackaging] = useState<EditorRow[]>(
    () =>
      initial?.packaging.map((r, i) => ({ ...r, editorId: `packaging-${i}` })) ??
      [],
  );
  const [isDefault, setIsDefault] = useState(
    !!initial && master.defaultFormulaId === initial.id,
  );
  const [errors, setErrors] = useState<FieldErrors>({});
  const [saving, setSaving] = useState(false);
  const [picker, setPicker] = useState<{
    group: Group;
    editorId: string;
  } | null>(null);
  const [sourceFilter, setSourceFilter] = useState<
    "all" | StockIngredientSource
  >("all");
  const busyRef = useRef(false);
  const errorsRef = useRef<HTMLDivElement>(null);
  const versionExists = state.formulas.some(
    (f) =>
      f.masterId === master.id &&
      f.id !== initial?.id &&
      f.version.trim().toUpperCase() === form.version.trim().toUpperCase(),
  );

  const pickerGroup: Group = picker?.group ?? "ingredients";
  const pickerLabel = groupLabels[pickerGroup];
  const pickerSources = componentSources[pickerGroup];
  const groupRows = pickerGroup === "ingredients" ? ingredients : packaging;
  const activeIndex = picker
    ? groupRows.findIndex((row) => row.editorId === picker.editorId)
    : -1;
  const activeRow = activeIndex >= 0 ? groupRows[activeIndex] : undefined;

  const availableOptions = activeRow
    ? ingredientOptions.filter(
      (option) =>
        pickerSources.includes(option.source) &&
        !isOwnPendingPacking(option.source, option.code, master) &&
        !groupRows.some(
          (other) =>
            other.editorId !== activeRow.editorId &&
            other.materialId === option.id,
        ),
    )
    : [];

  const sourceTabs = [
    {
      value: "all" as const,
      label: "ทั้งหมด",
      count: availableOptions.length,
    },
    ...pickerSources.map((source) => ({
      value: source,
      label: stockIngredientSources[source],
      count: availableOptions.filter((item) => item.source === source).length,
    })),
  ];

  const pickerRows = availableOptions
    .filter((item) => sourceFilter === "all" || item.source === sourceFilter)
    .map((item) => ({
      id: item.id,
      code: item.code || "-",
      name: item.name || "-",
      detail: item.detail,
      option: item,
    }));

  function openPicker(group: Group, editorId: string) {
    setSourceFilter("all");
    setPicker({ group, editorId });
  }

  function updateActiveRow(patch: (row: EditorRow) => Partial<Component>) {
    const setRows = pickerGroup === "ingredients" ? setIngredients : setPackaging;
    setRows((old) =>
      old.map((row) =>
        row.editorId === picker?.editorId ? { ...row, ...patch(row) } : row,
      ),
    );
    setPicker(null);
  }

  function showErrors(issues: FieldErrors) {
    setErrors(issues);
    requestAnimationFrame(() => errorsRef.current?.focus());
  }

  function itemsSection(group: Group) {
    const ingredient = group === "ingredients";
    const title = ingredient ? "วัตถุดิบในสูตร" : "บรรจุภัณฑ์";
    const label = groupLabels[group];
    const rows = ingredient ? ingredients : packaging;
    const setRows = ingredient ? setIngredients : setPackaging;
    function update(id: string, patch: Partial<Component>) {
      setRows((old) =>
        old.map((r) => (r.editorId === id ? { ...r, ...patch } : r)),
      );
    }
    return (
      <section>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-bold text-primary">{title}</h3>
            <p className="mt-1 text-xs text-slate-500">
              {ingredient
                ? "กดช่องรหัสวัตถุดิบหรือชื่อวัตถุดิบเพื่อเลือกจากทะเบียนรหัสวัตถุดิบ RM, วัสดุคงเหลือลูกค้า, วัสดุคงเหลือ หรือสินค้ารอบรรจุ"
                : "กดช่องรหัสบรรจุภัณฑ์หรือชื่อบรรจุภัณฑ์เพื่อเลือกจากวัสดุคงเหลือ, วัสดุคงเหลือลูกค้า หรือสินค้ารอบรรจุ"}
            </p>
          </div>
          <button
            type="button"
            disabled={saving}
            className={addClass}
            onClick={() => {
              const row = emptyRow(crypto.randomUUID());
              setRows((old) => [...old, row]);
            }}
          >
            <Plus className="h-4 w-4" /> เพิ่ม{label}
          </button>
        </div>
        {rows.length ? (
          <div className="space-y-3">
            {rows.map((r, index) => {
              const display = resolveIngredientDisplay(
                r,
                state.masters,
                ingredientOptions,
              );
              const tooltip = display.found
                ? [
                  display.code,
                  display.name,
                  display.sourceLabel,
                ]
                  .filter(Boolean)
                  .join(" · ")
                : `เลือก${label}`;
              return (
                <div
                  key={r.editorId}
                  className="grid min-w-0 gap-3 rounded-2xl border border-slate-200 bg-slate-50/60 p-3 sm:grid-cols-[36px_minmax(0,1fr)_minmax(0,1.35fr)_minmax(0,0.62fr)_minmax(0,0.55fr)_36px] sm:items-end"
                >
                  <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-white text-xs font-bold text-slate-500 shadow-sm">
                    {index + 1}
                  </div>
                  <div className="min-w-0">
                    <span className="block text-sm font-medium text-primary">
                      รหัส{label}
                    </span>
                    <button
                      type="button"
                      disabled={saving}
                      aria-haspopup="dialog"
                      aria-label={`เลือกรหัส${label} ลำดับ ${index + 1}${display.code ? `: ${display.code}` : ""}`}
                      title={tooltip}
                      onClick={() => openPicker(group, r.editorId)}
                      className={`${inputClass} flex cursor-pointer items-center justify-between gap-2 text-left hover:border-primary/60 disabled:cursor-not-allowed disabled:opacity-50`}
                    >
                      <span
                        className={`min-w-0 flex-1 truncate ${display.found && display.code ? "font-medium text-primary" : "text-slate-400"}`}
                      >
                        {display.found
                          ? display.code || "-"
                          : `เลือกรหัส${label}`}
                      </span>
                      <span className="flex shrink-0 items-center border-l border-slate-200 pl-2.5 text-slate-400">
                        <Search className="h-4 w-4" aria-hidden="true" />
                      </span>
                    </button>
                  </div>
                  <div className="min-w-0">
                    <span className="block text-sm font-medium text-primary">
                      ชื่อ{label}
                    </span>
                    <button
                      type="button"
                      disabled={saving}
                      aria-haspopup="dialog"
                      aria-label={`เลือกชื่อ${label} ลำดับ ${index + 1}${display.name ? `: ${display.name}` : ""}`}
                      title={tooltip}
                      onClick={() => openPicker(group, r.editorId)}
                      className={`${inputClass} flex cursor-pointer items-center justify-between gap-2 text-left hover:border-primary/60 disabled:cursor-not-allowed disabled:opacity-50`}
                    >
                      <span
                        className={`min-w-0 flex-1 truncate ${display.found && display.name ? "font-medium text-primary" : "text-slate-400"}`}
                      >
                        {display.found
                          ? display.name || "-"
                          : `เลือกชื่อ${label}`}
                      </span>
                      <span className="flex shrink-0 items-center border-l border-slate-200 pl-2.5 text-slate-400">
                        <Search className="h-4 w-4" aria-hidden="true" />
                      </span>
                    </button>
                  </div>
                  <Field label="จำนวน">
                    <input
                      type="number"
                      min="0"
                      step="any"
                      className={inputClass}
                      value={
                        Number.isFinite(r.quantity) && r.quantity !== 0
                          ? r.quantity
                          : ""
                      }
                      placeholder="0.000000"
                      onChange={(e) =>
                        update(r.editorId, {
                          quantity:
                            e.target.value === "" ? 0 : Number(e.target.value),
                        })
                      }
                    />
                  </Field>
                  <div className={selectWrap}>
                    <MasterSelect
                      kind="units"
                      label="หน่วย"
                      value={r.unit}
                      optional={false}
                      showCode={false}
                      onChange={(unit) => update(r.editorId, { unit })}
                    />
                  </div>
                  <button
                    type="button"
                    disabled={saving}
                    className="mb-1 flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                    aria-label={`ลบ${label}ลำดับ ${index + 1}`}
                    onClick={() =>
                      setRows((old) =>
                        old.filter((entry) => entry.editorId !== r.editorId),
                      )
                    }
                  >
                    <X className="h-4 w-4" />
                  </button>
                  {r.materialId && !display.found && (
                    <p className="text-xs text-rose-600 sm:col-span-full">
                      ไม่พบ{label}เดิม กรุณาเลือกใหม่
                    </p>
                  )}
                  {errors[`${group}.${index}`] && (
                    <p
                      role="alert"
                      className="text-xs text-rose-600 sm:col-span-full"
                    >
                      {errors[`${group}.${index}`]}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/50 px-5 py-8 text-center text-sm text-slate-500">
            ยังไม่มี{title}
          </div>
        )}
      </section>
    );
  }

  return (
    <>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (busyRef.current) return;
          const draft: Formula = {
            ...form,
            ingredients: stripEditor(ingredients),
            packaging: stripEditor(packaging),
          };
          const issues = formulaErrors(state, draft, isDefault);
          if (Object.keys(issues).length) {
            showErrors(issues);
            return;
          }
          busyRef.current = true;
          setSaving(true);
          setErrors({});
          try {
            onSaved(await saveFormula(draft, isDefault));
          } catch (error) {
            showErrors(
              error instanceof BOMValidationError
                ? error.fields
                : {
                  form:
                    error instanceof Error ? error.message : "บันทึกไม่สำเร็จ",
                },
            );
          } finally {
            busyRef.current = false;
            setSaving(false);
          }
        }}
      >
        {Object.keys(errors).length > 0 && (
          <div
            ref={errorsRef}
            tabIndex={-1}
            role="alert"
            className="mx-6 mt-5 whitespace-pre-line rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"
          >
            {[...new Set(Object.values(errors))].join("\n")}
          </div>
        )}
        <fieldset disabled={saving} className="min-w-0 space-y-7 p-6">
          <section>
            <div className="mb-4 flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/20 text-primary">
                <ClipboardList className="h-4 w-4" />
              </span>
              <h3 className="font-bold text-primary">ข้อมูลสูตรการผลิต</h3>
            </div>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <Field label="รหัสสูตร" required>
                <input
                  className={inputClass}
                  aria-invalid={!!errors.code}
                  value={form.code}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, code: e.target.value }))
                  }
                  placeholder="เช่น BOM-FG-04"
                />
              </Field>
              <Field label="เวอร์ชัน" required>
                <input
                  className={`${inputClass} ${versionExists ? "border-rose-300" : ""}`}
                  readOnly={!!initial}
                  aria-invalid={versionExists || !!errors.version}
                  value={form.version}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, version: e.target.value }))
                  }
                  placeholder="เช่น AA-03"
                />
                <span
                  className={`mt-1.5 block text-xs ${versionExists ? "font-semibold text-rose-600" : "text-slate-400"}`}
                >
                  {versionExists
                    ? "เวอร์ชันนี้มีอยู่แล้วภายใต้รายการหลัก"
                    : initial
                      ? "เวอร์ชันเดิมแก้ไขไม่ได้ กรุณาสร้างเวอร์ชันใหม่"
                      : "เวอร์ชันต้องไม่ซ้ำภายใต้รายการหลักนี้"}
                </span>
              </Field>
              <Field label="สถานะ" required>
                <select
                  className={inputClass}
                  value={form.status}
                  onChange={(e) => {
                    const status = e.target.value as Formula["status"];
                    setForm((f) => ({ ...f, status }));
                  }}
                >
                  {Object.entries(formulaStatuses).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </Field>
              <div className="sm:col-span-2">
                <Field label="ชื่อสูตร" required>
                  <input
                    className={inputClass}
                    aria-invalid={!!errors.name}
                    value={form.name}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, name: e.target.value }))
                    }
                    placeholder="ชื่อที่ใช้เรียกสูตรนี้"
                  />
                </Field>
              </div>
              <ThaiBuddhistDatePicker
                label="วันที่เริ่มใช้"
                value={form.effectiveDate}
                onChange={(effectiveDate) =>
                  setForm((f) => ({ ...f, effectiveDate }))
                }
                error={errors.effectiveDate}
                placeholder="เช่น 01 มิ.ย. 2568"
                labelClassName="text-sm font-medium text-primary"
                triggerClassName="h-11 rounded-xl border-slate-200 bg-white"
                popupMode="popover"
                disabled={saving}
              />
              <Field label="ปริมาณฐานของสูตร" required>
                <input
                  className={inputClass}
                  type="number"
                  min="0"
                  step="any"
                  aria-invalid={!!errors.batchSize}
                  value={Number.isFinite(form.batchSize) ? form.batchSize : ""}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      batchSize:
                        e.target.value === "" ? NaN : Number(e.target.value),
                    }))
                  }
                />
                <span className="mt-1.5 block text-xs text-slate-400">
                  ปริมาณที่วัตถุดิบชุดนี้ผลิตได้ต่อหนึ่งรอบ
                </span>
              </Field>
              <div className={selectWrap}>
                <MasterSelect
                  kind="units"
                  label="หน่วยฐานของสูตร *"
                  value={form.unit}
                  reference={form.masterRefs?.unit}
                  optional={false}
                  showCode={false}
                  onChange={(unit) => setForm((f) => ({ ...f, unit }))}
                />
                <p className="mt-1.5 text-xs text-slate-400">
                  หน่วยหลักสินค้า: {master.unit}
                </p>
              </div>
              <div className="hidden lg:block" />
              <div className="sm:col-span-2">
                <Field label="หมายเหตุ">
                  <input
                    className={inputClass}
                    value={form.notes}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, notes: e.target.value }))
                    }
                    placeholder="รายละเอียดการใช้งานสูตร"
                  />
                </Field>
              </div>
              <label className="flex h-11 items-center gap-3 self-end rounded-xl border border-slate-200 bg-slate-50 px-4 text-sm font-semibold text-primary sm:col-span-2 lg:col-span-1">
                <input
                  type="checkbox"
                  checked={isDefault}
                  onChange={(e) => setIsDefault(e.target.checked)}
                  className="h-4 w-4 accent-primary"
                />{" "}
                ตั้งเป็นสูตรเริ่มต้น
              </label>
            </div>
          </section>
          {itemsSection("ingredients")}
          {itemsSection("packaging")}
        </fieldset>
        <div className="sticky bottom-0 z-40 flex justify-end gap-3 border-t border-slate-100 bg-white/95 px-6 py-4 backdrop-blur">
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="rounded-xl border border-slate-200 px-5 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50"
          >
            ยกเลิก
          </button>
          <button
            type="submit"
            disabled={saving}
            className="rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-white hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {saving ? "กำลังบันทึก..." : initial ? "บันทึกการแก้ไข" : "บันทึกสูตร"}
          </button>
        </div>
      </form>
      {activeRow && (
        <PurchasingPickerDialog
          title={`เลือก${pickerLabel} (ลำดับ ${activeIndex + 1})`}
          description={
            pickerGroup === "ingredients"
              ? "ดึงข้อมูลจากทะเบียนรหัสวัตถุดิบ RM, วัสดุคงเหลือลูกค้า, วัสดุคงเหลือ และสินค้ารอบรรจุ (รายการจากทะเบียนรหัสวัตถุดิบ RM กรุณาเลือกหน่วยเองหลังเลือกรายการ)"
              : "ดึงข้อมูลจากวัสดุคงเหลือ, วัสดุคงเหลือลูกค้า และสินค้ารอบรรจุ"
          }
          rows={pickerRows}
          selectedId={activeRow.materialId || undefined}
          onClose={() => setPicker(null)}
          onClear={() =>
            updateActiveRow(() => ({
              materialId: "",
              unit: "",
              materialCode: undefined,
              materialName: undefined,
              materialSource: undefined,
            }))
          }
          onSelect={({ option }) =>
            updateActiveRow((row) => ({
              materialId: option.id,
              unit: option.unit || (row.materialId === option.id ? row.unit : ""),
              materialCode: option.code,
              materialName: option.name,
              materialSource: option.source,
            }))
          }
          extraControls={
            <div
              className="flex shrink-0 flex-wrap items-center gap-2"
              role="group"
              aria-label={`กรองแหล่งข้อมูล${pickerLabel}`}
            >
              {sourceTabs.map((tab) => (
                <Button
                  key={tab.value}
                  type="button"
                  size="sm"
                  variant={
                    sourceFilter === tab.value ? "default" : "outline"
                  }
                  className="rounded-full"
                  onClick={() => setSourceFilter(tab.value)}
                >
                  {tab.label}
                  <span
                    className={`ml-1.5 rounded-full px-1.5 text-xs tabular-nums ${sourceFilter === tab.value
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
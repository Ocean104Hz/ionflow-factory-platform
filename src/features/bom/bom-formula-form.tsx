"use client";

import { useId, useRef, useState, type ReactNode } from "react";
import { ClipboardList, Plus, Search, X } from "lucide-react";
import { Button } from "@/src/components/ui/button";
import ThaiBuddhistDatePicker from "@/src/components/ui/thai-buddhist-date-picker";
import { MasterSelect } from "@/src/features/master-data/master-select";
import { PurchasingPickerDialog } from "@/src/features/purchasing/purchasing-ui";
import {
  blankFormula,
  formulaErrors,
  formulaStatuses,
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

const sourceOrder: StockIngredientSource[] = [
  "raw_material_code",
  "customer_material",
  "remaining_material_ff",
];

type Group = "ingredients" | "packaging";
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

function MaterialSearch({
  value,
  options,
  mode,
  label,
  onSelect,
}: {
  value: string;
  options: Master[];
  mode: "code" | "name";
  label: string;
  onSelect: (m: Master) => void;
}) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const matches = options
    .filter((m) =>
      `${m.code} ${m.name}`.toLowerCase().includes(query.trim().toLowerCase()),
    )
    .slice(0, 8);
  function pick(m: Master) {
    onSelect(m);
    setOpen(false);
    setQuery("");
  }
  return (
    <div
      className="relative"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
    >
      <div className="relative">
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute left-3 top-1/2 mt-0.5 h-4 w-4 -translate-y-1/2 text-slate-400"
        />
        <input
          ref={inputRef}
          className={`${inputClass} pl-9 pr-8`}
          type="text"
          autoComplete="off"
          aria-label={label}
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          role="combobox"
          aria-autocomplete="list"
          value={open ? query : value}
          placeholder={`พิมพ์ค้นหา${label}`}
          onFocus={() => {
            setQuery(value);
            setOpen(true);
          }}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              if (open && matches[0]) pick(matches[0]);
            }
            if (e.key === "Escape" && open) {
              e.preventDefault();
              e.stopPropagation();
              setOpen(false);
            }
          }}
        />
        {(open ? query : value) && (
          <button
            type="button"
            className="absolute right-2 top-1/2 mt-0.5 -translate-y-1/2 rounded p-1 text-slate-400 hover:bg-slate-100"
            aria-label={`ล้างคำค้นหา${label}`}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              inputRef.current?.focus();
              setQuery("");
              setOpen(true);
            }}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
      {open && (
        <div
          id={listId}
          role="listbox"
          aria-label={label}
          className="absolute z-30 mt-1 max-h-48 w-full min-w-48 overflow-y-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl"
        >
          {matches.length ? (
            matches.map((m) => (
              <button
                key={m.id}
                role="option"
                aria-selected={m[mode] === value}
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(m)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    e.preventDefault();
                    e.stopPropagation();
                    inputRef.current?.focus();
                    setOpen(false);
                  }
                }}
                className="block w-full rounded-lg px-3 py-2 text-left hover:bg-primary/5 focus:bg-primary/5"
              >
                <span className="block text-xs font-bold text-primary">
                  {m.code}
                </span>
                <span className="mt-0.5 block text-xs text-slate-500">
                  {m.name}
                </span>
              </button>
            ))
          ) : (
            <p className="px-3 py-5 text-center text-xs text-slate-500">
              ไม่พบรายการที่ตรงกับคำค้นหา
            </p>
          )}
        </div>
      )}
    </div>
  );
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
  const [ingredientPickerId, setIngredientPickerId] = useState<string | null>(
    null,
  );
  const [ingredientSourceFilter, setIngredientSourceFilter] = useState<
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

  const activeIngredientIndex = ingredientPickerId
    ? ingredients.findIndex((row) => row.editorId === ingredientPickerId)
    : -1;
  const activeIngredientRow =
    activeIngredientIndex >= 0 ? ingredients[activeIngredientIndex] : undefined;

  const availableIngredientOptions = activeIngredientRow
    ? ingredientOptions.filter(
      (option) =>
        !ingredients.some(
          (other) =>
            other.editorId !== activeIngredientRow.editorId &&
            other.materialId === option.id,
        ),
    )
    : [];

  const sourceTabs = [
    {
      value: "all" as const,
      label: "ทั้งหมด",
      count: availableIngredientOptions.length,
    },
    ...sourceOrder.map((source) => ({
      value: source,
      label: stockIngredientSources[source],
      count: availableIngredientOptions.filter((item) => item.source === source)
        .length,
    })),
  ];

  const pickerRows = availableIngredientOptions
    .filter(
      (item) =>
        ingredientSourceFilter === "all" ||
        item.source === ingredientSourceFilter,
    )
    .map((item) => ({
      id: item.id,
      code: item.code || "-",
      name: item.name || "-",
      detail: item.detail,
      option: item,
    }));

  function openIngredientPicker(editorId: string) {
    setIngredientSourceFilter("all");
    setIngredientPickerId(editorId);
  }

  function showErrors(issues: FieldErrors) {
    setErrors(issues);
    requestAnimationFrame(() => errorsRef.current?.focus());
  }

  function itemsSection(group: Group) {
    const ingredient = group === "ingredients";
    const title = ingredient ? "วัตถุดิบในสูตร" : "บรรจุภัณฑ์";
    const label = ingredient ? "วัตถุดิบ" : "บรรจุภัณฑ์";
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
                ? "กดช่องรหัสวัตถุดิบหรือชื่อวัตถุดิบเพื่อเลือกจากทะเบียนรหัสวัตถุดิบ RM, วัสดุคงเหลือลูกค้า หรือวัสดุคงเหลือ"
                : "กำหนดกระสอบ ถุง ด้าย ฉลาก หรือบรรจุภัณฑ์ที่ใช้กับสูตรนี้"}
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
              if (ingredient) {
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
                  : "เลือกวัตถุดิบ";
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
                        รหัสวัตถุดิบ
                      </span>
                      <button
                        type="button"
                        disabled={saving}
                        aria-haspopup="dialog"
                        aria-label={`เลือกรหัสวัตถุดิบ ลำดับ ${index + 1}${display.code ? `: ${display.code}` : ""}`}
                        title={tooltip}
                        onClick={() => openIngredientPicker(r.editorId)}
                        className={`${inputClass} flex cursor-pointer items-center justify-between gap-2 text-left hover:border-primary/60 disabled:cursor-not-allowed disabled:opacity-50`}
                      >
                        <span
                          className={`min-w-0 flex-1 truncate ${display.found && display.code ? "font-medium text-primary" : "text-slate-400"}`}
                        >
                          {display.found
                            ? display.code || "-"
                            : "เลือกรหัสวัตถุดิบ"}
                        </span>
                        <span className="flex shrink-0 items-center border-l border-slate-200 pl-2.5 text-slate-400">
                          <Search className="h-4 w-4" aria-hidden="true" />
                        </span>
                      </button>
                    </div>
                    <div className="min-w-0">
                      <span className="block text-sm font-medium text-primary">
                        ชื่อวัตถุดิบ
                      </span>
                      <button
                        type="button"
                        disabled={saving}
                        aria-haspopup="dialog"
                        aria-label={`เลือกชื่อวัตถุดิบ ลำดับ ${index + 1}${display.name ? `: ${display.name}` : ""}`}
                        title={tooltip}
                        onClick={() => openIngredientPicker(r.editorId)}
                        className={`${inputClass} flex cursor-pointer items-center justify-between gap-2 text-left hover:border-primary/60 disabled:cursor-not-allowed disabled:opacity-50`}
                      >
                        <span
                          className={`min-w-0 flex-1 truncate ${display.found && display.name ? "font-medium text-primary" : "text-slate-400"}`}
                        >
                          {display.found
                            ? display.name || "-"
                            : "เลือกชื่อวัตถุดิบ"}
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
                      aria-label={`ลบวัตถุดิบลำดับ ${index + 1}`}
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
                        ไม่พบวัสดุเดิม กรุณาเลือกใหม่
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
              }

              const material = state.masters.find((m) => m.id === r.materialId);
              const options = state.masters.filter(
                (m) =>
                  m.id !== master.id &&
                  !rows.some(
                    (other) =>
                      other.editorId !== r.editorId && other.materialId === m.id,
                  ),
              );
              const pick = (m: Master) => {
                if (m.id !== r.materialId)
                  update(r.editorId, { materialId: m.id, unit: m.unit });
              };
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
                    <MaterialSearch
                      mode="code"
                      label={`รหัส${label}`}
                      value={material?.code ?? ""}
                      options={options}
                      onSelect={pick}
                    />
                  </div>
                  <div className="min-w-0">
                    <span className="block text-sm font-medium text-primary">
                      ชื่อ{label}
                    </span>
                    <MaterialSearch
                      mode="name"
                      label={`ชื่อ${label}`}
                      value={material?.name ?? ""}
                      options={options}
                      onSelect={pick}
                    />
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
                  {r.materialId && !material && (
                    <p className="text-xs text-rose-600 sm:col-span-full">
                      ไม่พบวัสดุเดิม กรุณาเลือกใหม่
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
      {activeIngredientRow && (
        <PurchasingPickerDialog
          title={`เลือกวัตถุดิบ (ลำดับ ${activeIngredientIndex + 1})`}
          description="ดึงข้อมูลจากทะเบียนรหัสวัตถุดิบ RM, วัสดุคงเหลือลูกค้า และวัสดุคงเหลือ (รายการจากทะเบียนรหัสวัตถุดิบ RM กรุณาเลือกหน่วยเองหลังเลือกรายการ)"
          rows={pickerRows}
          selectedId={activeIngredientRow.materialId || undefined}
          onClose={() => setIngredientPickerId(null)}
          onClear={() => {
            setIngredients((old) =>
              old.map((row) =>
                row.editorId === activeIngredientRow.editorId
                  ? {
                    ...row,
                    materialId: "",
                    unit: "",
                    materialCode: undefined,
                    materialName: undefined,
                    materialSource: undefined,
                  }
                  : row,
              ),
            );
            setIngredientPickerId(null);
          }}
          onSelect={(selected) => {
            const option = selected.option;
            setIngredients((old) =>
              old.map((row) =>
                row.editorId === activeIngredientRow.editorId
                  ? {
                    ...row,
                    materialId: option.id,
                    unit:
                      option.unit ||
                      (row.materialId === option.id ? row.unit : ""),
                    materialCode: option.code,
                    materialName: option.name,
                    materialSource: option.source,
                  }
                  : row,
              ),
            );
            setIngredientPickerId(null);
          }}
          extraControls={
            <div
              className="flex shrink-0 flex-wrap items-center gap-2"
              role="group"
              aria-label="กรองแหล่งข้อมูลวัตถุดิบ"
            >
              {sourceTabs.map((tab) => (
                <Button
                  key={tab.value}
                  type="button"
                  size="sm"
                  variant={
                    ingredientSourceFilter === tab.value ? "default" : "outline"
                  }
                  className="rounded-full"
                  onClick={() => setIngredientSourceFilter(tab.value)}
                >
                  {tab.label}
                  <span
                    className={`ml-1.5 rounded-full px-1.5 text-xs tabular-nums ${ingredientSourceFilter === tab.value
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
"use client";

import { useEffect, useId, useState, type FormEvent } from "react";

import { Button } from "@/src/components/ui/button";
import { Input } from "@/src/components/ui/input";
import { Label } from "@/src/components/ui/label";
import { Textarea } from "@/src/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/src/components/ui/dialog";

import {
  CUSTOMER_MATERIALS_PERIODS,
  CUSTOMER_MATERIALS_SO_SHEET_NAMES,
  CUSTOMER_MATERIALS_SUMMARY_LABELS,
  isCustomerMaterialsCanonicalSoSheetName,
  isCustomerMaterialsLegacySoSheetName,
  isCustomerMaterialsUnitReference,
  resolveCustomerMaterialsSoSheetName,
  validateCustomerMaterialsRow,
  type CustomerMaterialsFormErrors,
  type CustomerMaterialsFormMode,
  type CustomerMaterialsItem,
  type CustomerMaterialsRow,
  type CustomerMaterialsSummaryField,
  type CustomerMaterialsUnitReference,
} from "./stock_customer_materials_domain";

/* ---------------- types ---------------- */

interface CustomerMaterialsFormProps {
  row: CustomerMaterialsRow;
  mode: CustomerMaterialsFormMode;
  onSave: (row: CustomerMaterialsRow) => void;
  onCancel: () => void;
}

type ItemField = Exclude<
  keyof CustomerMaterialsItem,
  "id" | "source_row" | "so_sheet" | "unit" | "unit_ref"
>;
type EditableSummaryField = Exclude<
  CustomerMaterialsSummaryField,
  "physical_count" | "count_difference"
>;

/* ---------------- constants ---------------- */

const ITEM_FIELDS = [
  {
    key: "sales_customer",
    label: "ฝ่ายขาย / ลูกค้า",
    placeholder: "ระบุฝ่ายขายหรือลูกค้า",
  },
  {
    key: "material_type",
    label: "ประเภทวัสดุ",
    placeholder: "ระบุประเภทวัสดุ",
  },
  {
    key: "code",
    label: "รหัสสินค้า",
    placeholder: "ระบุรหัสสินค้า",
  },
  {
    key: "no",
    label: "No.",
    placeholder: "ระบุ No. ตามเอกสาร",
  },
  {
    key: "description",
    label: "รายละเอียด *",
    placeholder: "ระบุรายละเอียดวัสดุ",
  },
] as const satisfies readonly {
  key: ItemField;
  label: string;
  placeholder: string;
}[];

const EDITABLE_SUMMARY_FIELDS = [
  "opening_quantity",
  "received_in",
  "issued_production",
  "issued_damaged",
  "issued_other",
  "remaining_quantity",
] as const satisfies readonly EditableSummaryField[];

/* ---------------- Shared unit master (read only) ---------------- */

const MASTER_API = "/api/settings/masters";
const ORIGINAL_UNIT = "original";
const MASTER_UNIT_PREFIX = "master:";

type UnitChoice = {
  id: string;
  code: string;
  name: string;
  active: boolean;
  aliases: string[];
};

type UnitLoadState =
  | { status: "loading" }
  | { status: "ready"; units: UnitChoice[] }
  | { status: "error"; message: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizeUnit(value: string): string {
  // Same normalization as the server master resolver.
  return value.trim().toLocaleLowerCase("th");
}

function readUnitChoices(payload: unknown): UnitChoice[] {
  if (
    !isRecord(payload) ||
    payload.ok !== true ||
    !isRecord(payload.data) ||
    !Array.isArray(payload.data.rows)
  ) {
    throw new Error("ข้อมูล Master หน่วยนับตอบกลับไม่ถูกต้อง");
  }

  const units: UnitChoice[] = [];
  const ids = new Set<string>();
  const codes = new Set<string>();
  const rows: unknown[] = payload.data.rows;
  for (const row of rows) {
    if (!isRecord(row) || typeof row.kind !== "string") {
      throw new Error("ข้อมูล Master ตอบกลับไม่ถูกต้อง");
    }
    if (row.kind !== "units") continue;

    const reference = {
      kind: "units",
      id: row.id,
      code: row.code,
      name: row.name,
      value: row.name,
    };
    if (
      !isCustomerMaterialsUnitReference(reference) ||
      typeof row.active !== "boolean" ||
      !Array.isArray(row.aliases) ||
      !row.aliases.every((alias: unknown): alias is string =>
        isCustomerMaterialsUnitReference({ ...reference, value: alias }),
      ) ||
      ids.has(reference.id) ||
      codes.has(normalizeUnit(reference.code))
    ) {
      throw new Error(
        "ข้อมูล Master หน่วยนับไม่ถูกต้อง กรุณาตรวจสอบข้อมูลตั้งค่า",
      );
    }
    ids.add(reference.id);
    codes.add(normalizeUnit(reference.code));
    units.push({
      id: reference.id,
      code: reference.code,
      name: reference.name,
      active: row.active,
      aliases: [...row.aliases],
    });
  }
  return units.sort(
    (left, right) =>
      left.name.localeCompare(right.name, "th") ||
      left.code.localeCompare(right.code),
  );
}

async function loadUnitChoices(signal: AbortSignal): Promise<UnitChoice[]> {
  const response = await fetch(MASTER_API, {
    method: "GET",
    credentials: "same-origin",
    cache: "no-store",
    signal,
  });
  if (response.status === 401 || response.status === 403) {
    throw new Error("กรุณาตรวจสอบการเข้าสู่ระบบและสิทธิ์อ่าน Master หน่วยนับ");
  }
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error("โหลด Master หน่วยนับไม่สำเร็จ กรุณาลองใหม่");
  }
  return readUnitChoices(payload);
}

function canSelectUnit(
  unit: UnitChoice,
  units: readonly UnitChoice[],
): boolean {
  const key = normalizeUnit(unit.name);
  // The API resolves by name/alias, not by trusting a submitted ID. Include
  // inactive masters in ambiguity checks, exactly as the server does.
  const matches = units.filter((candidate) =>
    [candidate.name, ...candidate.aliases].some(
      (name) => normalizeUnit(name) === key,
    ),
  );
  return unit.active && matches.length === 1 && matches[0]?.id === unit.id;
}

function resolveFormUnit(
  original: CustomerMaterialsItem,
  mode: CustomerMaterialsFormMode,
  selection: string,
  load: UnitLoadState,
): Pick<CustomerMaterialsItem, "unit" | "unit_ref"> {
  // Keep historical data intact, including unlinked or inactive old units.
  if (mode === "EDIT" && selection === ORIGINAL_UNIT) {
    return {
      unit: original.unit,
      ...(original.unit_ref ? { unit_ref: original.unit_ref } : {}),
    };
  }
  if (load.status !== "ready") {
    throw new Error("กรุณาโหลด Master หน่วยนับให้สำเร็จก่อนเลือกหน่วยนับ");
  }
  const unit = load.units.find(
    (candidate) => `${MASTER_UNIT_PREFIX}${candidate.id}` === selection,
  );
  if (!unit || !canSelectUnit(unit, load.units)) {
    throw new Error("กรุณาเลือกหน่วยนับที่เปิดใช้งานและไม่ซ้ำจาก Master");
  }
  const reference: CustomerMaterialsUnitReference = {
    kind: "units",
    id: unit.id,
    code: unit.code,
    name: unit.name,
    value: unit.name,
  };
  return { unit: unit.name, unit_ref: reference };
}

/* ---------------- input normalization ---------------- */

function normalizeOptionalField(
  value: string | null,
  original: string | null,
  mode: CustomerMaterialsFormMode,
): string | null {
  // Preserve untouched source values, including null and empty strings.
  if (mode === "EDIT" && value === original) {
    return original;
  }

  return value?.trim() || null;
}

/* ---------------- component ---------------- */

/** Mount a new form for each create/edit operation, with the row as its draft. */
export function CustomerMaterialsForm({
  row,
  mode,
  onSave,
  onCancel,
}: CustomerMaterialsFormProps) {
  const formId = useId();
  const isCreate = mode === "CREATE";
  // Keep an existing legacy code unless the user explicitly changes the group.
  const originalLegacySoSheet =
    !isCreate && isCustomerMaterialsLegacySoSheetName(row.item.so_sheet)
      ? row.item.so_sheet
      : null;
  const [draft, setDraft] = useState<CustomerMaterialsRow>(() => {
    if (!isCreate || row.item.added_date) {
      return row;
    }

    // Use the browser's local date, as in the stock-products form.
    const now = new Date();
    const year = String(now.getFullYear()).padStart(4, "0");
    const month = String(now.getMonth() + 1).padStart(2, "0");
    const day = String(now.getDate()).padStart(2, "0");

    return {
      ...row,
      item: {
        ...row.item,
        added_date: `${year}-${month}-${day}`,
      },
    };
  });
  const [errors, setErrors] = useState<CustomerMaterialsFormErrors>({});
  const [unitSelection, setUnitSelection] = useState(
    isCreate ? "" : ORIGINAL_UNIT,
  );
  const [unitLoad, setUnitLoad] = useState<UnitLoadState>({
    status: "loading",
  });
  const [unitReload, setUnitReload] = useState(0);
  const period = CUSTOMER_MATERIALS_PERIODS[row.sheet_name];
  const units = unitLoad.status === "ready" ? unitLoad.units : [];
  const activeUnits = units.filter((unit) => unit.active);
  const canSubmitUnit =
    (!isCreate && unitSelection === ORIGINAL_UNIT) ||
    (unitLoad.status === "ready" &&
      activeUnits.some(
        (unit) =>
          `${MASTER_UNIT_PREFIX}${unit.id}` === unitSelection &&
          canSelectUnit(unit, units),
      ));

  useEffect(() => {
    // A fresh read for each newly opened form, including after Excel import.
    const controller = new AbortController();
    void loadUnitChoices(controller.signal)
      .then((next) => {
        if (!controller.signal.aborted) {
          setUnitLoad({ status: "ready", units: next });
        }
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) {
          setUnitLoad({
            status: "error",
            message:
              cause instanceof Error
                ? cause.message
                : "โหลด Master หน่วยนับไม่สำเร็จ",
          });
        }
      });
    return () => controller.abort();
  }, [unitReload]);

  function retryUnits() {
    setUnitLoad({ status: "loading" });
    setUnitReload((previous) => previous + 1);
    clearError("unit");
  }

  function clearError(key: string) {
    setErrors((previous) => {
      const next = { ...previous };
      delete next[key];
      return next;
    });
  }

  function updateItem(key: ItemField, value: string) {
    setDraft((previous) => ({
      ...previous,
      item: {
        ...previous.item,
        [key]: value,
      },
    }));
    clearError(key);
  }

  function updateSoSheet(value: string) {
    const soSheet = isCustomerMaterialsCanonicalSoSheetName(value)
      ? value
      : originalLegacySoSheet !== null && value === originalLegacySoSheet
        ? originalLegacySoSheet
        : null;
    if (value !== "" && soSheet === null) {
      return;
    }

    setDraft((previous) => ({
      ...previous,
      item: {
        ...previous.item,
        so_sheet: soSheet,
      },
    }));
    clearError("so_sheet");
  }

  function updateSummary(key: EditableSummaryField, value: string) {
    setDraft((previous) => ({
      ...previous,
      summary: {
        ...previous.summary,
        [key]: value,
      },
    }));
    clearError(key);
  }

  /* ---------------- submit ---------------- */

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    let selectedUnit: Pick<CustomerMaterialsItem, "unit" | "unit_ref">;
    try {
      selectedUnit = resolveFormUnit(row.item, mode, unitSelection, unitLoad);
    } catch (cause) {
      setErrors((previous) => ({
        ...previous,
        unit: cause instanceof Error ? cause.message : "กรุณาเลือกหน่วยนับ",
      }));
      return;
    }

    const nextRow: CustomerMaterialsRow = {
      ...draft,
      item: {
        ...draft.item,
        ...(draft.item.added_date !== undefined
          ? { added_date: draft.item.added_date?.trim() || null }
          : {}),
        sales_customer: normalizeOptionalField(
          draft.item.sales_customer,
          row.item.sales_customer,
          mode,
        ),
        material_type: normalizeOptionalField(
          draft.item.material_type,
          row.item.material_type,
          mode,
        ),
        code: normalizeOptionalField(draft.item.code, row.item.code, mode),
        no: normalizeOptionalField(draft.item.no, row.item.no, mode),
        description:
          mode === "EDIT" && draft.item.description === row.item.description
            ? row.item.description
            : draft.item.description.trim(),
        ...selectedUnit,
      },
      // These values belong to the separate daily and count forms.
      daily: row.daily,
      summary: {
        ...draft.summary,
        physical_count: row.summary.physical_count,
        count_difference: row.summary.count_difference,
      },
    };

    const nextErrors = validateCustomerMaterialsRow(
      nextRow,
      mode,
      isCreate ? undefined : row,
    );
    setErrors(nextErrors);

    if (Object.keys(nextErrors).length > 0) {
      return;
    }

    onSave(nextRow);
  }

  /* ---------------- render ---------------- */

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) {
          onCancel();
        }
      }}
    >
      <DialogContent className="max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-none overflow-y-auto sm:max-w-4xl lg:max-w-6xl xl:max-w-7xl">
        <div className="space-y-1 pr-6">
          <DialogTitle>
            {isCreate ? "เพิ่มวัสดุใหม่" : "แก้ไขข้อมูลวัสดุ"}
          </DialogTitle>
          <DialogDescription>
            เพิ่มหรือแก้ไขข้อมูลวัสดุและยอดสรุปลงฉบับร่างของงวดที่เลือก
            โดยไม่คำนวณยอดคงเหลืออัตโนมัติ
          </DialogDescription>
        </div>

        <form noValidate className="min-w-0 space-y-5" onSubmit={handleSubmit}>
          {/* Selected worksheet: fixed for this operation. */}
          <div className="rounded-lg border border-border bg-muted/30 p-3">
            <p className="text-xs font-medium text-muted-foreground">
              งวดข้อมูล
            </p>
            <p className="mt-1 text-sm font-semibold">
              {period.label} ({row.sheet_name})
            </p>
          </div>

          {errors.id && (
            <p role="alert" className="text-sm text-destructive">
              {errors.id}
            </p>
          )}

          {/* Material information: added date, SO group and Excel A:F. */}
          <section className="space-y-4 rounded-xl border border-border bg-card p-4">
            <div>
              <h3 className="text-sm font-semibold">ข้อมูลวัสดุ</h3>
              <p className="mt-1 text-xs text-muted-foreground">
                ช่องที่มีเครื่องหมาย * จำเป็นต้องกรอก
              </p>
            </div>

            <div className="grid items-start gap-4 sm:grid-cols-2">
              <div className="grid min-w-0 gap-2">
                <Label htmlFor={`${formId}-added-date`}>
                  วันที่เพิ่มวัสดุ{isCreate ? " *" : ""}
                </Label>
                <Input
                  id={`${formId}-added-date`}
                  name="added_date"
                  type="date"
                  value={draft.item.added_date ?? ""}
                  required={isCreate}
                  className="w-full"
                  aria-invalid={Boolean(errors.added_date)}
                  aria-describedby={
                    errors.added_date
                      ? `${formId}-added-date-hint ${formId}-added-date-error`
                      : `${formId}-added-date-hint`
                  }
                  onChange={(event) =>
                    updateItem("added_date", event.currentTarget.value)
                  }
                />
                <p
                  id={`${formId}-added-date-hint`}
                  className="text-xs text-muted-foreground"
                >
                  วันที่เพิ่มรายการวัสดุ ไม่ใช่วันที่รับ-จ่าย
                  และไม่เปลี่ยนงวดข้อมูล
                </p>
                {errors.added_date && (
                  <p
                    id={`${formId}-added-date-error`}
                    role="alert"
                    className="text-xs text-destructive"
                  >
                    {errors.added_date}
                  </p>
                )}
              </div>
              <div className="grid min-w-0 gap-2">
                <Label htmlFor={`${formId}-so-sheet`}>
                  กลุ่ม SO{isCreate ? " *" : ""}
                </Label>
                <select
                  id={`${formId}-so-sheet`}
                  name="so_sheet"
                  value={
                    isCreate &&
                    !isCustomerMaterialsCanonicalSoSheetName(draft.item.so_sheet)
                      ? ""
                      : (draft.item.so_sheet ?? "")
                  }
                  required={isCreate}
                  aria-invalid={Boolean(errors.so_sheet)}
                  aria-describedby={
                    errors.so_sheet
                      ? `${formId}-so-sheet-hint ${formId}-so-sheet-error`
                      : `${formId}-so-sheet-hint`
                  }
                  className="h-10 w-full min-w-0 rounded-md border border-input bg-background px-3 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/50"
                  onChange={(event) => updateSoSheet(event.currentTarget.value)}
                >
                  <option value="" disabled={isCreate}>
                    {isCreate ? "กรุณาเลือก SO" : "ยังไม่ระบุ SO"}
                  </option>
                  {originalLegacySoSheet !== null && (
                    <option value={originalLegacySoSheet}>
                      {resolveCustomerMaterialsSoSheetName(
                        originalLegacySoSheet,
                      )}{" "}
                      (คงข้อมูลเดิม: {originalLegacySoSheet})
                    </option>
                  )}
                  {CUSTOMER_MATERIALS_SO_SHEET_NAMES.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
                <p
                  id={`${formId}-so-sheet-hint`}
                  className="text-xs text-muted-foreground"
                >
                  กลุ่ม SO แยกจากข้อมูลฝ่ายขาย / ลูกค้าใน Excel
                </p>
                {errors.so_sheet && (
                  <p
                    id={`${formId}-so-sheet-error`}
                    role="alert"
                    className="text-xs text-destructive"
                  >
                    {errors.so_sheet}
                  </p>
                )}
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              {ITEM_FIELDS.map((field) => {
                const inputId = `${formId}-${field.key}`;
                const error = errors[field.key];

                return (
                  <div
                    key={field.key}
                    className={
                      field.key === "description"
                        ? "grid min-w-0 gap-2 sm:col-span-2"
                        : "grid min-w-0 gap-2"
                    }
                  >
                    <Label htmlFor={inputId}>{field.label}</Label>
                    <Input
                      id={inputId}
                      name={field.key}
                      type="text"
                      value={draft.item[field.key] ?? ""}
                      placeholder={field.placeholder}
                      required={field.key === "description"}
                      autoComplete="off"
                      aria-invalid={Boolean(error)}
                      aria-describedby={error ? `${inputId}-error` : undefined}
                      onChange={(event) =>
                        updateItem(field.key, event.currentTarget.value)
                      }
                    />
                    {error && (
                      <p
                        id={`${inputId}-error`}
                        role="alert"
                        className="text-xs text-destructive"
                      >
                        {error}
                      </p>
                    )}
                  </div>
                );
              })}
              <div className="grid min-w-0 gap-2">
                <Label htmlFor={`${formId}-unit`}>
                  หน่วยนับ{isCreate ? " *" : ""}
                </Label>
                <select
                  id={`${formId}-unit`}
                  name="unit"
                  value={unitSelection}
                  required={isCreate}
                  aria-invalid={Boolean(errors.unit)}
                  aria-describedby={
                    errors.unit
                      ? `${formId}-unit-hint ${formId}-unit-error`
                      : `${formId}-unit-hint`
                  }
                  className="h-10 w-full min-w-0 rounded-md border border-input bg-background px-3 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-50"
                  disabled={isCreate && unitLoad.status !== "ready"}
                  onChange={(event) => {
                    setUnitSelection(event.currentTarget.value);
                    clearError("unit");
                  }}
                >
                  {isCreate ? (
                    <option value="" disabled>
                      {unitLoad.status === "loading"
                        ? "กำลังโหลดหน่วยนับ..."
                        : "กรุณาเลือกหน่วยนับ"}
                    </option>
                  ) : (
                    <option value={ORIGINAL_UNIT}>
                      {row.item.unit?.trim() || "ไม่ระบุหน่วยนับ"}{" "}
                      (คงข้อมูลเดิม)
                    </option>
                  )}
                  {activeUnits.map((unit) => (
                    <option
                      key={unit.id}
                      value={`${MASTER_UNIT_PREFIX}${unit.id}`}
                      disabled={!canSelectUnit(unit, units)}
                    >
                      {unit.name} ({unit.code})
                      {!canSelectUnit(unit, units)
                        ? " · ชื่อหรือ aliases ซ้ำ"
                        : ""}
                    </option>
                  ))}
                  {unitSelection !== ORIGINAL_UNIT &&
                    unitSelection !== "" &&
                    !activeUnits.some(
                      (unit) =>
                        `${MASTER_UNIT_PREFIX}${unit.id}` === unitSelection,
                    ) && (
                      <option value={unitSelection} disabled>
                        หน่วยนับที่เลือกไม่พร้อมใช้งาน กรุณาเลือกใหม่
                      </option>
                    )}
                </select>
                <p
                  id={`${formId}-unit-hint`}
                  className="text-xs text-muted-foreground"
                >
                  เลือกจาก Master หน่วยนับส่วนกลาง ไม่สร้างหน่วยใหม่จากฟอร์มนี้
                </p>
                {!isCreate && unitSelection === ORIGINAL_UNIT && (
                  <p className="text-xs text-muted-foreground">
                    {row.item.unit_ref
                      ? `ข้อมูลอ้างอิงเดิม: ${row.item.unit_ref.name} (${row.item.unit_ref.code})`
                      : "รายการเดิมยังไม่มีข้อมูลอ้างอิง Master สามารถคงค่าเดิมหรือเลือกหน่วยจาก Master เพื่อเชื่อมข้อมูล"}
                  </p>
                )}
                {unitLoad.status === "loading" && (
                  <p role="status" className="text-xs text-muted-foreground">
                    กำลังโหลด Master หน่วยนับ...
                  </p>
                )}
                {unitLoad.status === "error" && (
                  <div className="flex flex-wrap items-center gap-2">
                    <p role="alert" className="text-xs text-destructive">
                      {unitLoad.message}
                    </p>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={retryUnits}
                    >
                      โหลดหน่วยนับใหม่
                    </Button>
                  </div>
                )}
                {unitLoad.status === "ready" &&
                  !activeUnits.some((unit) => canSelectUnit(unit, units)) && (
                    <p role="status" className="text-xs text-muted-foreground">
                      ไม่พบหน่วยนับที่เลือกได้ กรุณาตรวจสอบข้อมูลตั้งค่า
                    </p>
                  )}
                {errors.unit && (
                  <p
                    id={`${formId}-unit-error`}
                    role="alert"
                    className="text-xs text-destructive"
                  >
                    {errors.unit}
                  </p>
                )}
              </div>
            </div>
          </section>

          {/* Manually maintained summary: Excel G:L. */}
          <section className="space-y-4 rounded-xl border border-border bg-card p-4">
            <div>
              <h3 className="text-sm font-semibold">ข้อมูลยอดสรุปวัสดุ</h3>
              <p className="mt-1 text-xs text-muted-foreground">
                กรอกยอดแต่ละช่องแยกกันตามข้อมูลจริง ช่องว่างและตัวเลข 0
                มีความหมายแตกต่างกัน
              </p>
            </div>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {EDITABLE_SUMMARY_FIELDS.map((field) => {
                const inputId = `${formId}-summary-${field}`;
                const error = errors[field];

                return (
                  <div key={field} className="grid min-w-0 gap-2">
                    <Label htmlFor={inputId}>
                      {CUSTOMER_MATERIALS_SUMMARY_LABELS[field]}
                    </Label>
                    <Input
                      id={inputId}
                      name={field}
                      type="text"
                      inputMode="decimal"
                      autoComplete="off"
                      placeholder="ระบุจำนวน"
                      value={draft.summary[field]}
                      className="text-right tabular-nums"
                      aria-invalid={Boolean(error)}
                      aria-describedby={error ? `${inputId}-error` : undefined}
                      onChange={(event) =>
                        updateSummary(field, event.currentTarget.value)
                      }
                    />
                    {error && (
                      <p
                        id={`${inputId}-error`}
                        role="alert"
                        className="text-xs text-destructive"
                      >
                        {error}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          {/* Remark: Excel O. */}
          <section className="space-y-3 rounded-xl border border-border bg-card p-4">
            <Label htmlFor={`${formId}-remark`}>หมายเหตุ</Label>
            <Textarea
              id={`${formId}-remark`}
              name="remark"
              rows={3}
              value={draft.remark}
              placeholder="ระบุหมายเหตุเพิ่มเติม"
              onChange={(event) => {
                const remark = event.currentTarget.value;
                setDraft((previous) => ({ ...previous, remark }));
              }}
            />
          </section>

          <p className="rounded-lg border border-border bg-muted/30 p-3 text-xs leading-relaxed text-muted-foreground">
            การเพิ่มหรือแก้ไขในฟอร์มนี้จะอยู่ในฉบับร่างเท่านั้น
            กรุณากดบันทึกข้อมูลจากหน้าหลักเพื่อจัดเก็บลงฐานข้อมูล
          </p>

          <div className="flex flex-wrap justify-end gap-2 border-t border-border pt-4">
            <Button type="button" variant="outline" onClick={onCancel}>
              ยกเลิก
            </Button>
            <Button type="submit" disabled={!canSubmitUnit}>
              {isCreate ? "เพิ่มลงฉบับร่าง" : "บันทึกลงฉบับร่าง"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

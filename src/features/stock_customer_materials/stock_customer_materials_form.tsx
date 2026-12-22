"use client";

import { useId, useState, type FormEvent } from "react";
import { PackagePlus } from "lucide-react";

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
  MASTER_UNIT_PREFIX,
  canSelectUnit,
  useUnitMaster,
  type UnitLoadState,
} from "@/src/features/master-data/use-unit-master";

import {
  CUSTOMER_MATERIALS_PERIODS,
  CUSTOMER_MATERIALS_SO_SHEET_NAMES,
  CUSTOMER_MATERIALS_SUMMARY_LABELS,
  isCustomerMaterialsCanonicalSoSheetName,
  isCustomerMaterialsLegacySoSheetName,
  resolveCustomerMaterialsSoSheetName,
  resolveCustomerMaterialsReportPeriod,
  validateCustomerMaterialsRow,
  type CustomerMaterialsFormErrors,
  type CustomerMaterialsFormMode,
  type CustomerMaterialsItem,
  type CustomerMaterialsReportPeriodRef,
  type CustomerMaterialsRow,
  type CustomerMaterialsSummaryField,
  type CustomerMaterialsUnitReference,
} from "./stock_customer_materials_domain";

/* ---------------- types ---------------- */

export type CustomerMaterialsReportFormRow = Omit<
  CustomerMaterialsRow,
  "sheet_name"
> &
  CustomerMaterialsReportPeriodRef;

type MaterialFormRow = CustomerMaterialsRow | CustomerMaterialsReportFormRow;

interface CustomerMaterialsFormProps<Row extends MaterialFormRow> {
  row: Row;
  mode: CustomerMaterialsFormMode;
  onSave: (row: Row) => void;
  onCancel: () => void;
}

/** The legacy material validator reads only item/summary fields. As in the
 * year-aware API, use a common-field projection only for that validation.
 * Never use this projection as a saved row, period, or calendar. */
function materialValidationRow(row: MaterialFormRow): CustomerMaterialsRow {
  if (!("report_year_be" in row)) return row;
  const { item, summary, remark, daily } = row;
  return { sheet_name: "JAN", item, summary, remark, daily };
}

function validateMaterialFormRow(
  row: MaterialFormRow,
  mode: CustomerMaterialsFormMode,
  previous?: MaterialFormRow,
): CustomerMaterialsFormErrors {
  return validateCustomerMaterialsRow(
    materialValidationRow(row),
    mode,
    previous === undefined ? undefined : materialValidationRow(previous),
  );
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
    label: "รายละเอียด",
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

/* ---------------- Form-specific unit selection ---------------- */

const ORIGINAL_UNIT = "original";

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
export function CustomerMaterialsForm<Row extends MaterialFormRow>({
  row,
  mode,
  onSave,
  onCancel,
}: CustomerMaterialsFormProps<Row>) {
  const formId = useId();
  const isCreate = mode === "CREATE";
  // Keep an existing legacy code unless the user explicitly changes the group.
  const originalLegacySoSheet =
    !isCreate && isCustomerMaterialsLegacySoSheetName(row.item.so_sheet)
      ? row.item.so_sheet
      : null;
  const [draft, setDraft] = useState<Row>(() => {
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
  const { unitLoad, units, activeUnits, selectableUnits, reloadUnits } =
    useUnitMaster();
  const period =
    "report_year_be" in row
      ? resolveCustomerMaterialsReportPeriod(row.report_year_be, row.sheet_name)
      : CUSTOMER_MATERIALS_PERIODS[row.sheet_name];
  const canSubmitUnit =
    (!isCreate && unitSelection === ORIGINAL_UNIT) ||
    selectableUnits.some(
      (unit) => `${MASTER_UNIT_PREFIX}${unit.id}` === unitSelection,
    );

  function retryUnits() {
    reloadUnits();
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
    if (!period) {
      setErrors((previous) => ({ ...previous, period: "งวดข้อมูลไม่ถูกต้อง" }));
      return;
    }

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

    const nextRow: Row = {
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

    const nextErrors = validateMaterialFormRow(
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
      <DialogContent className="flex h-dvh max-h-dvh w-screen max-w-none flex-col gap-0 overflow-hidden rounded-none bg-background p-0 sm:h-[calc(100dvh-2rem)] sm:max-h-[calc(100dvh-2rem)] sm:w-[calc(100vw-2rem)] sm:max-w-none sm:rounded-xl lg:w-[calc(100vw-3rem)] 2xl:w-[calc(100vw-4rem)] factory-itech-theme factory-stock-material-theme">
        <div className="min-w-0 shrink-0 space-y-1 border-b border-border bg-background px-4 py-4 pr-12 sm:px-6 sm:pr-12">
          <div className="flex items-center gap-2">
            <PackagePlus
              className="size-5 shrink-0 text-primary"
              aria-hidden="true"
            />
            <DialogTitle className="text-lg font-semibold">
              {isCreate ? "เพิ่มวัสดุใหม่" : "แก้ไขข้อมูลวัสดุ"}
            </DialogTitle>
          </div>
          <DialogDescription className="text-sm leading-relaxed">
            เพิ่มหรือแก้ไขข้อมูลวัสดุและยอดสรุปลงฉบับร่างของงวดที่เลือก
            โดยไม่คำนวณยอดคงเหลืออัตโนมัติ
          </DialogDescription>
        </div>

        <form
          noValidate
          onSubmit={handleSubmit}
          className="flex min-h-0 flex-1 flex-col overflow-hidden"
        >
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5">
            {errors.period && (
              <p role="alert" className="text-sm text-destructive">
                {errors.period}
              </p>
            )}
            {errors.id && (
              <p role="alert" className="text-sm text-destructive">
                {errors.id}
              </p>
            )}

            {/* Material information: added date, SO group and Excel A:F. */}
            <section
              aria-labelledby={`${formId}-material-heading`}
              className="min-w-0 space-y-4 rounded-xl border border-border bg-card p-4 sm:p-5"
            >
              <div>
                <div className="flex items-center gap-2">
                  <span
                    aria-hidden="true"
                    className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary"
                  >
                    1
                  </span>
                  <h3
                    id={`${formId}-material-heading`}
                    className="text-sm font-semibold text-foreground"
                  >
                    ข้อมูลวัสดุ
                  </h3>
                </div>
              </div>

              <div className="grid min-w-0 items-start gap-4 sm:grid-cols-2">
                <div className="min-w-0 space-y-2">
                  <Label htmlFor={`${formId}-added-date`}>
                    วันที่เพิ่มวัสดุ{isCreate ? "" : ""}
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
                <div className="min-w-0 space-y-2">
                  <Label htmlFor={`${formId}-so-sheet`}>
                    กลุ่ม SO{isCreate ? "" : ""}
                  </Label>
                  <select
                    id={`${formId}-so-sheet`}
                    name="so_sheet"
                    value={
                      isCreate &&
                      !isCustomerMaterialsCanonicalSoSheetName(
                        draft.item.so_sheet,
                      )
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
                    className="h-10 w-full min-w-0 rounded-md border border-input bg-surface px-3 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/50"
                    onChange={(event) =>
                      updateSoSheet(event.currentTarget.value)
                    }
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

              <div className="grid min-w-0 gap-4 sm:grid-cols-2">
                {ITEM_FIELDS.map((field) => {
                  const inputId = `${formId}-${field.key}`;
                  const error = errors[field.key];

                  return (
                    <div key={field.key} className="min-w-0 space-y-2">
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
                        aria-describedby={
                          error ? `${inputId}-error` : undefined
                        }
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
                <div className="min-w-0 space-y-2">
                  <Label htmlFor={`${formId}-unit`}>
                    หน่วยนับ{isCreate ? "" : ""}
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
                    className="h-10 w-full min-w-0 rounded-md border border-input bg-surface px-3 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-50"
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
                        {unit.name}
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

                  {!isCreate && unitSelection === ORIGINAL_UNIT && (
                    <p className="text-xs text-muted-foreground">
                      {row.item.unit_ref
                        ? `ข้อมูลอ้างอิงเดิม: ${row.item.unit_ref.name}`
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
                    selectableUnits.length === 0 && (
                      <p
                        role="status"
                        className="text-xs text-muted-foreground"
                      >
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
            <section
              aria-labelledby={`${formId}-summary-heading`}
              className="min-w-0 space-y-5 rounded-xl border border-border bg-card p-4 sm:p-5"
            >
              <div className="flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary"
                >
                  2
                </span>

                <h3
                  id={`${formId}-summary-heading`}
                  className="text-sm font-semibold text-foreground"
                >
                  ข้อมูลยอดสรุปวัสดุ
                </h3>
              </div>

              {[
                {
                  title: "ยอดยกมา",
                  gridClassName: "grid-cols-1",
                  fields: ["opening_quantity"],
                },
                {
                  title: "รับเข้า",
                  gridClassName: "grid-cols-1",
                  fields: ["received_in"],
                },
                {
                  title: "จ่ายออก",
                  gridClassName: "grid-cols-1 sm:grid-cols-3",
                  fields: [
                    "issued_production",
                    "issued_damaged",
                    "issued_other",
                  ],
                },
                {
                  title: "ยอดคงเหลือ",
                  gridClassName: "grid-cols-1",
                  fields: ["remaining_quantity"],
                },
              ].map((group, index) => (
                <div
                  key={group.title}
                  className={
                    index === 0
                      ? "min-w-0 space-y-3"
                      : "min-w-0 space-y-3 border-t border-border pt-4"
                  }
                >
                  <h4 className="text-sm font-semibold text-black">
                    {group.title}
                  </h4>

                  <div className={`grid min-w-0 gap-4 ${group.gridClassName}`}>
                    {EDITABLE_SUMMARY_FIELDS.filter((field) =>
                      group.fields.includes(field),
                    ).map((field) => {
                      const inputId = `${formId}-summary-${field}`;
                      const error = errors[field];

                      return (
                        <div key={field} className="min-w-0 space-y-2">
                          <Label htmlFor={inputId}>
                            {CUSTOMER_MATERIALS_SUMMARY_LABELS[field]}
                          </Label>

                          <Input
                            id={inputId}
                            name={field}
                            type="text"
                            inputMode="decimal"
                            autoComplete="off"
                            placeholder=""
                            value={draft.summary[field]}
                            className="text-right tabular-nums"
                            aria-invalid={Boolean(error)}
                            aria-describedby={
                              error ? `${inputId}-error` : undefined
                            }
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
                </div>
              ))}
            </section>

            {/* Remark: Excel O. */}
            <section
              aria-labelledby={`${formId}-remark-heading`}
              className="min-w-0 space-y-4 rounded-xl border border-border bg-card p-4 sm:p-5"
            >
              <div className="flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary"
                >
                  3
                </span>
                <h3
                  id={`${formId}-remark-heading`}
                  className="text-sm font-semibold text-foreground"
                >
                  <Label htmlFor={`${formId}-remark`}>หมายเหตุ</Label>
                </h3>
              </div>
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
          </div>

          <div className="shrink-0 border-t border-border bg-background px-4 py-3 shadow-sm sm:px-6">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-xs leading-relaxed text-muted-foreground">
                การเพิ่มหรือแก้ไขในฟอร์มนี้จะอยู่ในฉบับร่างเท่านั้น
                กรุณากดบันทึกข้อมูลจากหน้าหลักเพื่อจัดเก็บลงฐานข้อมูล
              </p>
              <div className="flex shrink-0 justify-end gap-2">
                <Button type="button" variant="outline" onClick={onCancel}>
                  ยกเลิก
                </Button>
                <Button type="submit" disabled={!period || !canSubmitUnit}>
                  <PackagePlus className="size-4" aria-hidden="true" />
                  {isCreate ? "เพิ่มลงฉบับร่าง" : "บันทึกลงฉบับร่าง"}
                </Button>
              </div>
            </div>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

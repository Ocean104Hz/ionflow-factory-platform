"use client";

import { useId, useState, type FormEvent } from "react";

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
  validateStockProductsRow,
  type StockProductsFormErrors,
  type StockProductsItem,
  type StockProductsStockRow,
  type StockProductsSummaryField,
  type StockProductsUnitReference,
} from "./stock_products_domain";

/* ---------------- types ---------------- */

interface StockProductsFormProps {
  row: StockProductsStockRow;
  mode: "CREATE" | "EDIT";
  onSave: (row: StockProductsStockRow) => void;
  onCancel: () => void;
}

type ItemField = "code" | "name" | "group" | "added_date";

/* ---------------- constants ---------------- */

const SUMMARY_FIELDS = [
  { key: "balance_quantity", label: "ยอด (F)" },
  { key: "received_in", label: "รับเข้า" },
  { key: "received_return", label: "รับคืน" },
  { key: "issued_customer", label: "จ่ายลูกค้า" },
  { key: "issued_promotion", label: "ส่งเสริมการขาย" },
  { key: "issued_office_sample", label: "ตัวอย่าง" },
  { key: "issued_other", label: "จ่ายอื่น" },
  { key: "damaged", label: "ชำรุด" },
  { key: "remaining_quantity", label: "คงเหลือ" },
  { key: "physical_count", label: "ตรวจนับ" },
  { key: "count_difference", label: "ผลต่าง" },
] as const satisfies readonly {
  key: StockProductsSummaryField;
  label: string;
}[];

const ITEM_FIELDS = [
  {
    key: "code",
    label: "รหัสสินค้า",
    placeholder: "กรอกรหัสสินค้า",
  },
  {
    key: "group",
    label: "ประเภทสินค้า",
    placeholder: "กรอกประเภทสินค้า",
  },
  {
    key: "name",
    label: "ชื่อสินค้า *",
    placeholder: "กรอกชื่อสินค้า",
  },
] as const satisfies readonly {
  key: ItemField;
  label: string;
  placeholder: string;
}[];

/* ---------------- Form-specific unit policy ---------------- */

const ORIGINAL_UNIT = "original";

function resolveFormUnit(
  original: StockProductsItem,
  mode: StockProductsFormProps["mode"],
  selection: string,
  load: UnitLoadState,
): Pick<StockProductsItem, "unit" | "unit_ref"> {
  // Do not rewrite historical text or references on unrelated edits.
  if (mode === "EDIT" && selection === ORIGINAL_UNIT) {
    return {
      unit: original.unit,
      ...(original.unit_ref ? { unit_ref: original.unit_ref } : {}),
    };
  }

  // The existing product form does not require a unit. Blank is not a master.
  if (selection === "") return { unit: null };

  if (load.status !== "ready") {
    throw new Error("กรุณาโหลด Master หน่วยนับให้สำเร็จก่อนเลือกหน่วยนับ");
  }

  const unit = load.units.find(
    (candidate) => `${MASTER_UNIT_PREFIX}${candidate.id}` === selection,
  );
  if (!unit || !canSelectUnit(unit, load.units)) {
    throw new Error("กรุณาเลือกหน่วยนับที่เปิดใช้งานและไม่ซ้ำจาก Master");
  }

  const reference: StockProductsUnitReference = {
    kind: "units",
    id: unit.id,
    code: unit.code,
    name: unit.name,
    value: unit.name,
  };

  return { unit: unit.name, unit_ref: reference };
}

/* ---------------- component ---------------- */

export function StockProductsForm({
  row,
  mode,
  onSave,
  onCancel,
}: StockProductsFormProps) {
  const formId = useId();
  const isCreate = mode === "CREATE";

  const [draft, setDraft] = useState<StockProductsStockRow>(row);
  const [errors, setErrors] = useState<StockProductsFormErrors>({});
  const [unitSelection, setUnitSelection] = useState(
    isCreate ? "" : ORIGINAL_UNIT,
  );
  const { unitLoad, activeUnits, selectableUnits, reloadUnits } =
    useUnitMaster();

  const canSubmitUnit =
    unitSelection === "" ||
    (!isCreate && unitSelection === ORIGINAL_UNIT) ||
    selectableUnits.some(
      (unit) => `${MASTER_UNIT_PREFIX}${unit.id}` === unitSelection,
    );
  const originalUnitLabel = row.item.unit_ref
    ? `${row.item.unit_ref.name} (${row.item.unit_ref.code})`
    : row.item.unit?.trim() || "ไม่ระบุ";
  const unitInputId = `${formId}-unit`;

  function clearError(key: string) {
    setErrors((previous) => {
      const next = { ...previous };
      delete next[key];
      return next;
    });
  }

  /* ---------------- update item ---------------- */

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

  function updateUnit(value: string) {
    setUnitSelection(value);
    clearError("unit");
  }

  function retryUnits() {
    reloadUnits();
    clearError("unit");
  }

  /* ---------------- update summary ---------------- */

  function updateSummary(key: StockProductsSummaryField, value: string) {
    setDraft((previous) => ({
      ...previous,
      summary: {
        ...previous.summary,
        [key]: value,
      },
    }));
  }

  /* ---------------- submit ---------------- */

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    let selectedUnit: Pick<StockProductsItem, "unit" | "unit_ref">;
    try {
      selectedUnit = resolveFormUnit(row.item, mode, unitSelection, unitLoad);
    } catch (cause) {
      setErrors((previous) => ({
        ...previous,
        unit: cause instanceof Error ? cause.message : "กรุณาตรวจสอบหน่วยนับ",
      }));
      return;
    }

    // Remove an old reference before applying the newly selected unit. The
    // original selection above is the only path that preserves the old pair.
    const item = { ...draft.item };
    delete item.unit_ref;

    const nextRow: StockProductsStockRow = {
      ...draft,
      item: {
        ...item,
        added_date: draft.item.added_date?.trim() || null,
        code: draft.item.code?.trim() || null,
        name: draft.item.name.trim(),
        group: draft.item.group?.trim() || null,
        ...selectedUnit,
      },
    };

    const nextErrors = validateStockProductsRow(nextRow, mode);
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
      <DialogContent
        className="
          factory-itech-theme factory-stock-material-theme
          max-h-[calc(100dvh-2rem)]
          w-[calc(100vw-2rem)]
          max-w-none
          overflow-y-auto
          sm:max-w-2xl
          lg:max-w-4xl
        "
      >
        {/* Header */}

        <div className="space-y-1 pr-6">
          <DialogTitle>
            {isCreate ? "เพิ่มสินค้าใหม่" : "แก้ไขข้อมูลสินค้า"}
          </DialogTitle>

          <DialogDescription>
            {isCreate
              ? "เพิ่มข้อมูลสินค้าและยอดสรุปสต็อก โดยไม่สร้างรายการ SO"
              : "แก้ไขข้อมูลสินค้าและยอดสรุป โดยไม่แก้ไขรายการ SO เดิมอัตโนมัติ"}
          </DialogDescription>
        </div>

        <form noValidate className="min-w-0 space-y-5" onSubmit={handleSubmit}>
          {/* Product information */}

          <section className="space-y-4 rounded-xl border border-border bg-card p-4">
            <div>
              <h3 className="text-sm font-semibold">ข้อมูลสินค้า</h3>

              <p className="mt-1 text-xs text-muted-foreground">
                ช่องที่มีเครื่องหมาย * จำเป็นต้องกรอก
              </p>
            </div>

            <div className="grid gap-2">
              <Label htmlFor={`${formId}-added-date`}>
                วันที่เพิ่มสินค้า{isCreate ? " *" : ""}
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
                  errors.added_date ? `${formId}-added-date-error` : undefined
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

            <div className="grid gap-4 sm:grid-cols-2">
              {ITEM_FIELDS.map((field) => {
                const inputId = `${formId}-${field.key}`;

                const error = errors[field.key];

                return (
                  <div key={field.key} className="grid min-w-0 gap-2">
                    <Label htmlFor={inputId}>{field.label}</Label>

                    <Input
                      id={inputId}
                      name={field.key}
                      value={draft.item[field.key] ?? ""}
                      placeholder={field.placeholder}
                      required={field.key === "name"}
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
                <Label htmlFor={unitInputId}>หน่วยนับ</Label>
                <select
                  id={unitInputId}
                  name="unit"
                  value={unitSelection}
                  aria-invalid={Boolean(errors.unit)}
                  aria-describedby={
                    errors.unit
                      ? `${unitInputId}-hint ${unitInputId}-error`
                      : `${unitInputId}-hint`
                  }
                  onChange={(event) => updateUnit(event.currentTarget.value)}
                  className="h-9 w-full min-w-0 rounded-md border border-input bg-surface px-3 py-1 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-invalid:border-destructive"
                >
                  {!isCreate && (
                    <option value={ORIGINAL_UNIT}>
                      คงหน่วยนับเดิม: {originalUnitLabel}
                    </option>
                  )}
                  <option value="">ไม่ระบุหน่วยนับ</option>
                  {selectableUnits.map((unit) => (
                    <option
                      key={unit.id}
                      value={`${MASTER_UNIT_PREFIX}${unit.id}`}
                    >
                      {unit.name}
                    </option>
                  ))}
                </select>

                <p
                  id={`${unitInputId}-hint`}
                  className="text-xs text-muted-foreground"
                >
                  เลือกจากหน่วยนับกลาง หรือไม่ระบุหน่วยนับตามเงื่อนไขเดิม
                </p>

                {!isCreate && unitSelection === ORIGINAL_UNIT && (
                  <p className="wrap-break-word text-xs text-muted-foreground">
                    ข้อความหน่วยเดิม: {row.item.unit || "ไม่ระบุ"}
                    {row.item.unit_ref
                      ? " · มีข้อมูลอ้างอิง Master เดิม"
                      : row.item.unit?.trim()
                        ? " · ยังไม่เชื่อม Master"
                        : ""}
                  </p>
                )}

                {unitLoad.status === "loading" && (
                  <p role="status" className="text-xs text-muted-foreground">
                    กำลังโหลดหน่วยนับกลาง...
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
                      โหลดอีกครั้ง
                    </Button>
                  </div>
                )}
                {unitLoad.status === "ready" &&
                  selectableUnits.length === 0 && (
                    <p className="text-xs text-muted-foreground">
                      ไม่พบหน่วยนับที่สามารถเลือกได้ กรุณาตรวจสอบข้อมูลตั้งค่า
                    </p>
                  )}
                {unitLoad.status === "ready" &&
                  activeUnits.length > selectableUnits.length && (
                    <p className="text-xs text-warning">
                      หน่วยนับที่มีชื่อหรือชื่อเรียกซ้ำกับ Master
                      อื่นจะไม่แสดงให้เลือก
                    </p>
                  )}
                {errors.unit && (
                  <p
                    id={`${unitInputId}-error`}
                    role="alert"
                    className="text-xs text-destructive"
                  >
                    {errors.unit}
                  </p>
                )}
              </div>
            </div>
          </section>

          {/* Summary information */}

          <section className="space-y-4 rounded-xl border border-border bg-card p-4">
            <div>
              <h3 className="text-sm font-semibold">ข้อมูลยอดสรุปสต็อก</h3>

              <p className="mt-1 text-xs text-muted-foreground">
                ระบุยอดตามข้อมูลจริง ช่องว่างและตัวเลข 0 มีความหมายแตกต่างกัน
              </p>
            </div>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {SUMMARY_FIELDS.map((field) => {
                const inputId = `${formId}-summary-${field.key}`;

                return (
                  <div key={field.key} className="grid min-w-0 gap-2">
                    <Label htmlFor={inputId}>{field.label}</Label>

                    <Input
                      id={inputId}
                      name={field.key}
                      type="text"
                      inputMode="decimal"
                      autoComplete="off"
                      placeholder="ระบุจำนวน"
                      value={draft.summary[field.key]}
                      className="text-right tabular-nums"
                      onChange={(event) =>
                        updateSummary(field.key, event.currentTarget.value)
                      }
                    />
                  </div>
                );
              })}
            </div>
          </section>

          {/* Remark */}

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

          {/* Actions */}

          <div className="flex flex-wrap justify-end gap-2 border-t border-border pt-4">
            <Button type="button" variant="outline" onClick={onCancel}>
              ยกเลิก
            </Button>

            <Button type="submit" disabled={!canSubmitUnit}>
              {isCreate ? "บันทึกสินค้าใหม่" : "บันทึกการแก้ไข"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

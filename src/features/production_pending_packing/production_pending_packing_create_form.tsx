"use client";

import { useId, useRef, useState, type FormEvent } from "react";

import { PackagePlus, Plus, Trash2 } from "lucide-react";

import { Button } from "@/src/components/ui/button";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/src/components/ui/dialog";

import { Input } from "@/src/components/ui/input";
import { Label } from "@/src/components/ui/label";

import {
  productionPendingPackingPeriodKey,
  productionPendingPackingPeriodLabel,
  productionPendingPackingDateRange,
  type ProductionPendingPackingPeriod,
} from "./production_pending_packing_domain";

/* -------------------------------------------------------------------------- */
/* Types                                                                      */
/* -------------------------------------------------------------------------- */

/* -------------------------------------------------------------------------- */
/* Reserved create form draft                                                 */
/* -------------------------------------------------------------------------- */

const PRODUCTION_PENDING_PACKING_MOVEMENT_FIELDS = [
  "received_quantity",
  "used_for_production",
  "used_for_packaging",
  "other_issues",
  "transfer_kan_1",
  "transfer_kan_3",
  "transfer_ico",
  "transfer_bio",
] as const;

type ProductionPendingPackingMovementField =
  (typeof PRODUCTION_PENDING_PACKING_MOVEMENT_FIELDS)[number];

type ProductionPendingPackingMovementValues = Record<
  ProductionPendingPackingMovementField,
  string
>;

type ProductionPendingPackingCreateInput = {
  code_new: string;
  code_old: string;
  name: string;
  daily: {
    date: string;
    values: ProductionPendingPackingMovementValues;
  }[];
};

const PRODUCTION_PENDING_PACKING_FIELD_LABELS: Record<
  ProductionPendingPackingMovementField,
  string
> = {
  received_quantity: "รับเข้า (+)",
  used_for_production: "ใช้ผลิต",
  used_for_packaging: "บรรจุสินค้า",
  other_issues: "อื่น ๆ",
  transfer_kan_1: "กาญ 1",
  transfer_kan_3: "กาญ 3",
  transfer_ico: "ICO",
  transfer_bio: "BIO",
};

function blankProductionPendingPackingMovement(): ProductionPendingPackingMovementValues {
  return {
    received_quantity: "",
    used_for_production: "",
    used_for_packaging: "",
    other_issues: "",
    transfer_kan_1: "",
    transfer_kan_3: "",
    transfer_ico: "",
    transfer_bio: "",
  };
}

function blankProductionPendingPackingCreateInput(): ProductionPendingPackingCreateInput {
  return {
    code_new: "",
    code_old: "",
    name: "",
    daily: [],
  };
}

function createProductionPendingPackingDailyEntries(
  yearBe: number,
  month: Extract<ProductionPendingPackingPeriod, { view: "MONTH" }>["month"],
): { date: string }[] {
  const range = productionPendingPackingDateRange({
    view: "MONTH",
    year_be: 2569,
    month,
  });

  const daysInMonth = Number(range.end_date.slice(-2));
  const year = yearBe - 543;
  const monthText = String(month).padStart(2, "0");

  return Array.from({ length: daysInMonth }, (_, index) => ({
    date: `${year}-${monthText}-${String(index + 1).padStart(2, "0")}`,
  }));
}

export interface ProductionPendingPackingCreateFormProps {
  open: boolean;
  period: ProductionPendingPackingPeriod;
  onOpenChange: (open: boolean) => void;
  onCreate: (input: ProductionPendingPackingCreateInput) => void | boolean;
  disabled?: boolean;
}

type MonthlyCreateFormProps = Omit<
  ProductionPendingPackingCreateFormProps,
  "period"
> & {
  period: Extract<ProductionPendingPackingPeriod, { view: "MONTH" }>;
};

type DailyDraftRow = {
  id: number;
  date: string;
  values: ProductionPendingPackingMovementValues;
};

type DailyGroup = {
  label: string;
  fields: readonly ProductionPendingPackingMovementField[];
};

/* -------------------------------------------------------------------------- */
/* Movement groups                                                            */
/* -------------------------------------------------------------------------- */

const DAILY_GROUPS: readonly DailyGroup[] = [
  {
    label: "รับเข้า (+)",
    fields: ["received_quantity"],
  },
  {
    label: "จ่ายออก (-)",
    fields: ["used_for_production", "used_for_packaging", "other_issues"],
  },
  {
    label: "โอน (-)",
    fields: [
      "transfer_kan_1",
      "transfer_kan_3",
      "transfer_ico",
      "transfer_bio",
    ],
  },
];

/* -------------------------------------------------------------------------- */
/* Helpers                                                                    */
/* -------------------------------------------------------------------------- */

function blankDailyDraftRow(id: number): DailyDraftRow {
  return {
    id,
    date: "",
    values: blankProductionPendingPackingMovement(),
  };
}

function hasMovementValues(
  values: ProductionPendingPackingMovementValues,
): boolean {
  return PRODUCTION_PENDING_PACKING_MOVEMENT_FIELDS.some(
    (field) => values[field].trim() !== "",
  );
}

function isValidQuantity(value: string): boolean {
  const amount = value.trim();

  return amount === "" || /^\d+(?:\.\d+)?$/.test(amount);
}

/* -------------------------------------------------------------------------- */
/* Create form wrapper                                                        */
/* -------------------------------------------------------------------------- */

export function ProductionPendingPackingCreateForm(
  props: ProductionPendingPackingCreateFormProps,
) {
  if (props.period.view !== "MONTH") {
    return null;
  }

  return (
    <MonthlyCreateForm
      {...props}
      key={productionPendingPackingPeriodKey(props.period)}
      period={props.period}
      disabled
    />
  );
}

/* -------------------------------------------------------------------------- */
/* Monthly create form                                                        */
/* -------------------------------------------------------------------------- */

function MonthlyCreateForm({
  open,
  period,
  onOpenChange,
  onCreate,
  disabled = false,
}: MonthlyCreateFormProps) {
  const formId = useId();
  const nextDailyRowId = useRef(1);

  const [values, setValues] = useState(
    blankProductionPendingPackingCreateInput,
  );

  const [dailyRows, setDailyRows] = useState<DailyDraftRow[]>(() => [
    blankDailyDraftRow(0),
  ]);

  const [codeError, setCodeError] = useState("");
  const [nameError, setNameError] = useState("");
  const [submitError, setSubmitError] = useState("");

  const periodLabel = productionPendingPackingPeriodLabel(period);

  const calendarDates = createProductionPendingPackingDailyEntries(
    period.year_be,
    period.month,
  ).map((entry) => entry.date);

  const daysInMonth = calendarDates.length;

  const firstDate = calendarDates[0];
  const lastDate = calendarDates[daysInMonth - 1];

  const validDates = new Set(calendarDates);

  const codeId = `${formId}-code`;
  const oldCodeId = `${formId}-old-code`;
  const nameId = `${formId}-name`;

  const seenDates = new Set<string>();
  const duplicateDates = new Set<string>();

  for (const row of dailyRows) {
    if (row.date !== "") {
      if (seenDates.has(row.date)) {
        duplicateDates.add(row.date);
      }

      seenDates.add(row.date);
    }
  }

  /* ------------------------------------------------------------------------ */
  /* Validation                                                               */
  /* ------------------------------------------------------------------------ */

  function getDateError(row: DailyDraftRow): string {
    if (row.date === "") {
      return hasMovementValues(row.values)
        ? "กรุณาเลือกวันที่สำหรับยอดที่กรอก"
        : "";
    }

    if (!validDates.has(row.date)) {
      return "วันที่ไม่อยู่ในเดือนที่เลือก";
    }

    if (duplicateDates.has(row.date)) {
      return "วันที่นี้มีอยู่ในรายการอื่นแล้ว";
    }

    return "";
  }

  /* ------------------------------------------------------------------------ */
  /* Product fields                                                           */
  /* ------------------------------------------------------------------------ */

  function updateField(field: "code_new" | "code_old" | "name", value: string) {
    if (disabled) {
      return;
    }

    setValues((current) => ({
      ...current,
      [field]: value,
    }));

    if (field === "code_new") {
      setCodeError("");
    }

    if (field === "name") {
      setNameError("");
    }

    setSubmitError("");
  }

  /* ------------------------------------------------------------------------ */
  /* Daily movements                                                          */
  /* ------------------------------------------------------------------------ */

  function updateDailyDate(rowId: number, date: string) {
    if (disabled) {
      return;
    }

    setDailyRows((current) =>
      current.map((row) => (row.id === rowId ? { ...row, date } : row)),
    );

    setSubmitError("");
  }

  function updateDailyField(
    rowId: number,
    field: ProductionPendingPackingMovementField,
    value: string,
  ) {
    if (disabled) {
      return;
    }

    setDailyRows((current) =>
      current.map((row) =>
        row.id === rowId
          ? {
              ...row,
              values: {
                ...row.values,
                [field]: value,
              },
            }
          : row,
      ),
    );

    setSubmitError("");
  }

  function addDailyRow() {
    if (disabled || dailyRows.length >= daysInMonth) {
      return;
    }

    const id = nextDailyRowId.current;

    nextDailyRowId.current += 1;

    setDailyRows((current) =>
      current.length >= daysInMonth
        ? current
        : [...current, blankDailyDraftRow(id)],
    );

    setSubmitError("");
  }

  function removeDailyRow(rowId: number) {
    if (disabled) {
      return;
    }

    setDailyRows((current) =>
      current.length === 1
        ? [blankDailyDraftRow(rowId)]
        : current.filter((row) => row.id !== rowId),
    );

    setSubmitError("");
  }

  /* ------------------------------------------------------------------------ */
  /* Close and reset                                                          */
  /* ------------------------------------------------------------------------ */

  function closeForm() {
    setValues(blankProductionPendingPackingCreateInput());

    setDailyRows([blankDailyDraftRow(0)]);

    nextDailyRowId.current = 1;

    setCodeError("");
    setNameError("");
    setSubmitError("");

    onOpenChange(false);
  }

  /* ------------------------------------------------------------------------ */
  /* Submit                                                                   */
  /* ------------------------------------------------------------------------ */

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (disabled) {
      return;
    }

    const codeNew = values.code_new.trim();
    const name = values.name.trim();

    const problems: string[] = [];

    const missingCode = codeNew ? "" : "กรุณาระบุรหัสใหม่";

    const missingName = name ? "" : "กรุณาระบุชื่อสินค้า";

    setCodeError(missingCode);
    setNameError(missingName);

    problems.push(...[missingCode, missingName].filter(Boolean));

    const dateErrors = dailyRows.map(getDateError).filter(Boolean);

    problems.push(...new Set(dateErrors));

    const invalidNumberCount = dailyRows.reduce(
      (count, row) =>
        count +
        PRODUCTION_PENDING_PACKING_MOVEMENT_FIELDS.filter(
          (field) => !isValidQuantity(row.values[field]),
        ).length,
      0,
    );

    if (invalidNumberCount > 0) {
      problems.push(`พบตัวเลขผิดรูปแบบ ${invalidNumberCount} ช่อง`);
    }

    if (problems.length > 0) {
      setSubmitError(problems.join(" · "));
      return;
    }

    const daily = dailyRows
      .filter((row) => row.date !== "")
      .map((row) => ({
        date: row.date,
        values: { ...row.values },
      }));

    try {
      const accepted = onCreate({
        code_new: codeNew,
        code_old: values.code_old.trim(),
        name,
        daily,
      });

      if (accepted === false) {
        setSubmitError(
          "ไม่สามารถเพิ่มรายการได้ กรุณาตรวจสอบรหัสสินค้าหรือสถานะหน้าหลัก",
        );

        return;
      }
    } catch {
      setSubmitError(
        "ไม่สามารถเพิ่มรายการสินค้าได้ กรุณาตรวจสอบข้อมูลอีกครั้ง",
      );

      return;
    }

    closeForm();
  }

  /* ------------------------------------------------------------------------ */
  /* Render                                                                   */
  /* ------------------------------------------------------------------------ */

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen: boolean) => {
        if (nextOpen) {
          onOpenChange(true);
        } else {
          closeForm();
        }
      }}
    >
      <DialogContent className="flex h-[min(90dvh,900px)] max-h-[calc(100dvh-1rem)] w-[calc(100vw-1rem)] max-w-none flex-col gap-0 overflow-hidden p-0 sm:w-[calc(100vw-2rem)] sm:max-w-4xl">
        {/* Header */}
        <div className="min-w-0 shrink-0 space-y-1 border-b border-border bg-background px-4 py-4 pr-12 sm:px-6">
          <div className="flex items-center gap-2">
            <PackagePlus
              className="size-5 shrink-0 text-primary"
              aria-hidden="true"
            />

            <DialogTitle className="text-lg font-semibold">
              เพิ่มรายการสินค้ารอบรรจุ
            </DialogTitle>
          </div>

          <DialogDescription className="text-sm leading-relaxed">
            เพิ่มรายการสินค้าใหม่เฉพาะเดือน {periodLabel} ลงฉบับร่าง
            โดยไม่กระทบข้อมูลเดือนอื่น
          </DialogDescription>
        </div>

        <form
          noValidate
          onSubmit={handleSubmit}
          className="flex min-h-0 flex-1 flex-col overflow-hidden"
        >
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5">
            {/* Section 1: Product information */}
            <section
              aria-labelledby={`${formId}-material-heading`}
              className="min-w-0 space-y-4 rounded-xl border border-border bg-card p-4 sm:p-5"
            >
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
                  ข้อมูลสินค้ารอบรรจุ
                </h3>
              </div>

              <div className="grid min-w-0 gap-4 sm:grid-cols-2">
                {/* New code */}
                <div className="min-w-0 space-y-2">
                  <Label htmlFor={codeId}>
                    รหัสใหม่ (New)
                    <span className="ml-1 text-destructive" aria-hidden="true">
                      *
                    </span>
                  </Label>

                  <Input
                    id={codeId}
                    type="text"
                    autoComplete="off"
                    value={values.code_new}
                    onChange={(event) =>
                      updateField("code_new", event.currentTarget.value)
                    }
                    placeholder="ระบุรหัสใหม่"
                    required
                    disabled={disabled}
                    aria-invalid={Boolean(codeError)}
                    aria-describedby={codeError ? `${codeId}-error` : undefined}
                  />

                  {codeError && (
                    <p
                      id={`${codeId}-error`}
                      role="alert"
                      className="text-xs text-destructive"
                    >
                      {codeError}
                    </p>
                  )}
                </div>

                {/* Old code */}
                <div className="min-w-0 space-y-2">
                  <Label htmlFor={oldCodeId}>รหัสเก่า (Old)</Label>

                  <Input
                    id={oldCodeId}
                    type="text"
                    autoComplete="off"
                    value={values.code_old}
                    onChange={(event) =>
                      updateField("code_old", event.currentTarget.value)
                    }
                    placeholder="ระบุรหัสเก่า (ถ้ามี)"
                    disabled={disabled}
                  />
                </div>

                {/* Product name */}
                <div className="min-w-0 space-y-2 sm:col-span-2">
                  <Label htmlFor={nameId}>
                    ชื่อสินค้า
                    <span className="ml-1 text-destructive" aria-hidden="true">
                      *
                    </span>
                  </Label>

                  <Input
                    id={nameId}
                    type="text"
                    autoComplete="off"
                    value={values.name}
                    onChange={(event) =>
                      updateField("name", event.currentTarget.value)
                    }
                    placeholder="ระบุชื่อสินค้ารอบรรจุ"
                    required
                    disabled={disabled}
                    aria-invalid={Boolean(nameError)}
                    aria-describedby={nameError ? `${nameId}-error` : undefined}
                  />

                  {nameError && (
                    <p
                      id={`${nameId}-error`}
                      role="alert"
                      className="text-xs text-destructive"
                    >
                      {nameError}
                    </p>
                  )}
                </div>
              </div>

              <p className="text-xs text-muted-foreground">
                ระบบจะกำหนดลำดับสินค้าเมื่อเพิ่มรายการ
              </p>
            </section>

            {/* Section 2: Daily movements */}
            <section
              aria-labelledby={`${formId}-daily-heading`}
              className="min-w-0 space-y-4 rounded-xl border border-border bg-card p-4 sm:p-5"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span
                      aria-hidden="true"
                      className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary"
                    >
                      2
                    </span>

                    <h3
                      id={`${formId}-daily-heading`}
                      className="text-sm font-semibold text-foreground"
                    >
                      รายละเอียดรับ-จ่ายรายวัน
                    </h3>
                  </div>

                  <p className="text-xs leading-relaxed text-muted-foreground">
                    เพิ่มได้หลายวันที่ในเดือนที่เลือก วันละหนึ่งรายการ
                    ยอดรายวันจะไม่คำนวณเปลี่ยนยอดสรุปรายเดือน
                  </p>
                </div>

                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={addDailyRow}
                  disabled={disabled || dailyRows.length >= daysInMonth}
                >
                  <Plus className="size-4" aria-hidden="true" />
                  เพิ่มรายการรับ-จ่าย
                </Button>
              </div>

              <div className="space-y-4">
                {dailyRows.map((row, index) => {
                  const dateId = `${formId}-daily-${row.id}-date`;

                  const dateError = getDateError(row);

                  return (
                    <div
                      key={row.id}
                      className="min-w-0 space-y-4 rounded-lg border border-border bg-muted/15 p-3 sm:p-4"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h4 className="text-sm font-semibold text-foreground">
                          รายการรับ-จ่ายที่ {index + 1}
                        </h4>

                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => removeDailyRow(row.id)}
                          disabled={disabled}
                          aria-label={`ล้างหรือลบรายการรับ-จ่ายที่ ${index + 1}`}
                        >
                          <Trash2 className="size-4" aria-hidden="true" />

                          {dailyRows.length === 1 ? "ล้างข้อมูล" : "ลบรายการ"}
                        </Button>
                      </div>

                      {/* Movement date */}
                      <div className="grid min-w-0 gap-3 rounded-lg border border-border bg-card p-3 sm:grid-cols-[minmax(0,19rem)_1fr] sm:items-center">
                        <div className="min-w-0 space-y-2">
                          <Label htmlFor={dateId}>วันที่ทำรายการ</Label>

                          <Input
                            id={dateId}
                            type="date"
                            min={firstDate}
                            max={lastDate}
                            value={row.date}
                            onChange={(event) =>
                              updateDailyDate(row.id, event.currentTarget.value)
                            }
                            disabled={disabled}
                            aria-invalid={Boolean(dateError)}
                            aria-describedby={
                              dateError ? `${dateId}-error` : undefined
                            }
                            className={
                              dateError ? "border-destructive" : undefined
                            }
                          />

                          {dateError && (
                            <p
                              id={`${dateId}-error`}
                              role="alert"
                              className="text-xs text-destructive"
                            >
                              {dateError}
                            </p>
                          )}
                        </div>

                        <p className="text-xs text-muted-foreground">
                          เลือกวันที่ภายในเดือน {periodLabel}
                        </p>
                      </div>

                      {/* Movement groups */}
                      <div className="grid min-w-0 gap-3">
                        {DAILY_GROUPS.map((group) => (
                          <fieldset
                            key={group.label}
                            className="min-w-0 space-y-3 rounded-lg border border-border bg-card p-3"
                          >
                            <legend className="px-1 text-xs font-semibold text-foreground">
                              {group.label}
                            </legend>

                            <div className="grid min-w-0 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                              {group.fields.map((field) => {
                                const fieldId = `${formId}-${row.id}-${field}`;

                                const value = row.values[field];

                                const invalid = !isValidQuantity(value);

                                return (
                                  <div
                                    key={field}
                                    className="min-w-0 space-y-2"
                                  >
                                    <Label htmlFor={fieldId}>
                                      {
                                        PRODUCTION_PENDING_PACKING_FIELD_LABELS[
                                          field
                                        ]
                                      }
                                    </Label>

                                    <Input
                                      id={fieldId}
                                      type="text"
                                      inputMode="decimal"
                                      autoComplete="off"
                                      placeholder="0.00"
                                      value={value}
                                      disabled={disabled}
                                      aria-invalid={invalid}
                                      onChange={(event) =>
                                        updateDailyField(
                                          row.id,
                                          field,
                                          event.currentTarget.value,
                                        )
                                      }
                                      className={
                                        invalid
                                          ? "border-destructive text-right tabular-nums"
                                          : "text-right tabular-nums"
                                      }
                                    />

                                    {invalid && (
                                      <p className="text-xs text-destructive">
                                        จำนวนไม่ถูกต้อง
                                      </p>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          </fieldset>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Validation error */}
            {submitError && (
              <div
                role="alert"
                className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"
              >
                {submitError}
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-border bg-background px-4 py-4 sm:px-6">
            <p className="text-xs text-muted-foreground">
              เพิ่มลงฉบับร่างเท่านั้น ยังไม่บันทึกลงฐานข้อมูล
            </p>

            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" variant="outline" onClick={closeForm}>
                ยกเลิก
              </Button>

              <Button type="submit" disabled={disabled}>
                <Plus className="size-4" aria-hidden="true" />
                เพิ่มรายการ
              </Button>
            </div>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

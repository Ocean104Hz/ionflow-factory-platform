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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/src/components/ui/select";
import {
  formatWipDate,
  isValidWipDate,
  wipSavedDateKey,
} from "@/src/features/wip_receiving_issuing/wip_receiving_issuing_domain";
import type {
  WipRegistryCreateInput,
  WipRegistryUnit,
} from "@/src/server/stock/wip-stock-registry.ts";

import {
  STOCK_WIP_MOVEMENT_FIELDS,
  blankStockWipCreateInput,
  blankStockWipMovement,
  isStockWipDateInMonth,
  isValidStockWipQuantity,
  stockWipPeriodKey,
  stockWipSupportsBioTransfer,
  type StockWipCreateInput,
  type StockWipMovementField,
  type StockWipMovementValues,
  type StockWipPeriod,
} from "./stock_wip_ff_domain";

/** Monthly draft only. Workspace owns database Save and Discard. */
export interface StockWipFfCreateFormProps {
  open: boolean;
  period: StockWipPeriod;
  onOpenChange: (open: boolean) => void;
  /** Return false to keep the form open when the Workspace cannot accept edits. */
  onCreate: (input: StockWipCreateInput) => void | boolean;
  disabled?: boolean;
}

const MONTH_NAMES = [
  "มกราคม",
  "กุมภาพันธ์",
  "มีนาคม",
  "เมษายน",
  "พฤษภาคม",
  "มิถุนายน",
  "กรกฎาคม",
  "สิงหาคม",
  "กันยายน",
  "ตุลาคม",
  "พฤศจิกายน",
  "ธันวาคม",
] as const;

type DailyGroup = {
  label: string;
  columns: readonly { field: StockWipMovementField; label: string }[];
};

const DAILY_GROUPS: readonly DailyGroup[] = [
  {
    label: "รับเข้า (+)",
    columns: [{ field: "received", label: "รับเข้า" }],
  },
  {
    label: "จ่ายออก (-)",
    columns: [
      { field: "used_for_production", label: "ใช้ผลิต" },
      { field: "used_for_packaging", label: "ใช้บรรจุ" },
    ],
  },
  {
    label: "โอน",
    columns: [
      { field: "transfer_kan_1", label: "KAN 1" },
      { field: "transfer_kan_3", label: "KAN 3" },
      { field: "transfer_ico", label: "ICO" },
      { field: "transfer_bio", label: "BIO" },
    ],
  },
];

interface DailyDraftRow {
  id: number;
  date: string;
  values: StockWipMovementValues;
}

function blankDailyDraftRow(
  id: number,
  supportsBioTransfer: boolean,
): DailyDraftRow {
  return { id, date: "", values: blankStockWipMovement(supportsBioTransfer) };
}

function hasMovementValues(values: StockWipMovementValues): boolean {
  return STOCK_WIP_MOVEMENT_FIELDS.some((field) => {
    const value = values[field];
    return value !== null && value.trim() !== "";
  });
}

type MonthlyCreateFormProps = Omit<StockWipFfCreateFormProps, "period"> & {
  period: Extract<StockWipPeriod, { view: "MONTH" }>;
};

export function StockWipFfCreateForm(props: StockWipFfCreateFormProps) {
  if (props.period.view !== "MONTH") {
    return null;
  }

  return (
    <StockWipMonthlyCreateForm
      {...props}
      key={stockWipPeriodKey(props.period)}
      period={props.period}
    />
  );
}

function StockWipMonthlyCreateForm({
  open,
  period,
  onOpenChange,
  onCreate,
  disabled = false,
}: MonthlyCreateFormProps) {
  const formId = useId();
  const supportsBioTransfer = stockWipSupportsBioTransfer(period);
  const nextDailyRowId = useRef(1);
  const [values, setValues] = useState(blankStockWipCreateInput);
  const [dailyRows, setDailyRows] = useState<DailyDraftRow[]>(() => [
    blankDailyDraftRow(0, supportsBioTransfer),
  ]);
  const [codeError, setCodeError] = useState("");
  const [nameError, setNameError] = useState("");
  const [submitError, setSubmitError] = useState("");

  const periodLabel = `${MONTH_NAMES[period.month - 1]} พ.ศ. ${period.year_be}`;
  const calendarYear = period.year_be - 543;
  const monthPrefix = `${calendarYear}-${String(period.month).padStart(2, "0")}`;
  const daysInMonth = new Date(
    Date.UTC(calendarYear, period.month, 0),
  ).getUTCDate();
  const firstDate = `${monthPrefix}-01`;
  const lastDate = `${monthPrefix}-${String(daysInMonth).padStart(2, "0")}`;
  const codeId = `${formId}-code`;
  const codeErrorId = `${codeId}-error`;
  const oldCodeId = `${formId}-old-code`;
  const nameId = `${formId}-name`;
  const nameErrorId = `${nameId}-error`;
  const dailyHelpId = `${formId}-daily-help`;
  const dailyDateId = (rowId: number) => `${formId}-daily-${rowId}-date`;
  const dailyFieldId = (rowId: number, field: StockWipMovementField) =>
    `${formId}-daily-${rowId}-${field}`;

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

  function getDateError(row: DailyDraftRow): string {
    if (row.date === "") {
      return hasMovementValues(row.values)
        ? "กรุณาเลือกวันที่สำหรับยอดที่กรอก"
        : "";
    }
    if (!isStockWipDateInMonth(row.date, period)) {
      return "วันที่ไม่อยู่ในเดือนที่เลือก";
    }
    if (duplicateDates.has(row.date)) {
      return "มีวันที่นี้ในรายการอื่นแล้ว กรุณาเลือกวันที่ไม่ซ้ำ";
    }
    return "";
  }

  function updateField(field: "code_new" | "code_old" | "name", value: string) {
    if (disabled) {
      return;
    }
    setValues((current) => ({ ...current, [field]: value }));
    if (field === "code_new") {
      setCodeError("");
    }
    if (field === "name") {
      setNameError("");
    }
    setSubmitError("");
  }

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
    field: StockWipMovementField,
    value: string,
  ) {
    if (disabled || (field === "transfer_bio" && !supportsBioTransfer)) {
      return;
    }
    setDailyRows((current) =>
      current.map((row) =>
        row.id === rowId
          ? { ...row, values: { ...row.values, [field]: value } }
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
        : [...current, blankDailyDraftRow(id, supportsBioTransfer)],
    );
    setSubmitError("");
  }

  function removeDailyRow(rowId: number) {
    if (disabled) {
      return;
    }
    setDailyRows((current) =>
      current.length === 1
        ? [blankDailyDraftRow(current[0].id, supportsBioTransfer)]
        : current.filter((row) => row.id !== rowId),
    );
    setSubmitError("");
  }

  function closeForm() {
    setValues(blankStockWipCreateInput());
    setDailyRows([blankDailyDraftRow(0, supportsBioTransfer)]);
    nextDailyRowId.current = 1;
    setCodeError("");
    setNameError("");
    setSubmitError("");
    onOpenChange(false);
  }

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
        STOCK_WIP_MOVEMENT_FIELDS.filter((field) => {
          const value = row.values[field];
          if (field === "transfer_bio" && !supportsBioTransfer) {
            return value !== null;
          }
          return value === null || !isValidStockWipQuantity(value);
        }).length,
      0,
    );
    if (invalidNumberCount > 0) {
      problems.push(`พบตัวเลขรายวันผิดรูปแบบ ${invalidNumberCount} ช่อง`);
    }
    if (problems.length > 0) {
      setSubmitError(problems.join(" · "));
      return;
    }

    const daily = dailyRows
      .filter((row) => row.date !== "")
      .map((row) => ({ date: row.date, values: { ...row.values } }));

    setSubmitError("");
    try {
      const accepted = onCreate({
        code_new: codeNew,
        code_old: values.code_old.trim(),
        name,
        daily,
      });
      if (accepted === false) {
        setSubmitError(
          "ยังไม่สามารถเพิ่มลงฉบับร่างได้ กรุณาตรวจสอบสถานะการโหลดข้อมูลหรือการบันทึกจากหน้าหลัก",
        );
        return;
      }
    } catch (error) {
      const message =
        error instanceof Error &&
        error.message ===
          "The WIP item code already exists in the selected month."
          ? "รหัสใหม่นี้มีอยู่แล้วหรืออยู่ระหว่างรอลบในเดือนที่เลือก กรุณาตรวจสอบรายการในหน้าหลัก"
          : "ไม่สามารถเพิ่มรายการ WIP ได้ กรุณาตรวจสอบข้อมูลอีกครั้ง";
      setSubmitError(message);
      return;
    }
    // The Workspace accepted the row into its draft. No API write has occurred.
    closeForm();
  }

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
        <div className="min-w-0 shrink-0 space-y-1 border-b border-border bg-background px-4 py-4 pr-12 sm:px-6">
          <div className="flex items-center gap-2">
            <PackagePlus
              className="size-5 shrink-0 text-primary"
              aria-hidden="true"
            />
            <DialogTitle className="text-lg font-semibold">
              เพิ่มรายการ WIP
            </DialogTitle>
          </div>
          <DialogDescription className="text-sm leading-relaxed">
            เพิ่มรายการ WIP ใหม่เฉพาะเดือน {periodLabel}{" "}
            ลงฉบับร่างโดยไม่กระทบข้อมูลเดือนอื่น
          </DialogDescription>
        </div>

        <form
          noValidate
          onSubmit={handleSubmit}
          className="flex min-h-0 flex-1 flex-col overflow-hidden"
        >
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5">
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
                  ข้อมูลสินค้า WIP
                </h3>
              </div>
              <div className="grid min-w-0 gap-4 sm:grid-cols-2">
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
                    aria-invalid={Boolean(codeError)}
                    aria-describedby={codeError ? codeErrorId : undefined}
                    disabled={disabled}
                  />
                  {codeError && (
                    <p
                      id={codeErrorId}
                      role="alert"
                      className="text-xs text-destructive"
                    >
                      {codeError}
                    </p>
                  )}
                </div>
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
                    placeholder="ระบุชื่อสินค้า WIP"
                    required
                    aria-invalid={Boolean(nameError)}
                    aria-describedby={nameError ? nameErrorId : undefined}
                    disabled={disabled}
                  />
                  {nameError && (
                    <p
                      id={nameErrorId}
                      role="alert"
                      className="text-xs text-destructive"
                    >
                      {nameError}
                    </p>
                  )}
                </div>
              </div>
              <p className="text-xs text-muted-foreground">
                ระบบกำหนดลำดับให้อัตโนมัติเมื่อเพิ่มรายการ
              </p>
            </section>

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
                  <p
                    id={dailyHelpId}
                    className="text-xs leading-relaxed text-muted-foreground"
                  >
                    เพิ่มได้หลายวันที่ในเดือนที่เลือก วันละหนึ่งรายการ
                    ยอดรายวันจะไม่คำนวณเปลี่ยนยอดสรุปรายเดือน
                  </p>
                  {!supportsBioTransfer && (
                    <p className="text-xs text-muted-foreground">
                      เดือนนี้ไม่มีช่องโอน BIO ตาม Excel ต้นฉบับ
                    </p>
                  )}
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
                  const dateId = dailyDateId(row.id);
                  const dateError = getDateError(row);
                  const dateErrorId = `${dateId}-error`;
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
                              dateError ? dateErrorId : undefined
                            }
                            className={
                              dateError ? "border-destructive" : undefined
                            }
                          />
                          {dateError && (
                            <p
                              id={dateErrorId}
                              role="alert"
                              className="text-xs text-destructive"
                            >
                              {dateError}
                            </p>
                          )}
                        </div>
                        <p className="text-xs leading-relaxed text-muted-foreground">
                          {periodLabel} · {firstDate} ถึง {lastDate} ·
                          หากยังไม่มีรายการรับ-จ่าย สามารถเว้นส่วนนี้ทั้งหมดได้
                        </p>
                      </div>

                      <div className="grid min-w-0 gap-3 md:grid-cols-2">
                        {DAILY_GROUPS.map((group) => (
                          <div
                            key={group.label}
                            role="group"
                            aria-label={`${group.label} รายการที่ ${index + 1}`}
                            className={`min-w-0 space-y-3 bg-card p-3 sm:p-4 ${group.label === "โอน" ? "md:col-span-2" : ""}`}
                          >
                            <h5 className="text-sm font-semibold text-foreground">
                              {group.label}
                            </h5>
                            <div className="grid min-w-0 gap-3 sm:grid-cols-2">
                              {group.columns
                                .filter(
                                  ({ field }) =>
                                    field !== "transfer_bio" ||
                                    supportsBioTransfer,
                                )
                                .map(({ field, label }) => {
                                  const value = row.values[field] ?? "";
                                  const invalid =
                                    !isValidStockWipQuantity(value);
                                  const inputId = dailyFieldId(row.id, field);
                                  const errorId = `${inputId}-error`;
                                  return (
                                    <div
                                      key={field}
                                      className="min-w-0 space-y-1.5"
                                    >
                                      <Label htmlFor={inputId}>{label}</Label>
                                      <Input
                                        id={inputId}
                                        type="text"
                                        inputMode="decimal"
                                        autoComplete="off"
                                        value={value}
                                        onChange={(event) =>
                                          updateDailyField(
                                            row.id,
                                            field,
                                            event.currentTarget.value,
                                          )
                                        }
                                        placeholder="เว้นว่างได้"
                                        disabled={disabled}
                                        aria-invalid={invalid}
                                        aria-describedby={
                                          invalid
                                            ? `${dailyHelpId} ${errorId}`
                                            : dailyHelpId
                                        }
                                        className={
                                          invalid
                                            ? "border-destructive"
                                            : undefined
                                        }
                                      />
                                      {invalid && (
                                        <p
                                          id={errorId}
                                          role="alert"
                                          className="text-xs text-destructive"
                                        >
                                          กรุณากรอกจำนวนตั้งแต่ 0 ขึ้นไป
                                          โดยไม่ใส่จุลภาค หรือปล่อยว่าง
                                        </p>
                                      )}
                                    </div>
                                  );
                                })}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
                <p className="text-xs text-muted-foreground">
                  {dailyRows.length} รายการ · เพิ่มได้สูงสุด {daysInMonth}{" "}
                  วันในเดือนนี้
                </p>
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
            </section>
          </div>

          <div className="shrink-0 border-t border-border bg-background px-4 py-3 shadow-sm sm:px-6">
            {submitError && (
              <p
                role="alert"
                className="mb-2 text-xs leading-relaxed text-destructive"
              >
                {submitError}
              </p>
            )}
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-xs leading-relaxed text-muted-foreground">
                เพิ่มลงฉบับร่างก่อน ต้องกดบันทึกข้อมูลจากหน้าหลักอีกครั้ง
                จึงจะจัดเก็บลงฐานข้อมูล
              </p>
              <div className="flex shrink-0 justify-end gap-2">
                <Button type="button" variant="outline" onClick={closeForm}>
                  ยกเลิก
                </Button>
                <Button type="submit" disabled={disabled}>
                  <PackagePlus className="size-4" aria-hidden="true" />
                  เพิ่มลงฉบับร่าง
                </Button>
              </div>
            </div>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ---------------- Live WIP registry creation ---------------- */

/** Separate from the per-period Excel draft. Workspace owns the API write. */
export type StockWipRegistryDailyInput = Readonly<{
  date: string;
  remark?: string;
  values: Readonly<Record<StockWipMovementField, string>>;
}>;

export type StockWipRegistryCreateWithMovementsInput =
  WipRegistryCreateInput & {
    readonly daily: readonly StockWipRegistryDailyInput[];
  };

export interface StockWipRegistryCreateFormProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Resolve only after a verified database save; reject to keep the draft. */
  onCreate: (input: WipRegistryCreateInput) => Promise<void>;
  /** Only provide this callback after the atomic registry + movement API is ready. */
  onCreateWithMovements?: (
    input: StockWipRegistryCreateWithMovementsInput,
  ) => Promise<void>;
  /** Keep fields editable when only database writes are disabled. */
  submitDisabled?: boolean;
  disabled?: boolean;
  /** Optional hints from the verified live registry; the server rechecks them. */
  existingCodes?: readonly string[];
  earliestOpeningDate?: string;
}

type RegistryCreateValues = Omit<WipRegistryCreateInput, "unit"> & {
  unit: WipRegistryUnit | "";
};
type RegistryCreateField = keyof RegistryCreateValues;
type RegistryCreateErrors = Partial<Record<RegistryCreateField, string>>;

const REGISTRY_CREATE_UNITS = [
  "ลิตร",
  "กก.",
] as const satisfies readonly WipRegistryUnit[];

function blankRegistryCreateValues(): RegistryCreateValues {
  return {
    code_new: "",
    code_old: "",
    name: "",
    unit: "",
    opening_date: "",
    opening_balance: "0",
  };
}

/** Match the registry API's input contract. Never use Number for quantities. */
function checkRegistryCreateValues(
  values: RegistryCreateValues,
  today: string,
  existingCodes: readonly string[],
  earliestOpeningDate: string | undefined,
):
  | { input: WipRegistryCreateInput; errors: null }
  | {
      input: null;
      errors: RegistryCreateErrors;
    } {
  const errors: RegistryCreateErrors = {};
  const codeNew = values.code_new.trim().toUpperCase();
  const codeOld = values.code_old.trim();
  const name = values.name.trim();
  const amount = values.opening_balance.trim();
  const unit = REGISTRY_CREATE_UNITS.find((entry) => entry === values.unit);
  const date = values.opening_date;
  const invalidText = (value: string, max: number) =>
    value.length > max || value.includes("\0") || /[\r\n\t]/.test(value);

  if (!codeNew || invalidText(codeNew, 100)) {
    errors.code_new = "กรุณาระบุรหัสสินค้าใหม่ไม่เกิน 100 ตัวอักษร";
  } else if (
    existingCodes.some((code) => code.trim().toUpperCase() === codeNew)
  ) {
    errors.code_new = "รหัสนี้มีอยู่ในทะเบียน WIP จริงแล้ว";
  }
  if (invalidText(codeOld, 100)) {
    errors.code_old = "รหัสเก่าต้องไม่เกิน 100 ตัวอักษรและไม่มีอักขระควบคุม";
  }
  if (!name || invalidText(name, 300)) {
    errors.name = "กรุณาระบุชื่อสินค้าไม่เกิน 300 ตัวอักษร";
  }
  if (!unit) errors.unit = "กรุณาเลือกหน่วยนับ";
  if (!isValidWipDate(date) || date < "0001-01-01") {
    errors.opening_date = "กรุณาระบุวันที่เริ่มนับสต๊อกให้ถูกต้อง";
  } else if (!isValidWipDate(today) || date > today) {
    errors.opening_date = "วันที่เริ่มนับต้องไม่เกินวันที่ปัจจุบัน";
  } else if (earliestOpeningDate && date < earliestOpeningDate) {
    errors.opening_date = "วันที่เริ่มนับต้องไม่อยู่ก่อนวันเริ่มนับ Stock WIP";
  }
  if (values.opening_balance.length > 100 || !/^\d+(?:\.\d+)?$/.test(amount)) {
    errors.opening_balance =
      "กรุณาระบุยอดตั้งต้นตั้งแต่ 0 ขึ้นไป โดยไม่ใส่จุลภาค";
  }
  if (Object.keys(errors).length > 0 || !unit) {
    return { input: null, errors };
  }

  // Match the server's canonical decimal representation exactly.
  const [whole, fraction = ""] = amount.split(".");
  const integer = whole.replace(/^0+(?=\d)/, "");
  const decimals = fraction.replace(/0+$/, "");
  return {
    input: {
      code_new: codeNew,
      code_old: codeOld,
      name,
      unit,
      opening_date: date,
      opening_balance: decimals ? `${integer}.${decimals}` : integer,
    },
    errors: null,
  };
}

const MAX_REGISTRY_DAILY_ROWS = 31;
const MAX_REGISTRY_REMARK_LENGTH = 2000;

type RegistryDailyDraftRow = DailyDraftRow & { remark: string };

function blankRegistryDailyDraftRow(id: number): RegistryDailyDraftRow {
  return { ...blankDailyDraftRow(id, true), remark: "" };
}

function hasRegistryDailyContent(row: RegistryDailyDraftRow): boolean {
  return hasMovementValues(row.values) || row.remark.trim() !== "";
}

function registryDailyDateError(
  row: RegistryDailyDraftRow,
  openingDate: string,
  today: string,
  duplicates: ReadonlySet<string>,
): string {
  if (!row.date)
    return hasRegistryDailyContent(row)
      ? "กรุณาเลือกวันที่สำหรับยอดหรือหมายเหตุที่กรอก"
      : "";
  if (!isValidWipDate(row.date)) return "กรุณาระบุวันที่ทำรายการให้ถูกต้อง";
  if (!isValidWipDate(openingDate) || row.date < openingDate)
    return "วันที่ทำรายการต้องไม่อยู่ก่อนวันเริ่มนับสต๊อก";
  if (row.date > today) return "วันที่ทำรายการต้องไม่เกินวันที่ปัจจุบัน";
  if (duplicates.has(row.date))
    return "มีวันที่นี้ในรายการอื่นแล้ว กรุณาเลือกวันที่ไม่ซ้ำ";
  return "";
}

function registryDailyDuplicateDates(
  rows: readonly RegistryDailyDraftRow[],
): Set<string> {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const { date } of rows) {
    if (!date) continue;
    if (seen.has(date)) duplicates.add(date);
    seen.add(date);
  }
  return duplicates;
}

function isRegistryDailyQuantity(value: string): boolean {
  const amount = value.trim();
  return (
    value.length <= 100 && (amount === "" || /^\d+(?:\.\d+)?$/.test(amount))
  );
}

function normalizeRegistryDailyQuantity(value: string): string {
  const amount = value.trim();
  if (!amount) return "";
  const [whole, fraction = ""] = amount.split(".");
  const integer = whole.replace(/^0+(?=\d)/, "");
  const decimals = fraction.replace(/0+$/, "");
  return decimals ? `${integer}.${decimals}` : integer;
}

/** Exact decimal arithmetic; no floating point or lossy Number conversions. */
function registryDailyBalanceError(
  openingBalance: string,
  daily: readonly StockWipRegistryDailyInput[],
): string {
  const scale = Math.max(
    (openingBalance.split(".")[1] ?? "").length,
    ...daily.flatMap(({ values }) =>
      STOCK_WIP_MOVEMENT_FIELDS.map(
        (field) => (values[field].split(".")[1] ?? "").length,
      ),
    ),
  );
  const scaled = (value: string) => {
    const [whole = "", fraction = ""] = value.split(".");
    return BigInt(`${whole || "0"}${fraction.padEnd(scale, "0")}`);
  };
  let balance = scaled(openingBalance);
  for (const { date, values } of daily) {
    balance += scaled(values.received);
    for (const field of STOCK_WIP_MOVEMENT_FIELDS) {
      if (field !== "received") balance -= scaled(values[field]);
    }
    if (balance < BigInt(0)) return `ยอดคงเหลือติดลบ (${formatWipDate(date)})`;
  }
  return "";
}

function checkRegistryDailyRows(
  rows: readonly RegistryDailyDraftRow[],
  openingDate: string,
  today: string,
  openingBalance: string,
):
  | { daily: StockWipRegistryDailyInput[]; error: "" }
  | { daily: null; error: string } {
  const invalid = () =>
    ({
      daily: null,
      error: "กรุณาตรวจสอบวันที่และจำนวนรับ-จ่ายให้ถูกต้อง",
    }) as const;
  if (
    rows.length > MAX_REGISTRY_DAILY_ROWS ||
    !/^\d+(?:\.\d+)?$/.test(openingBalance)
  )
    return invalid();
  const duplicates = registryDailyDuplicateDates(rows);
  const daily: StockWipRegistryDailyInput[] = [];
  for (const row of rows) {
    if (registryDailyDateError(row, openingDate, today, duplicates))
      return invalid();
    const values: Record<StockWipMovementField, string> = {
      received: "",
      used_for_production: "",
      used_for_packaging: "",
      other_issues: "",
      transfer_kan_1: "",
      transfer_kan_3: "",
      transfer_ico: "",
      transfer_bio: "",
    };
    for (const field of STOCK_WIP_MOVEMENT_FIELDS) {
      const value = row.values[field];
      if (typeof value !== "string" || !isRegistryDailyQuantity(value))
        return invalid();
      values[field] = normalizeRegistryDailyQuantity(value);
    }
    if (
      row.remark.length > MAX_REGISTRY_REMARK_LENGTH ||
      row.remark.includes("\0")
    ) {
      return { daily: null, error: "หมายเหตุไม่ถูกต้องหรือเกิน 2,000 ตัวอักษร" };
    }
    if (!row.date && !hasRegistryDailyContent(row)) continue;
    if (!hasRegistryDailyContent(row)) return invalid();
    const remark = row.remark.trim();
    daily.push({ date: row.date, values, ...(remark ? { remark } : {}) });
  }
  daily.sort((left, right) => left.date.localeCompare(right.date));
  const error = registryDailyBalanceError(openingBalance, daily);
  return error ? { daily: null, error } : { daily, error: "" };
}

/** The live registry is not limited to the month currently displayed. */
export function StockWipRegistryCreateForm({
  open,
  onOpenChange,
  onCreate,
  onCreateWithMovements,
  submitDisabled = false,
  disabled = false,
  existingCodes = [],
  earliestOpeningDate,
}: StockWipRegistryCreateFormProps) {
  const formId = useId();
  const submitLock = useRef(false);
  const nextDailyRowId = useRef(1);
  const [dailyRows, setDailyRows] = useState<RegistryDailyDraftRow[]>(() => [
    blankRegistryDailyDraftRow(0),
  ]);
  const [values, setValues] = useState(blankRegistryCreateValues);
  const [errors, setErrors] = useState<RegistryCreateErrors>({});
  const [submitError, setSubmitError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const busy = disabled || isSubmitting;
  const today = wipSavedDateKey(new Date().toISOString());
  const minDate =
    earliestOpeningDate && isValidWipDate(earliestOpeningDate)
      ? earliestOpeningDate
      : undefined;
  const fieldId = (field: RegistryCreateField) => `${formId}-${field}`;
  const errorId = (field: RegistryCreateField) => `${fieldId(field)}-error`;
  const amountHelpId = `${formId}-amount-help`;
  const dailyHelpId = `${formId}-daily-help`;
  const dailyDateId = (rowId: number) => `${formId}-daily-${rowId}-date`;
  const dailyFieldId = (rowId: number, field: StockWipMovementField) =>
    `${formId}-daily-${rowId}-${field}`;
  const duplicateDates = registryDailyDuplicateDates(dailyRows);
  const hasDailyDraft = dailyRows.some(
    (row) => row.date !== "" || hasRegistryDailyContent(row) || row.remark.includes("\0"),
  );
  const movementWriteBlocked = hasDailyDraft && !onCreateWithMovements;
  const submitBlocked = busy || submitDisabled || movementWriteBlocked;
  const dailyMinDate = isValidWipDate(values.opening_date)
    ? values.opening_date
    : minDate;

  function getDateError(row: RegistryDailyDraftRow): string {
    return registryDailyDateError(
      row,
      values.opening_date,
      today,
      duplicateDates,
    );
  }

  function updateDailyDate(rowId: number, date: string) {
    if (busy || submitLock.current) return;
    setDailyRows((rows) =>
      rows.map((row) => (row.id === rowId ? { ...row, date } : row)),
    );
    setSubmitError("");
  }

  function updateDailyField(
    rowId: number,
    field: StockWipMovementField,
    value: string,
  ) {
    if (busy || submitLock.current) return;
    setDailyRows((rows) =>
      rows.map((row) =>
        row.id === rowId
          ? { ...row, values: { ...row.values, [field]: value } }
          : row,
      ),
    );
    setSubmitError("");
  }

  function updateDailyRemark(rowId: number, remark: string) {
    if (busy || submitLock.current) return;
    setDailyRows((rows) =>
      rows.map((row) => (row.id === rowId ? { ...row, remark } : row)),
    );
    setSubmitError("");
  }

  function addDailyRow() {
    if (
      busy ||
      submitLock.current ||
      dailyRows.length >= MAX_REGISTRY_DAILY_ROWS
    )
      return;
    const id = nextDailyRowId.current;
    nextDailyRowId.current += 1;
    setDailyRows((rows) =>
      rows.length >= MAX_REGISTRY_DAILY_ROWS
        ? rows
        : [...rows, blankRegistryDailyDraftRow(id)],
    );
    setSubmitError("");
  }

  function removeDailyRow(rowId: number) {
    if (busy || submitLock.current) return;
    setDailyRows((rows) =>
      rows.length === 1
        ? [blankRegistryDailyDraftRow(rows[0].id)]
        : rows.filter((row) => row.id !== rowId),
    );
    setSubmitError("");
  }

  function updateField<K extends RegistryCreateField>(
    field: K,
    value: RegistryCreateValues[K],
  ) {
    if (busy || submitLock.current) return;
    setValues((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: undefined }));
    setSubmitError("");
  }

  function closeForm() {
    if (submitLock.current) return;
    setValues(blankRegistryCreateValues());
    setDailyRows([blankRegistryDailyDraftRow(0)]);
    nextDailyRowId.current = 1;
    setErrors({});
    setSubmitError("");
    onOpenChange(false);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!open || submitBlocked || submitLock.current) return;

    const result = checkRegistryCreateValues(
      values,
      wipSavedDateKey(new Date().toISOString()),
      existingCodes,
      minDate,
    );
    if (result.input === null) {
      setErrors(result.errors);
      setSubmitError("กรุณาตรวจสอบข้อมูลที่แจ้งก่อนบันทึกทะเบียน");
      return;
    }

    const movementResult = checkRegistryDailyRows(
      dailyRows,
      result.input.opening_date,
      wipSavedDateKey(new Date().toISOString()),
      result.input.opening_balance,
    );
    if (movementResult.daily === null) {
      setSubmitError(movementResult.error);
      return;
    }
    const daily = movementResult.daily;
    // Never pass movement data through the opening-only callback, even if a
    // caller enables registry creation before the new endpoint is integrated.
    if (daily.length > 0 && !onCreateWithMovements) {
      setSubmitError("ระบบยังไม่พร้อมบันทึกรายการรับ-จ่ายจริง");
      return;
    }

    submitLock.current = true;
    setIsSubmitting(true);
    setErrors({});
    setSubmitError("");
    try {
      if (daily.length > 0 && onCreateWithMovements) {
        await onCreateWithMovements({ ...result.input, daily });
      } else {
        await onCreate(result.input);
      }
    } catch (error) {
      setSubmitError(
        error instanceof Error && error.message
          ? error.message
          : "ไม่สามารถยืนยันผลการบันทึกได้ กรุณาตรวจสอบทะเบียนล่าสุดก่อนบันทึกซ้ำ",
      );
      return;
    } finally {
      submitLock.current = false;
      setIsSubmitting(false);
    }
    // Keep all typed values until the caller confirms the API saved them.
    closeForm();
  }

  function renderError(field: RegistryCreateField) {
    const message = errors[field];
    return message ? (
      <p id={errorId(field)} role="alert" className="text-xs text-destructive">
        {message}
      </p>
    ) : null;
  }

  if (!open) return null;

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) closeForm();
      }}
    >
      <DialogContent
        showCloseButton={!isSubmitting}
        onEscapeKeyDown={(event) => {
          if (submitLock.current) event.preventDefault();
        }}
        onPointerDownOutside={(event) => event.preventDefault()}
        className="
            flex h-dvh max-h-dvh w-screen max-w-none
            flex-col gap-0 overflow-hidden rounded-none
            bg-background p-0
            sm:h-[calc(100dvh-2rem)]
            sm:max-h-[calc(100dvh-2rem)]
            sm:w-[calc(100vw-2rem)]
            sm:max-w-none sm:rounded-xl
            lg:w-[calc(100vw-3rem)]
            2xl:w-[calc(100vw-4rem)]
          "
      >
        <div className="min-w-0 shrink-0 space-y-1 border-b border-border px-4 py-4 pr-12 sm:px-6 sm:pr-12">
          <div className="flex items-center gap-2">
            <PackagePlus
              className="size-5 shrink-0 text-primary"
              aria-hidden="true"
            />
            <DialogTitle className="text-lg font-semibold">
              เพิ่มรายการ WIP
            </DialogTitle>
          </div>
          <DialogDescription className="text-sm leading-relaxed">
            เพิ่มทะเบียนสินค้า WIP จริงและยืนยันยอดตั้งต้นจากฐานข้อมูลกลาง
            เพื่อให้หน้าบันทึกการรับ-จ่าย WIP เรียกใช้รายการนี้ได้
          </DialogDescription>
        </div>
        <form
          noValidate
          aria-busy={isSubmitting}
          onSubmit={(event) => {
            void handleSubmit(event);
          }}
          className="flex min-h-0 flex-1 flex-col overflow-hidden"
        >
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-6">
            <section
              aria-labelledby={`${formId}-registry-heading`}
              className="min-w-0 space-y-4 bg-card p-4 sm:p-6"
            >
              <div className="flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary"
                >
                  1
                </span>
                <h3
                  id={`${formId}-registry-heading`}
                  className="text-sm font-semibold text-foreground"
                >
                  ข้อมูลสินค้า WIP
                </h3>
              </div>
              <div className="grid min-w-0 gap-4 sm:grid-cols-2">
                <div className="min-w-0 space-y-2">
                  <Label htmlFor={fieldId("code_new")}>
                    รหัสใหม่ (New){" "}
                    <span className="ml-1 text-destructive" aria-hidden="true">
                      *
                    </span>
                  </Label>
                  <Input
                    id={fieldId("code_new")}
                    type="text"
                    value={values.code_new}
                    onChange={(event) =>
                      updateField("code_new", event.currentTarget.value)
                    }
                    placeholder="ระบุรหัสใหม่"
                    autoComplete="off"
                    maxLength={100}
                    required
                    disabled={busy}
                    aria-invalid={Boolean(errors.code_new)}
                    aria-describedby={
                      errors.code_new ? errorId("code_new") : undefined
                    }
                  />
                  {renderError("code_new")}
                </div>
                <div className="min-w-0 space-y-2">
                  <Label htmlFor={fieldId("code_old")}>รหัสเก่า (Old)</Label>
                  <Input
                    id={fieldId("code_old")}
                    type="text"
                    value={values.code_old}
                    onChange={(event) =>
                      updateField("code_old", event.currentTarget.value)
                    }
                    placeholder="ระบุรหัสเก่า (ถ้ามี)"
                    autoComplete="off"
                    maxLength={100}
                    disabled={busy}
                    aria-invalid={Boolean(errors.code_old)}
                    aria-describedby={
                      errors.code_old ? errorId("code_old") : undefined
                    }
                  />
                  {renderError("code_old")}
                </div>
                <div className="min-w-0 space-y-2">
                  <Label htmlFor={fieldId("name")}>
                    ชื่อสินค้า{" "}
                    <span className="ml-1 text-destructive" aria-hidden="true">
                      *
                    </span>
                  </Label>
                  <Input
                    id={fieldId("name")}
                    type="text"
                    value={values.name}
                    onChange={(event) =>
                      updateField("name", event.currentTarget.value)
                    }
                    placeholder="ระบุชื่อสินค้า WIP"
                    autoComplete="off"
                    maxLength={300}
                    required
                    disabled={busy}
                    aria-invalid={Boolean(errors.name)}
                    aria-describedby={errors.name ? errorId("name") : undefined}
                  />
                  {renderError("name")}
                </div>
                <div className="min-w-0 space-y-2">
                  <Label htmlFor={fieldId("unit")}>
                    หน่วยนับ{" "}
                    <span className="ml-1 text-destructive" aria-hidden="true">
                      *
                    </span>
                  </Label>
                  <Select
                    value={values.unit}
                    onValueChange={(value) => {
                      const selected = REGISTRY_CREATE_UNITS.find(
                        (unit) => unit === value,
                      );
                      if (selected) updateField("unit", selected);
                    }}
                    required
                    disabled={busy}
                  >
                    <SelectTrigger
                      id={fieldId("unit")}
                      className="w-full"
                      aria-invalid={Boolean(errors.unit)}
                      aria-describedby={
                        errors.unit ? errorId("unit") : undefined
                      }
                    >
                      <SelectValue placeholder="เลือกหน่วยนับ" />
                    </SelectTrigger>
                    <SelectContent position="popper">
                      {REGISTRY_CREATE_UNITS.map((unit) => (
                        <SelectItem key={unit} value={unit}>
                          {unit}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {renderError("unit")}
                </div>
              </div>
            </section>

            <section
              aria-labelledby={`${formId}-opening-heading`}
              className="min-w-0 space-y-4 rounded-xl border border-border bg-card p-4 sm:p-5"
            >
              <div className="flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary"
                >
                  2
                </span>
                <h3
                  id={`${formId}-opening-heading`}
                  className="text-sm font-semibold text-foreground"
                >
                  ยืนยันยอดตั้งต้น
                </h3>
              </div>
              <div className="min-w-0 space-y-4  bg-muted/15 p-3 sm:p-4">
                <div className="grid min-w-0 gap-4  bg-card p-3 sm:grid-cols-2 sm:p-4">
                  <div className="min-w-0 space-y-2">
                    <Label htmlFor={fieldId("opening_date")}>
                      วันที่เริ่มนับสต๊อก{" "}
                      <span
                        className="ml-1 text-destructive"
                        aria-hidden="true"
                      >
                        *
                      </span>
                    </Label>
                    <Input
                      id={fieldId("opening_date")}
                      type="date"
                      value={values.opening_date}
                      min={minDate}
                      max={today}
                      onChange={(event) =>
                        updateField("opening_date", event.currentTarget.value)
                      }
                      required
                      disabled={busy}
                      aria-invalid={Boolean(errors.opening_date)}
                      aria-describedby={
                        errors.opening_date
                          ? errorId("opening_date")
                          : undefined
                      }
                    />
                    {renderError("opening_date")}
                    {values.opening_date &&
                      isValidWipDate(values.opening_date) && (
                        <p className="text-xs text-muted-foreground">
                          วันที่ {formatWipDate(values.opening_date)}
                        </p>
                      )}
                  </div>
                  <div className="min-w-0 space-y-2">
                    <Label htmlFor={fieldId("opening_balance")}>
                      ยอดตั้งต้น{" "}
                      <span
                        className="ml-1 text-destructive"
                        aria-hidden="true"
                      >
                        *
                      </span>
                      {values.unit && (
                        <span className="text-muted-foreground">
                          ({values.unit})
                        </span>
                      )}
                    </Label>
                    <Input
                      id={fieldId("opening_balance")}
                      type="text"
                      inputMode="decimal"
                      autoComplete="off"
                      value={values.opening_balance}
                      onChange={(event) =>
                        updateField(
                          "opening_balance",
                          event.currentTarget.value,
                        )
                      }
                      placeholder="ระบุยอดที่ตรวจนับแล้ว"
                      maxLength={100}
                      required
                      disabled={busy}
                      aria-invalid={Boolean(errors.opening_balance)}
                      aria-describedby={
                        errors.opening_balance
                          ? `${amountHelpId} ${errorId("opening_balance")}`
                          : amountHelpId
                      }
                    />
                    {renderError("opening_balance")}
              
                  </div>
                </div>
              </div>
            </section>

            <section
              aria-labelledby={`${formId}-daily-heading`}
              className="min-w-0 space-y-4 bg-card p-4 sm:p-6"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span
                      aria-hidden="true"
                      className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary"
                    >
                      3
                    </span>
                    <h3
                      id={`${formId}-daily-heading`}
                      className="text-sm font-semibold text-foreground"
                    >
                      รายละเอียดรับ-จ่ายรายวัน
                    </h3>
                  </div>
                  <p
                    id={dailyHelpId}
                    className="text-xs leading-relaxed text-muted-foreground"
                  >
                    กรอกยอดตั้งแต่วันเริ่มนับสต๊อกถึงวันที่ปัจจุบัน
                    สามารถกรอกเฉพาะหมายเหตุได้โดยไม่กระทบยอดสต๊อก
                    หากไม่มีข้อมูล สามารถเว้นส่วนนี้ทั้งหมดได้
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={addDailyRow}
                  disabled={busy || dailyRows.length >= MAX_REGISTRY_DAILY_ROWS}
                >
                  <Plus className="size-4" aria-hidden="true" />
                  เพิ่มรายการรับ-จ่าย
                </Button>
              </div>

              <div className="space-y-4">
                {dailyRows.map((row, index) => {
                  const dateId = dailyDateId(row.id);
                  const dateError = getDateError(row);
                  const dateErrorId = `${dateId}-error`;
                  return (
                    <div
                      key={row.id}
                      className="min-w-0 space-y-4 border-t border-border pt-4"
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
                          disabled={busy}
                          aria-label={`ล้างหรือลบรายการรับ-จ่ายที่ ${index + 1}`}
                        >
                          <Trash2 className="size-4" aria-hidden="true" />
                          {dailyRows.length === 1 ? "ล้างข้อมูล" : "ลบรายการ"}
                        </Button>
                      </div>

                      <div className="grid min-w-0 gap-4 sm:grid-cols-2">
                        <div className="min-w-0 space-y-2">
                          <Label htmlFor={dateId}>วันที่ทำรายการ</Label>
                          <Input
                            id={dateId}
                            type="date"
                            min={dailyMinDate}
                            max={today}
                            value={row.date}
                            onChange={(event) =>
                              updateDailyDate(row.id, event.currentTarget.value)
                            }
                            disabled={busy}
                            aria-invalid={Boolean(dateError)}
                            aria-describedby={
                              dateError ? dateErrorId : undefined
                            }
                            className={
                              dateError ? "border-destructive" : undefined
                            }
                          />
                          {dateError && (
                            <p
                              id={dateErrorId}
                              role="alert"
                              className="text-xs text-destructive"
                            >
                              {dateError}
                            </p>
                          )}
                        </div>
                        {DAILY_GROUPS.map((group) => (
                          <div
                            key={group.label}
                            role="group"
                            aria-label={`${group.label} รายการที่ ${index + 1}`}
                            className={group.label === "รับเข้า (+)" ? "min-w-0" : "min-w-0 space-y-3 sm:col-span-2"}
                          >
                            {group.label !== "รับเข้า (+)" && (
                              <h5 className="text-sm font-semibold text-foreground">
                                {group.label === "โอน" ? "โอน (-)" : group.label}
                              </h5>
                            )}
                            <div
                              className={
                                group.label === "โอน"
                                  ? "grid min-w-0 gap-3 sm:grid-cols-2 lg:grid-cols-4"
                                  : group.label === "จ่ายออก (-)"
                                    ? "grid min-w-0 gap-3 sm:grid-cols-2"
                                    : "min-w-0"
                              }
                            >
                              {group.columns.map(({ field, label }) => {
                                const value = row.values[field] ?? "";
                                const invalid = !isRegistryDailyQuantity(value);
                                const inputId = dailyFieldId(row.id, field);
                                const errorId = `${inputId}-error`;
                                return (
                                  <div
                                    key={field}
                                    className="min-w-0 space-y-1.5"
                                  >
                                    <Label htmlFor={inputId}>
                                        {field === "received" ? "รับเข้า (+)" : label}
                                      </Label>
                                    <Input
                                      id={inputId}
                                      type="text"
                                      inputMode="decimal"
                                      autoComplete="off"
                                      value={value}
                                      onChange={(event) =>
                                        updateDailyField(
                                          row.id,
                                          field,
                                          event.currentTarget.value,
                                        )
                                      }
                                      placeholder="เว้นว่างได้"
                                      disabled={busy}
                                      aria-invalid={invalid}
                                      aria-describedby={
                                        invalid
                                          ? `${dailyHelpId} ${errorId}`
                                          : dailyHelpId
                                      }
                                      className={
                                        invalid
                                          ? "border-destructive"
                                          : undefined
                                      }
                                    />
                                    {invalid && (
                                      <p
                                        id={errorId}
                                        role="alert"
                                        className="text-xs text-destructive"
                                      >
                                        กรุณากรอกจำนวนตั้งแต่ 0 ขึ้นไป
                                        โดยไม่ใส่จุลภาค หรือปล่อยว่าง
                                      </p>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        ))}
                        <div className="min-w-0 space-y-2 sm:col-span-2">
                          <Label htmlFor={`${dateId}-remark`}>หมายเหตุ</Label>
                          <textarea
                            id={`${dateId}-remark`}
                            rows={3}
                            maxLength={MAX_REGISTRY_REMARK_LENGTH}
                            value={row.remark}
                            onChange={(event) =>
                              updateDailyRemark(row.id, event.currentTarget.value)
                            }
                            placeholder="ระบุหมายเหตุเพิ่มเติม..."
                            disabled={busy}
                            aria-describedby={`${dateId}-remark-help`}
                            className="min-h-20 w-full resize-y rounded-md border border-input bg-white px-3 py-2 text-sm shadow-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
                          />
                      
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
                <p className="text-xs text-muted-foreground">
                  {dailyRows.length} / {MAX_REGISTRY_DAILY_ROWS}
                </p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={addDailyRow}
                  disabled={busy || dailyRows.length >= MAX_REGISTRY_DAILY_ROWS}
                >
                  <Plus className="size-4" aria-hidden="true" />
                  เพิ่มรายการรับ-จ่าย
                </Button>
              </div>
            </section>
          </div>

          <div className="shrink-0 border-t border-border bg-background px-4 py-3 sm:px-6">
            {(submitDisabled || movementWriteBlocked) && (
              <p
                role="status"
                className="mb-2 text-xs leading-relaxed text-muted-foreground"
              >
                ระบบยังไม่พร้อมบันทึกรายการรับ-จ่ายจริง
              </p>
            )}
            {submitError && (
              <p
                role="alert"
                className="mb-2 text-xs leading-relaxed text-destructive"
              >
                {submitError}
              </p>
            )}
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-xs leading-relaxed text-muted-foreground">
                บันทึกลงทะเบียนจริง ไม่แก้ไขข้อมูล Excel ย้อนหลัง
              </p>
              <div className="flex shrink-0 justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={isSubmitting}
                  onClick={closeForm}
                >
                  ยกเลิก
                </Button>
                <Button type="submit" disabled={submitBlocked}>
                  <PackagePlus className="size-4" aria-hidden="true" />
                  {isSubmitting ? "กำลังบันทึก..." : "เพิ่มรายการ WIP"}
                </Button>
              </div>
            </div>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

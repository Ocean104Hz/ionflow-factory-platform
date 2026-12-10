"use client";

import { useId } from "react";
import { RotateCcw } from "lucide-react";

import { SelectField } from "@/src/components/factory/patterns";
import { Button } from "@/src/components/ui/button";
import { Input } from "@/src/components/ui/input";
import { Label } from "@/src/components/ui/label";

import {
  STOCK_RM_LEGACY_REPORT_YEAR_BE,
  STOCK_RM_MONTH_SHEETS,
  isStockRmPeriod,
  isStockRmYear,
  stockRmImportPeriodsForYear,
  stockRmPeriodKey,
  type StockRmFilters as StockRmFilterValues,
  type StockRmPeriod,
} from "./stock_rm_ff_domain";

export type StockRmFiltersProps = {
  value: StockRmFilterValues;
  onChange: (next: StockRmFilterValues) => void;
  onReset: () => void;
  // The workspace owns loading, refreshing and validating the persisted periods.
  // Undefined preserves the original options until the workspace connects.
  // An empty array means the database has no saved RM FF periods.
  reportPeriods?: readonly StockRmPeriod[];
  disabled?: boolean;
};

const VIEW_OPTIONS = [
  { value: "MONTH", label: "รายเดือน" },
  { value: "YEAR", label: "รายปี" },
];

const MONTH_OPTIONS = STOCK_RM_MONTH_SHEETS.map(({ month, label }) => ({
  value: String(month),
  label,
}));

const INITIAL_PERIODS = stockRmImportPeriodsForYear(
  STOCK_RM_LEGACY_REPORT_YEAR_BE,
);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function yearsForView(
  periods: readonly StockRmPeriod[],
  view?: StockRmPeriod["view"],
): number[] {
  return [
    ...new Set(
      periods
        .filter((period) => view === undefined || period.view === view)
        .map((period) => period.year_be),
    ),
  ].sort((left, right) => right - left);
}

function matchesYears(value: unknown, expected: readonly number[]): boolean {
  if (!Array.isArray(value)) return false;
  const years: unknown[] = value;
  return (
    years.length === expected.length &&
    years.every(isStockRmYear) &&
    new Set(years).size === years.length &&
    expected.every((year) => years.includes(year))
  );
}

/** Validate the existing GET ?action=list_years response before using it. */
export function readStockRmReportPeriods(payload: unknown): StockRmPeriod[] {
  const message = "ข้อมูลปีและงวดรายงาน Stock RM FF จาก API ไม่ถูกต้อง";
  if (!isRecord(payload) || payload.ok !== true || !Array.isArray(payload.periods)) {
    throw new Error(message);
  }

  const source: unknown[] = payload.periods;
  const periods: StockRmPeriod[] = [];
  const keys = new Set<string>();
  for (const candidate of source) {
    if (!isRecord(candidate) || !isStockRmPeriod(candidate)) {
      throw new Error(message);
    }
    const fields = candidate.view === "YEAR"
      ? ["view", "year_be"]
      : ["view", "year_be", "month"];
    if (
      Object.keys(candidate).length !== fields.length ||
      !fields.every((field) => Object.hasOwn(candidate, field))
    ) {
      throw new Error(message);
    }
    const key = stockRmPeriodKey(candidate);
    if (keys.has(key)) throw new Error(message);
    keys.add(key);
    periods.push({ ...candidate });
  }

  if (
    !matchesYears(payload.years, yearsForView(periods)) ||
    !matchesYears(payload.annual_years, yearsForView(periods, "YEAR")) ||
    !matchesYears(payload.monthly_years, yearsForView(periods, "MONTH"))
  ) {
    throw new Error(message);
  }

  return periods.sort(
    (left, right) =>
      right.year_be - left.year_be ||
      (left.view === "YEAR" ? 0 : left.month) -
        (right.view === "YEAR" ? 0 : right.month),
  );
}

/**
 * Controlled filters for persisted RM FF snapshots.
 * All period changes go through the workspace's unsaved-draft guard.
 * A selectable month is not evidence that it has rows in the database.
 */
export function StockRmFilters({
  value,
  onChange,
  onReset,
  reportPeriods,
  disabled = false,
}: StockRmFiltersProps) {
  const searchId = useId();
  const { period } = value;
  const periods = (reportPeriods ?? INITIAL_PERIODS).filter(isStockRmPeriod);
  const selectedYear = period.year_be;
  const years = [...new Set([selectedYear, ...yearsForView(periods, period.view)])]
    .sort((left, right) => right - left);
  const yearOptions = years.map((year) => ({
    value: String(year),
    label: String(year),
  }));
  const yearDisabled = disabled || yearOptions.length <= 1;

  function changePeriod(nextPeriod: StockRmPeriod) {
    if (
      disabled ||
      !isStockRmPeriod(nextPeriod) ||
      stockRmPeriodKey(nextPeriod) === stockRmPeriodKey(period)
    ) {
      return;
    }
    onChange({ ...value, period: nextPeriod });
  }

  function changeView(nextView: string) {
    if (
      disabled ||
      nextView === period.view ||
      (nextView !== "YEAR" && nextView !== "MONTH")
    ) {
      return;
    }
    const availableYears = yearsForView(periods, nextView);
    // Retain the current year when the target view has that year. Otherwise
    // use its newest known year; an empty view remains accessible for entry.
    const year = availableYears.includes(selectedYear)
      ? selectedYear
      : (availableYears[0] ?? selectedYear);
    changePeriod(
      nextView === "YEAR"
        ? { view: "YEAR", year_be: year }
        : { view: "MONTH", year_be: year, month: 1 },
    );
  }

  function changeYear(nextYear: string) {
    if (yearDisabled) return;
    const year = years.find((candidate) => String(candidate) === nextYear);
    if (year === undefined || year === selectedYear) return;
    changePeriod(
      period.view === "YEAR"
        ? { view: "YEAR", year_be: year }
        : { view: "MONTH", year_be: year, month: 1 },
    );
  }

  function changeMonth(nextMonth: string) {
    if (disabled || period.view !== "MONTH") return;
    const month = STOCK_RM_MONTH_SHEETS.find(
      (candidate) => String(candidate.month) === nextMonth,
    )?.month;
    if (month !== undefined) {
      changePeriod({ view: "MONTH", year_be: selectedYear, month });
    }
  }

  return (
    <section
      aria-label="ตัวกรอง Stock RM"
      className="factory-filter min-w-0 space-y-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h2 className="text-base font-semibold text-foreground">
            ตัวกรอง Stock RM FF
          </h2>
          <p className="text-xs text-muted-foreground">
            เลือกช่วงเวลาและค้นหารหัสวัตถุดิบจากฐานข้อมูล
          </p>
        </div>

        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={disabled}
          onClick={() => {
            if (!disabled) onReset();
          }}
        >
          <RotateCcw className="size-4" aria-hidden="true" />
          ล้างตัวกรอง
        </Button>
      </div>

      <div className="grid min-w-0 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="grid min-w-0 content-start gap-2">
          <Label htmlFor={searchId}>ค้นหารหัสวัตถุดิบ</Label>
          <Input
            id={searchId}
            type="search"
            autoComplete="off"
            value={value.search}
            disabled={disabled}
            onChange={(event) => {
              if (!disabled) {
                onChange({ ...value, search: event.currentTarget.value });
              }
            }}
            placeholder="Code New เช่น 1104"
          />
        </div>
        <SelectField
          label="มุมมอง"
          value={period.view}
          onChange={changeView}
          options={VIEW_OPTIONS}
          disabled={disabled}
        />

        {period.view === "MONTH" ? (
          <SelectField
            label="เดือน"
            value={String(period.month)}
            onChange={changeMonth}
            options={MONTH_OPTIONS}
            disabled={disabled}
          />
        ) : (
          <SelectField
            label="เดือน"
            value="YEAR"
            onChange={() => undefined}
            options={[{ value: "YEAR", label: "ไม่ใช้กับรายปี" }]}
            disabled
          />
        )}

        <SelectField
          label="ปี (พ.ศ.)"
          value={String(selectedYear)}
          onChange={changeYear}
          options={yearOptions}
          disabled={yearDisabled}
        />
      </div>

      <p className="border-t pt-3 text-xs leading-relaxed text-muted-foreground">
        {reportPeriods === undefined
          ? "แสดงตัวเลือกปีเริ่มต้นของระบบ"
          : "ตัวเลือกปีอ้างอิงงวดที่มีข้อมูลตามมุมมองที่เลือก โดยคงปีที่กำลังเปิดอยู่ไว้"}
        {" · "}
        รายเดือนเลือกได้ครบทั้ง 12 เดือน แม้บางเดือนยังไม่มีข้อมูล
        เมื่อเปลี่ยนปีในมุมมองรายเดือน ระบบจะเริ่มที่เดือนมกราคม
      </p>
    </section>
  );
}

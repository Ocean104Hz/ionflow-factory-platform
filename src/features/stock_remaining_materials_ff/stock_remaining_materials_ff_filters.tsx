"use client";

import { useId } from "react";
import { RotateCcw } from "lucide-react";

import { SelectField } from "@/src/components/factory/patterns";
import { Button } from "@/src/components/ui/button";
import { Input } from "@/src/components/ui/input";
import { Label } from "@/src/components/ui/label";

import {
  STOCK_MATERIAL_FF_MONTHS_2569,
  STOCK_MATERIAL_FF_REPORT_MONTHS,
  isStockMaterialReportYear,
  resolveStockMaterialReportPeriod,
  stockMaterialReportPeriodsForYear,
  type StockMaterialFilters as StockMaterialFilterValues,
  type StockMaterialPeriod,
  type StockMaterialReportPeriodRef,
} from "./stock_remaining_materials_ff_domain";

type Option = { value: string; label: string };

type LegacyProps = {
  value: StockMaterialFilterValues;
  onChange: (next: StockMaterialFilterValues) => void;
  onReset: () => void;
  disabled?: boolean;
};

export type StockMaterialReportFilterValues = {
  period: StockMaterialReportPeriodRef;
  search: string;
};

export type StockMaterialReportFiltersProps = {
  value: StockMaterialReportFilterValues;
  onChange: (next: StockMaterialReportFilterValues) => void;
  onReset: () => void;
  // The workspace owns the list from the database and its loading state.
  reportYears: readonly number[];
  disabled?: boolean;
};

const LEGACY_YEAR_OPTIONS: Option[] = [
  { value: "2568", label: "2568 (ยอดยกมา)" },
  { value: "2569", label: "2569" },
];

const LEGACY_CARRYOVER_OPTIONS: Option[] = [
  { value: "12", label: "ธันวาคม (ยอดยกมา)" },
];

const LEGACY_MONTH_OPTIONS: Option[] = STOCK_MATERIAL_FF_REPORT_MONTHS
  .filter(({ month }) =>
    STOCK_MATERIAL_FF_MONTHS_2569.some((legacyMonth) => legacyMonth === month),
  )
  .map(({ month, label }) => ({ value: String(month), label }));

type FilterControlsProps = {
  year: string;
  yearLabel: string;
  yearOptions: Option[];
  period: string;
  periodLabel: string;
  periodOptions: Option[];
  search: string;
  description: string;
  footnote: string;
  disabled: boolean;
  periodDisabled?: boolean;
  onYearChange: (year: string) => void;
  onPeriodChange: (period: string) => void;
  onSearchChange: (search: string) => void;
  onReset: () => void;
};

function FilterControls({
  year,
  yearLabel,
  yearOptions,
  period,
  periodLabel,
  periodOptions,
  search,
  description,
  footnote,
  disabled,
  periodDisabled = false,
  onYearChange,
  onPeriodChange,
  onSearchChange,
  onReset,
}: FilterControlsProps) {
  const searchId = useId();

  return (
    <section
      aria-label="ตัวกรองวัสดุคงเหลือ FF"
      className="factory-filter min-w-0 space-y-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h2 className="text-base font-semibold text-foreground">
            ตัวกรองวัสดุคงเหลือ FF
          </h2>
          <p className="text-xs text-muted-foreground">{description}</p>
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

      <div className="grid min-w-0 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <SelectField
          selectContentClassName="factory-itech-theme"
          label={yearLabel}
          value={year}
          onChange={(next) => {
            if (!disabled) onYearChange(next);
          }}
          options={yearOptions}
          disabled={disabled}
        />

        <SelectField
          selectContentClassName="factory-itech-theme"
          label={periodLabel}
          value={period}
          onChange={(next) => {
            if (!disabled && !periodDisabled) onPeriodChange(next);
          }}
          options={periodOptions}
          disabled={disabled || periodDisabled}
        />

        <div className="grid min-w-0 content-start gap-2 sm:col-span-2 xl:col-span-1">
          <Label htmlFor={searchId}>ค้นหาวัสดุ</Label>
          <Input
            id={searchId}
            type="search"
            autoComplete="off"
            disabled={disabled}
            value={search}
            onChange={(event) => {
              if (!disabled) onSearchChange(event.currentTarget.value);
            }}
            placeholder="รหัสสินค้า ชื่อบรรจุภัณฑ์ หรือประเภท"
          />
        </div>
      </div>

      <p className="border-t pt-3 text-xs leading-relaxed text-muted-foreground">
        {footnote}
      </p>
    </section>
  );
}

/** Compatibility for the existing workspace until its period contract changes. */
export function StockMaterialFilters({
  value,
  onChange,
  onReset,
  disabled = false,
}: LegacyProps) {
  const { period } = value;

  function changePeriod(nextPeriod: StockMaterialPeriod) {
    onChange({ ...value, period: nextPeriod });
  }

  function changeYear(nextYear: string) {
    if (disabled || nextYear === String(period.year_be)) return;
    if (nextYear === "2568") {
      changePeriod({ view: "MONTH", year_be: 2568, month: 12 });
    } else if (nextYear === "2569") {
      changePeriod({ view: "MONTH", year_be: 2569, month: 1 });
    }
  }

  function changeMonth(nextMonth: string) {
    if (disabled || period.year_be !== 2569) return;
    const month = STOCK_MATERIAL_FF_MONTHS_2569.find(
      (candidate) => String(candidate) === nextMonth,
    );
    if (month !== undefined && month !== period.month) {
      changePeriod({ view: "MONTH", year_be: 2569, month });
    }
  }

  return (
    <FilterControls
      year={String(period.year_be)}
      yearLabel="ปี (พ.ศ.)"
      yearOptions={LEGACY_YEAR_OPTIONS}
      period={String(period.month)}
      periodLabel="เดือน"
      periodOptions={
        period.year_be === 2568 ? LEGACY_CARRYOVER_OPTIONS : LEGACY_MONTH_OPTIONS
      }
      search={value.search}
      description="เลือกเดือนและค้นหารายการวัสดุจากฐานข้อมูล"
      footnote="ตัวกรองเดิมรองรับยอดยกมา 2568 และเดือนมกราคมถึงตุลาคม 2569 การค้นหารองรับรหัสสินค้า ชื่อบรรจุภัณฑ์ ประเภท และหน่วยนับ"
      disabled={disabled}
      periodDisabled={period.year_be === 2568}
      onYearChange={changeYear}
      onPeriodChange={changeMonth}
      onSearchChange={(search) => onChange({ ...value, search })}
      onReset={onReset}
    />
  );
}

/** Report-aware filters. The parent must send the complete report period to
 * the API and handle unsaved-draft confirmation before changing the selection.
 * A supported month is not evidence that it has saved rows.
 */
export function StockMaterialReportFilters({
  value,
  onChange,
  onReset,
  reportYears,
  disabled = false,
}: StockMaterialReportFiltersProps) {
  const { period } = value;
  const year = period.report_year_be;
  const years = [...new Set([year, ...reportYears.filter(isStockMaterialReportYear)])]
    .sort((left, right) => right - left);
  const periods = stockMaterialReportPeriodsForYear(year);

  function changeYear(nextYear: string) {
    const next = years.find((candidate) => String(candidate) === nextYear);
    if (disabled || next === undefined || next === year) return;

    // As in the original filter, changing year opens January.
    onChange({ ...value, period: { report_year_be: next, sheet_name: "JAN" } });
  }

  function changeSheet(nextSheet: string) {
    if (disabled || nextSheet === period.sheet_name) return;
    const resolved = resolveStockMaterialReportPeriod(year, nextSheet);
    if (!resolved) return;

    onChange({
      ...value,
      period: {
        report_year_be: resolved.report_year_be,
        sheet_name: resolved.sheet_name,
      },
    });
  }

  return (
    <FilterControls
      year={String(year)}
      yearLabel="ปีรายงาน (พ.ศ.)"
      yearOptions={years.map((candidate) => ({
        value: String(candidate),
        label: String(candidate),
      }))}
      period={period.sheet_name}
      periodLabel="งวดรายงาน"
      periodOptions={periods.map(({ sheet_name, label }) => ({
        value: sheet_name,
        label,
      }))}
      search={value.search}
      description="เลือกปีรายงาน งวด และค้นหารายการวัสดุจากฐานข้อมูล"
      footnote="เลือกได้ทั้งยอดยกมาของปีก่อนและเดือนมกราคมถึงธันวาคมของปีรายงาน งวดที่ยังไม่ได้บันทึกหรือนำเข้าจะแสดงรายการว่าง การค้นหารองรับรหัสสินค้า ชื่อบรรจุภัณฑ์ ประเภท และหน่วยนับ"
      disabled={disabled}
      onYearChange={changeYear}
      onPeriodChange={changeSheet}
      onSearchChange={(search) => onChange({ ...value, search })}
      onReset={onReset}
    />
  );
}

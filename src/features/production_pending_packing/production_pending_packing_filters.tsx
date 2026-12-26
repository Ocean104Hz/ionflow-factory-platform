
"use client";

import { useId } from "react";
import { RotateCcw } from "lucide-react";

import { SelectField } from "@/src/components/factory/patterns";
import { Button } from "@/src/components/ui/button";
import { Input } from "@/src/components/ui/input";
import { Label } from "@/src/components/ui/label";

import {
  PRODUCTION_PENDING_PACKING_MONTHS,
  PRODUCTION_PENDING_PACKING_MONTH_LABELS,
  PRODUCTION_PENDING_PACKING_ANNUAL_YEARS,
  PRODUCTION_PENDING_PACKING_MONTHLY_YEAR,
  type ProductionPendingPackingFilters as FilterValues,
  type ProductionPendingPackingPeriod,
} from "./production_pending_packing_domain";

type Props = {
  value: FilterValues;
  onChange: (next: FilterValues) => void;
  onReset: () => void;
};

const VIEW_OPTIONS = [
  { value: "MONTH", label: "รายเดือน" },
  { value: "YEAR", label: "รายปี" },
];

const MONTH_OPTIONS = PRODUCTION_PENDING_PACKING_MONTHS.map(
  (month) => ({
    value: String(month),
    label: PRODUCTION_PENDING_PACKING_MONTH_LABELS[month],
  }),
);

const YEAR_OPTIONS = PRODUCTION_PENDING_PACKING_ANNUAL_YEARS.map(
  (year) => ({
    value: String(year),
    label: String(year),
  }),
);

const MONTHLY_YEAR_OPTIONS = [
  {
    value: String(PRODUCTION_PENDING_PACKING_MONTHLY_YEAR),
    label: String(PRODUCTION_PENDING_PACKING_MONTHLY_YEAR),
  },
];

/**
 * Controlled filters for Production Pending Packing.
 * The Workspace owns the selected period and search state.
 */
export function ProductionPendingPackingFilters({
  value,
  onChange,
  onReset,
}: Props) {
  const searchId = useId();
  const { period } = value;

  function changePeriod(
    nextPeriod: ProductionPendingPackingPeriod,
  ) {
    onChange({
      ...value,
      period: nextPeriod,
    });
  }

  function changeView(nextView: string) {
    if (nextView === period.view) {
      return;
    }

    if (nextView === "YEAR") {
      changePeriod({
        view: "YEAR",
        year_be: period.year_be,
      });

      return;
    }

    if (nextView === "MONTH") {
      changePeriod({
        view: "MONTH",
        year_be: PRODUCTION_PENDING_PACKING_MONTHLY_YEAR,
        month: 1,
      });
    }
  }

  function changeYear(nextYear: string) {
    if (period.view !== "YEAR") {
      return;
    }

    const year = PRODUCTION_PENDING_PACKING_ANNUAL_YEARS.find(
      (candidate) => String(candidate) === nextYear,
    );

    if (year !== undefined) {
      changePeriod({
        view: "YEAR",
        year_be: year,
      });
    }
  }

  function changeMonth(nextMonth: string) {
    if (period.view !== "MONTH") {
      return;
    }

    const month = PRODUCTION_PENDING_PACKING_MONTHS.find(
      (candidate) => String(candidate) === nextMonth,
    );

    if (month !== undefined) {
      changePeriod({
        view: "MONTH",
        year_be: PRODUCTION_PENDING_PACKING_MONTHLY_YEAR,
        month,
      });
    }
  }

  return (
    <section
      aria-label="ตัวกรองสินค้ารอบรรจุ"
      className="factory-filter min-w-0 space-y-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h2 className="text-base font-semibold text-foreground">
            ตัวกรองสินค้ารอบรรจุ
          </h2>

          <p className="text-xs text-muted-foreground">
            เลือกช่วงเวลาและค้นหาสินค้าในงวดที่เลือก
          </p>
        </div>

        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={onReset}
        >
          <RotateCcw
            className="size-4"
            aria-hidden="true"
          />
          ล้างตัวกรอง
        </Button>
      </div>

      <div className="grid min-w-0 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="grid min-w-0 content-start gap-2">
          <Label htmlFor={searchId}>
            ค้นหาสินค้า
          </Label>

          <Input
            id={searchId}
            type="search"
            autoComplete="off"
            value={value.search}
            onChange={(event) =>
              onChange({
                ...value,
                search: event.currentTarget.value,
              })
            }
            placeholder="Code New / Code Old / ชื่อสินค้า"
          />
        </div>

        <SelectField
          label="มุมมอง"
          value={period.view}
          onChange={changeView}
          options={VIEW_OPTIONS}
        />

        {period.view === "MONTH" ? (
          <SelectField
            label="เดือน"
            value={String(period.month)}
            onChange={changeMonth}
            options={MONTH_OPTIONS}
          />
        ) : (
          <SelectField
            label="เดือน"
            value="YEAR"
            onChange={() => undefined}
            options={[
              {
                value: "YEAR",
                label: "ไม่ใช้กับรายปี",
              },
            ]}
            disabled
          />
        )}

        <SelectField
          label="ปี (พ.ศ.)"
          value={String(period.year_be)}
          onChange={changeYear}
          options={
            period.view === "YEAR"
              ? YEAR_OPTIONS
              : MONTHLY_YEAR_OPTIONS
          }
          disabled={period.view === "MONTH"}
        />
      </div>

      <p className="border-t pt-3 text-xs leading-relaxed text-muted-foreground">
        ปี 2568 มีเฉพาะงวดรายปี ส่วนงวดรายเดือนมีเฉพาะปี 2569
        และการเปลี่ยนมุมมองจากรายปีเป็นรายเดือนจะเริ่มที่เดือนมกราคม
      </p>
    </section>
  );
}

"use client";

import { useId } from "react";
import { RotateCcw, Search } from "lucide-react";

import { SelectField } from "@/src/components/factory/patterns";
import { Button } from "@/src/components/ui/button";
import { Input } from "@/src/components/ui/input";
import { Label } from "@/src/components/ui/label";

/* ---------------- Types ---------------- */

type FilterOption = {
  value: string;
  label: string;
};

type Props = {
  search: string;
  category: string;
  status: string;

  categoryOptions: FilterOption[];

  disabled?: boolean;

  onSearchChange: (value: string) => void;
  onCategoryChange: (value: string) => void;
  onStatusChange: (value: string) => void;
  onReset: () => void;
};

/* ---------------- Constants ---------------- */

const COPY = {
  search: "ค้นหาวัตถุดิบ",
  searchPlaceholder: "ค้นหารหัส ชื่อ หรือประเภทวัตถุดิบ",

  category: "กลุ่มวัตถุดิบ",
  status: "สถานะ",

  reset: "ล้างตัวกรอง",
} as const;

const STATUS_OPTIONS: FilterOption[] = [
  {
    value: "ALL",
    label: "ทุกสถานะ",
  },
  {
    value: "ACTIVE",
    label: "เปิดใช้งาน",
  },
  {
    value: "INACTIVE",
    label: "ปิดใช้งาน",
  },
];

/* ---------------- Filters ---------------- */

export function StockRawMaterialCodesFilters({
  search,
  category,
  status,
  categoryOptions,
  disabled = false,
  onSearchChange,
  onCategoryChange,
  onStatusChange,
  onReset,
}: Props) {
  const searchId = useId();

  return (
    <div className="grid items-end gap-3 border-t border-border p-4 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_220px_160px_auto]">
      {/* Search */}

      <div className="grid min-w-0 gap-2">
        <Label htmlFor={searchId}>
          {COPY.search}
        </Label>

        <div className="relative">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
          />

          <Input
            id={searchId}
            value={search}
            placeholder={COPY.searchPlaceholder}
            disabled={disabled}
            className="pl-9"
            onChange={(event) =>
              onSearchChange(event.target.value)
            }
          />
        </div>
      </div>

      {/* Material category */}

      <SelectField
        selectContentClassName="factory-itech-theme"
        label={COPY.category}
        value={category}
        options={categoryOptions}
        disabled={disabled}
        onChange={onCategoryChange}
      />

      {/* Material status */}

      <SelectField
        selectContentClassName="factory-itech-theme"
        label={COPY.status}
        value={status}
        options={STATUS_OPTIONS}
        disabled={disabled}
        onChange={onStatusChange}
      />

      {/* Reset filters */}

      <Button
        type="button"
        variant="outline"
        disabled={disabled}
        onClick={onReset}
      >
        <RotateCcw
          aria-hidden="true"
          className="size-4"
        />

        {COPY.reset}
      </Button>
    </div>
  );
}
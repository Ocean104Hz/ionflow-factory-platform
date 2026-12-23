"use client";
import { ThaiDateInput } from "@/src/components/ui/thai-date-input";
import { useState } from "react";
import { Button } from "@/src/components/ui/button";
import { Label } from "@/src/components/ui/label";
import { Tabs, TabsList, TabsTrigger } from "@/src/components/ui/tabs";
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
} from "@/src/components/ui/popover";
import {
  periodRange,
  validRange,
  type DateRange,
  type DashboardPeriod,
} from "./dashboard-domain";
const periods = [
  ["today", "วันนี้"],
  ["week", "7 วัน"],
  ["month", "เดือนนี้"],
  ["year", "ปีนี้"],
  ["custom", "กำหนดเอง"],
] as const;
export function PeriodFilter({
  period,
  range,
  anchor,
  onChange,
}: {
  period: DashboardPeriod;
  range: DateRange;
  anchor: string;
  onChange: (period: DashboardPeriod, range: DateRange) => void;
}) {
  const [custom, setCustom] = useState(false);
  const [draft, setDraft] = useState(range);
  const [error, setError] = useState("");
  function choose(value: string) {
    const option = periods.find(([key]) => key === value);
    if (!option) return;
    setError("");
    if (option[0] === "custom") {
      setDraft(range);
      setCustom(true);
    } else {
      setCustom(false);
      onChange(option[0], periodRange(option[0], anchor));
    }
  }
  return (
      <Popover
        open={custom}
        onOpenChange={(open) => {
          setCustom(open);
          if (open) {
            setDraft(range);
            setError("");
          }
        }}
      >
        <PopoverAnchor asChild>
          <Tabs value={period} onValueChange={choose} className="w-full xl:w-auto">
            <TabsList aria-label="ช่วงข้อมูลภาพรวม" className="h-auto! w-full rounded-2xl! border bg-card! p-1.5! xl:w-fit">
              {periods.map(([key, label]) => (
                <TabsTrigger
                  key={key}
                  value={key}
                  // Radix does not report a second click on the selected tab, but custom dates can be edited again.
                  onClick={key === "custom" ? () => choose(key) : undefined}
                  className="h-10! rounded-xl! px-2 text-xs font-semibold data-[state=active]:bg-primary! data-[state=active]:text-primary-foreground! sm:px-3"
                >
                  {label}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        </PopoverAnchor>
        <PopoverContent align="end" className="factory-itech-theme w-[min(360px,calc(100vw-32px))]">
          <form
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              if (!validRange(draft)) {
                setError(
                  "ระบุวันที่ให้ถูกต้อง โดยวันเริ่มต้นต้องไม่เกินวันสิ้นสุด และช่วงยาวไม่เกิน 366 วัน",
                );
                return;
              }
              onChange("custom", draft);
              setCustom(false);
            }}
          >
            <p className="text-sm font-semibold">กำหนดช่วงเวลา</p>
            {(["from", "to"] as const).map((key) => (
              <div className="space-y-2" key={key}>
                <Label htmlFor={`analytics-${key}`}>
                  {key === "from" ? "วันที่เริ่มต้น" : "วันที่สิ้นสุด"}
                </Label>
                <ThaiDateInput id={`analytics-${key}`} type="date" required value={draft[key]} aria-invalid={!!error} aria-describedby={error ? "analytics-range-error" : undefined} onValueChange={(nanDateValue) => setDraft({ ...draft, [key]: nanDateValue })} />
              </div>
            ))}
            {error && (
              <p
                id="analytics-range-error"
                role="alert"
                className="text-sm text-danger"
              >
                {error}
              </p>
            )}
            <Button type="submit" className="w-full">
              ใช้ช่วงเวลา
            </Button>
          </form>
        </PopoverContent>
      </Popover>
  );
}

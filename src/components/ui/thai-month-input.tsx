"use client";

import { useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/src/components/ui/button";
import { Input } from "@/src/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/src/components/ui/popover";
import { THAI_MONTHS, todayInBangkok } from "@/src/lib/date/thai-date";
import {
  THAI_MONTH_ABBREVIATIONS,
  buddhistMonthToGregorian,
  formatThaiShortMonth,
  isGregorianMonth,
  shiftBuddhistMonthYear,
} from "@/src/lib/date/thai-month";

type Props = { id: string; value: string; disabled?: boolean; onValueChange: (period: string) => void; theme?: "default" | "itech" };

/** Opt-in month-only picker. Parent retains control of the CE period. */
export function ThaiMonthInput({ id, value, disabled = false, onValueChange, theme = "default" }: Props) {
  // Scope the existing global theme to both the trigger and the portalled popup.
  const themeClass = theme === "itech" ? "factory-itech-theme" : "";
  const [open, setOpen] = useState(false);
  const [year, setYear] = useState("");
  const yearValid = buddhistMonthToGregorian(year, 1) !== "";
  const previousYear = shiftBuddhistMonthYear(year, -1);
  const nextYear = shiftBuddhistMonthYear(year, 1);

  function changeOpen(next: boolean) {
    if (next && disabled) return;
    if (next) {
      const base = isGregorianMonth(value) ? value : todayInBangkok().slice(0, 7);
      setYear(isGregorianMonth(base) ? String(Number(base.slice(0, 4)) + 543) : "");
    }
    setOpen(next);
  }
  function choose(period: string) {
    if (disabled || (period !== "" && !isGregorianMonth(period))) return;
    setOpen(false);
    if (period !== value) onValueChange(period);
  }
  function chooseCurrentMonth() {
    const period = todayInBangkok().slice(0, 7);
    if (isGregorianMonth(period)) choose(period);
  }

  return <Popover open={open && !disabled} onOpenChange={changeOpen}>
    <PopoverTrigger asChild>
      <Button id={id} type="button" variant="outline" className={`w-full min-w-36 justify-between font-normal ${themeClass}`} disabled={disabled}>
        <span>{formatThaiShortMonth(value) || "เลือกเดือน/ปี พ.ศ."}</span>
        <CalendarDays className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      </Button>
    </PopoverTrigger>
    <PopoverContent align="end" sideOffset={4} className={`z-9999 w-56 max-w-[calc(100vw-24px)] space-y-2 p-2 ${themeClass}`} aria-label="เลือกเดือนและปี พ.ศ.">
      <div className="flex items-center gap-1">
        <Button type="button" size="icon-sm" variant="ghost" aria-label="ปีก่อนหน้า" disabled={disabled || !previousYear} onClick={() => setYear(previousYear)}><ChevronLeft aria-hidden="true" /></Button>
        <div className="flex min-w-0 flex-1 items-center gap-1">
          <label htmlFor={`${id}-year`} className="shrink-0 text-xs font-medium">พ.ศ.</label>
          <Input id={`${id}-year`} type="text" inputMode="numeric" maxLength={5} value={year} aria-invalid={!yearValid} className="h-8 min-w-0 px-1 text-center text-sm tabular-nums" onChange={event => setYear(event.currentTarget.value)} onKeyDown={event => { if (event.key === "Enter") event.preventDefault(); }} />
        </div>
        <Button type="button" size="icon-sm" variant="ghost" aria-label="ปีถัดไป" disabled={disabled || !nextYear} onClick={() => setYear(nextYear)}><ChevronRight aria-hidden="true" /></Button>
      </div>
      {!yearValid && <p role="alert" className="text-xs text-destructive">กรุณาระบุปี พ.ศ. ให้ถูกต้อง</p>}
      <div className="grid grid-cols-4 gap-1">{THAI_MONTHS.map((label, index) => {
        const period = buddhistMonthToGregorian(year, index + 1);
        const selected = period !== "" && period === value;
        return <Button key={label} type="button" variant={selected ? "default" : "secondary"} size="sm" className="h-7 min-w-0 px-0 text-xs font-normal" disabled={disabled || !period} aria-label={`${label} พ.ศ. ${year}`} aria-pressed={selected} onClick={() => choose(period)}>{THAI_MONTH_ABBREVIATIONS[index]}</Button>;
      })}</div>
      <div className="flex items-center justify-between gap-1 border-t border-border pt-1">
        <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-xs text-primary" disabled={disabled} onClick={() => choose("")}>ล้างค่า</Button>
        <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-xs text-primary" disabled={disabled} onClick={chooseCurrentMonth}>เดือนนี้</Button>
      </div>
    </PopoverContent>
  </Popover>;
}

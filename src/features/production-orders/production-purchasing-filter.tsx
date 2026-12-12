"use client";

import { ThaiDateInput } from "@/src/components/ui/thai-date-input";
import { useState } from "react";
import { Search } from "lucide-react";
import { Button } from "@/src/components/ui/button";
import { Input } from "@/src/components/ui/input";
import { Label } from "@/src/components/ui/label";
import { Card, CardContent } from "@/src/components/ui/card";
import { defaultFilters, SelectField } from "@/src/components/factory/patterns";
import type { ProductionPurchasingFilters } from "./production-purchasing-filter-domain";

const initialFilters: ProductionPurchasingFilters = { ...defaultFilters, pickupToday: false };

export function ProductionPurchasingFilter({ onApply, onPageSizeChange }: {
  onApply: (value: ProductionPurchasingFilters) => void;
  onPageSizeChange: (value: number) => void;
}) {
  const [draft, setDraft] = useState<ProductionPurchasingFilters>(initialFilters);
  const invalidRange = Boolean(draft.from && draft.to && draft.to < draft.from);
  const field = <K extends keyof ProductionPurchasingFilters>(key: K, value: ProductionPurchasingFilters[K]) =>
    setDraft(current => ({ ...current, [key]: value }));

  return (
    <Card className="gap-0 rounded-2xl border bg-card py-0 shadow-sm">
      <CardContent className="p-5">
        <form aria-label="ตัวกรองคำสั่งการผลิต" className="grid min-w-0 items-end gap-x-4 gap-y-5 sm:grid-cols-2 xl:grid-cols-12" onSubmit={event => {
          event.preventDefault();
          if (!invalidRange) onApply({ ...draft });
        }}>
          <div className="grid min-w-0 gap-2 xl:col-span-4">
            <Label htmlFor="production-purchasing-search">ค้นหา</Label>
            <Input id="production-purchasing-search" placeholder="เลขที่คำสั่งการผลิต, บริษัทต้นทาง, ลูกค้า, SKU" value={draft.search} onChange={event => field("search", event.target.value)} className="h-10 rounded-xl bg-card" />
          </div>
          <div className="min-w-0 xl:col-span-2 [&_[data-slot=select-trigger]]:h-10 [&_[data-slot=select-trigger]]:rounded-xl">
            <SelectField label="สถานะเอกสาร" value={draft.status} onChange={value => field("status", value)} options={[{ value: "all", label: "ทั้งหมด" }, ...["รับข้อมูลแล้ว", "ยกเลิกแล้ว"].map(value => ({ value, label: value }))]} />
          </div>
          <div className="min-w-0 xl:col-span-3 [&_[data-slot=select-trigger]]:h-10 [&_[data-slot=select-trigger]]:rounded-xl">
            <SelectField label="สถานะยกเลิก" value={draft.cancellation} onChange={value => field("cancellation", value)} options={[{ value: "all", label: "ทั้งหมด" }, { value: "none", label: "ไม่มีคำขอยกเลิก" }, { value: "pending", label: "รอพิจารณา" }]} />
          </div>
          <div className="min-w-0 xl:col-span-3 [&_[data-slot=select-trigger]]:h-10 [&_[data-slot=select-trigger]]:rounded-xl">
            <SelectField label="จำนวนต่อหน้า" value={String(draft.pageSize)} onChange={value => { field("pageSize", Number(value)); onPageSizeChange(Number(value)); }} options={[10, 20, 50, 100].map(value => ({ value: String(value), label: `${value} รายการ` }))} />
          </div>
          <div className="grid min-w-0 gap-2 xl:col-span-3">
            <Label htmlFor="production-purchasing-pickup">กำหนดรับสินค้า</Label>
            <Button id="production-purchasing-pickup" type="button" variant={draft.pickupToday ? "default" : "outline"} className={`h-10 w-full rounded-xl ${draft.pickupToday ? "factory-itech-button-primary" : ""}`} aria-pressed={draft.pickupToday} title="กรองกำหนดรับสินค้าเดิมของฝ่ายขาย แล้วกดค้นหา" onClick={() => field("pickupToday", !draft.pickupToday)}>เข้ารับวันนี้</Button>
          </div>
          <div className="grid min-w-0 gap-2 xl:col-span-3">
            <Label htmlFor="production-purchasing-from">รับข้อมูลตั้งแต่</Label>
            <ThaiDateInput id="production-purchasing-from" type="date" className="h-10 rounded-xl bg-card" value={draft.from} max={draft.to || undefined} onValueChange={(nanDateValue) => field("from", nanDateValue)} />
          </div>
          <div className="grid min-w-0 gap-2 xl:col-span-3">
            <Label htmlFor="production-purchasing-to">ถึงวันที่</Label>
            <ThaiDateInput id="production-purchasing-to" type="date" className="h-10 rounded-xl bg-card" value={draft.to} min={draft.from || undefined} onValueChange={(nanDateValue) => field("to", nanDateValue)} />
          </div>
          <div className="flex flex-wrap justify-end gap-2 xl:col-span-3">
            <Button type="button" variant="outline" className="h-10 rounded-xl" onClick={() => { setDraft(initialFilters); onApply(initialFilters); }}>ล้างตัวกรอง</Button>
            <Button type="submit" className="factory-itech-button-primary h-10 rounded-xl px-5" disabled={invalidRange}><Search aria-hidden="true" />ค้นหา</Button>
          </div>
          {invalidRange && <p role="alert" className="text-sm text-danger sm:col-span-2 xl:col-span-12">วันที่สิ้นสุดต้องไม่ก่อนวันที่เริ่มต้น</p>}
        </form>
      </CardContent>
    </Card>
  );
}

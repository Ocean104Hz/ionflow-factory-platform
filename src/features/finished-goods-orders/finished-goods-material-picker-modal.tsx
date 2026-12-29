"use client";
import { businessFetch } from "@/src/lib/factory-path";

import { useCallback, useEffect, useMemo, useState } from "react";
import { RefreshCw, Search, } from "lucide-react";
import { Button } from "@/src/components/ui/button";
import { Checkbox } from "@/src/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/src/components/ui/dialog";
import { Input } from "@/src/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/src/components/ui/table";

export type FinishedGoodsMaterial = {
  id: string;
  source: "bio" | "pending";
  pendingItemId?: string; // production_pending_packing item; saving the order moves its balance
  period: string; // YYYY-MM of the snapshot the row comes from; empty for pending packing
  code: string;
  name: string;
  unit: string;
  remaining: string;
};

// "2026-11" -> "11/2569" (Buddhist year), the same style as the BIO stock screen.
function periodLabel(period: string): string { const match = /^(\d{4})-(\d{2})$/.exec(period); return match ? `${match[2]}/${Number(match[1]) + 543}` : period || "-"; }
const maxVisible = 200;
const sourceLabels: Record<FinishedGoodsMaterial["source"], string> = { pending: "สินค้ารอบรรจุ", bio: "สต็อกสินค้า" };
const sourceFilters = [["all", "ทั้งหมด"], ["pending", sourceLabels.pending], ["bio", sourceLabels.bio]] as const;
type SourceFilter = (typeof sourceFilters)[number][0];

async function loadMaterials(signal?: AbortSignal): Promise<FinishedGoodsMaterial[]> {
  const response = await businessFetch("/api/finished-goods-orders/materials", { cache: "no-store", signal });
  const body = (await response.json().catch(() => null)) as { ok?: boolean; data?: FinishedGoodsMaterial[]; message?: string } | null;
  if (!response.ok || !body?.ok || !Array.isArray(body.data)) throw new Error(body?.message ?? "โหลดรายการวัสดุไม่สำเร็จ");
  return body.data;
}

export function FinishedGoodsMaterialPickerModal({ open, onOpenChange, onConfirm }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: (materials: FinishedGoodsMaterial[]) => void;
}) {
  const [materials, setMaterials] = useState<FinishedGoodsMaterial[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [source, setSource] = useState<SourceFilter>("all");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [reload, setReload] = useState(0);

  const [prevOpen, setPrevOpen] = useState(open);
  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) { setLoading(true); setError(""); }
    else { setSelected(new Set()); setSearch(""); setSource("all"); }
  }

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    loadMaterials(controller.signal).then(setMaterials).catch((reason: unknown) => {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "โหลดรายการวัสดุไม่สำเร็จ");
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [open, reload]);

  const filtered = useMemo(() => {
    const keyword = search.trim().toLowerCase();
    return materials.filter(item => (source === "all" || item.source === source) &&
      `${item.code} ${item.name} ${item.unit}`.toLowerCase().includes(keyword));
  }, [materials, search, source]);
  const visible = filtered.slice(0, maxVisible);
  const toggle = useCallback((id: string, checked: boolean) => setSelected(previous => {
    const next = new Set(previous);
    if (checked) next.add(id); else next.delete(id);
    return next;
  }), []);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="factory-itech-theme flex max-h-[90dvh] flex-col gap-0 p-0 sm:max-w-6xl">
        <DialogHeader className="border-b px-5 py-4">
          <DialogTitle>เลือกรายการสินค้า</DialogTitle>
          <DialogDescription>เลือกจากสินค้ารอบรรจุหรือสต็อกสินค้าเพื่อเพิ่มเข้ารายการสินค้า</DialogDescription>
        </DialogHeader>
        <div className="space-y-2 border-b px-5 py-4">
          <div className="flex gap-2">
            <div className="relative min-w-0 flex-1">
              <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input type="text" inputMode="search" autoComplete="off" aria-label="ค้นหาวัสดุ" className="pl-9" placeholder="ค้นหารหัส / ชื่อวัสดุ / หน่วยนับ" value={search} onChange={event => setSearch(event.currentTarget.value)} />
            </div>
            <Button type="button" variant="outline" disabled={!search && selected.size === 0} onClick={() => { setSearch(""); setSelected(new Set()); }}>ล้าง</Button>
            <Button type="button" variant="outline" disabled={loading} onClick={() => { setLoading(true); setError(""); setReload(value => value + 1); }}><RefreshCw className={loading ? "animate-spin" : undefined} />รีเฟรช</Button>
          </div>
          <div role="group" aria-label="แหล่งข้อมูล" className="flex flex-wrap gap-2">
            {sourceFilters.map(([value, label]) => (
              <Button key={value} type="button" size="sm" variant={source === value ? "default" : "outline"} aria-pressed={source === value} onClick={() => setSource(value)}>{label}</Button>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">{loading ? "กำลังโหลด..." : `พบ ${filtered.length.toLocaleString("th-TH")} รายการ${filtered.length > maxVisible ? ` (แสดง ${maxVisible} รายการแรก กรุณาค้นหาเพื่อกรอง)` : ""}`}</p>
          {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        </div>
        <div className="min-h-0 flex-1 overflow-auto px-5 py-4">
          <div className="rounded-md border">
            <Table className="table-fixed">
              <TableHeader variant="history"><TableRow>
                <TableHead scope="col" className="w-14 text-center">เลือก</TableHead>
                <TableHead scope="col" className="w-40">รหัสวัสดุ</TableHead>
                <TableHead scope="col">ชื่อวัสดุ</TableHead>
                <TableHead scope="col" className="w-32">แหล่งข้อมูล</TableHead>
                <TableHead scope="col" className="w-24">งวด</TableHead>
                <TableHead scope="col" className="w-20">หน่วย</TableHead>
                <TableHead scope="col" className="w-24 text-right">คงเหลือ</TableHead>
              </TableRow></TableHeader>
              <TableBody>
                {visible.length === 0 ? <TableRow><TableCell colSpan={7} className="h-24 text-center text-muted-foreground">{loading ? "กำลังโหลดรายการวัสดุ..." : "ไม่พบรายการวัสดุ"}</TableCell></TableRow> : visible.map(item => (
                  <TableRow key={item.id} className="cursor-pointer" data-state={selected.has(item.id) ? "selected" : undefined} onClick={() => toggle(item.id, !selected.has(item.id))}>
                    <TableCell className="text-center"><Checkbox aria-label={`เลือก ${item.name || item.code}`} checked={selected.has(item.id)} onClick={event => event.stopPropagation()} onCheckedChange={value => toggle(item.id, value === true)} /></TableCell>
                    <TableCell className="whitespace-normal wrap-break-word font-medium">{item.code || "-"}</TableCell>
                    <TableCell className="whitespace-normal wrap-break-word">{item.name || "-"}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">{sourceLabels[item.source]}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">{periodLabel(item.period)}</TableCell>
                    <TableCell>{item.unit || "-"}</TableCell>
                    <TableCell className="text-right tabular-nums">{item.remaining || "-"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </div>
        <DialogFooter className="items-center border-t px-5 py-4 sm:justify-between">
          <span className="text-sm text-muted-foreground">เลือกแล้ว <strong className="text-foreground">{selected.size.toLocaleString("th-TH")}</strong> รายการ</span>
          <div className="flex gap-2">
            <Button type="button" className="factory-itech-button-primary" disabled={selected.size === 0} onClick={() => onConfirm(materials.filter(item => selected.has(item.id)))}>เพิ่มรายการที่เลือก</Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

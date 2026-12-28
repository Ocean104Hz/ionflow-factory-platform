"use client";

import { useState } from "react";
import { Search } from "lucide-react";
import { Button } from "@/src/components/ui/button";
import { Checkbox } from "@/src/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/src/components/ui/dialog";
import { Input } from "@/src/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/src/components/ui/table";
import { formatQuantity, type ProductOption } from "./movement-report-domain";

const maxVisible = 200;
const keyOf = (item: ProductOption) => JSON.stringify([item.code, item.name]);

/** Mounted only while open, so each opening starts with nothing selected. */
export function MovementProductPicker({ products, loadError, onRetry, onClose, onConfirm }: {
  products: ProductOption[] | null; loadError: string; onRetry: () => void; onClose: () => void; onConfirm: (products: ProductOption[]) => void;
}) {
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());

  const keyword = search.trim().toLowerCase();
  const filtered = (products ?? []).filter((item) => `${item.code} ${item.name} ${item.group}`.toLowerCase().includes(keyword));
  function toggle(key: string) {
    setSelected((current) => {
      const next = new Set(current);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="factory-itech-theme flex max-h-[90dvh] flex-col sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle>เลือกสินค้าจากสต็อก</DialogTitle>
          <DialogDescription>ดึงรหัส ชื่อ หน่วย และยอดคงเหลือล่าสุดจากหน้าสต็อกสินค้า ยอดคงเหลือจะใส่ในช่องยอดยกมา</DialogDescription>
        </DialogHeader>
        <div className="relative">
          <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input aria-label="ค้นหาสินค้า" className="pl-9" placeholder="ค้นหารหัส / ชื่อสินค้า / กลุ่ม" value={search} onChange={(event) => setSearch(event.currentTarget.value)} />
        </div>
        {loadError ? (
          <div role="alert" className="flex items-center gap-2 text-sm text-danger">{loadError}
            <Button type="button" variant="outline" onClick={onRetry}>ลองใหม่</Button></div>
        ) : (
          <p role="status" className="text-xs text-muted-foreground">{products === null ? "กำลังโหลด..." : `พบ ${filtered.length} รายการ${filtered.length > maxVisible ? ` แสดง ${maxVisible} รายการแรก พิมพ์ค้นหาเพื่อกรอง` : ""}`}</p>
        )}
        <div className="min-h-0 flex-1 overflow-auto rounded-md border">
          <Table>
            <TableHeader variant="history"><TableRow>{["เลือก", "รหัส", "รายการ", "กลุ่ม", "หน่วย", "คงเหลือ"].map((label) => <TableHead key={label} scope="col">{label}</TableHead>)}</TableRow></TableHeader>
            <TableBody>
              {filtered.slice(0, maxVisible).map((item) => {
                const key = keyOf(item);
                return (
                  <TableRow key={key} className="cursor-pointer" data-state={selected.has(key) ? "selected" : undefined} onClick={() => toggle(key)}>
                    <TableCell><Checkbox className="rounded-[4px]" aria-label={`เลือก ${item.code} ${item.name}`} checked={selected.has(key)} onClick={(event) => event.stopPropagation()} onCheckedChange={() => toggle(key)} /></TableCell>
                    <TableCell className="font-medium">{item.code || "-"}</TableCell>
                    <TableCell className="whitespace-normal">{item.name}</TableCell>
                    <TableCell>{item.group || "-"}</TableCell>
                    <TableCell>{item.unit || "-"}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatQuantity(item.balance) || "-"}</TableCell>
                  </TableRow>
                );
              })}
              {products !== null && !filtered.length && <TableRow><TableCell colSpan={6} className="h-24 text-center text-muted-foreground">ไม่พบสินค้า</TableCell></TableRow>}
            </TableBody>
          </Table>
        </div>
        <DialogFooter className="items-center sm:justify-between">
          <span className="text-sm text-muted-foreground">เลือกแล้ว {selected.size} รายการ</span>
          <Button type="button" className="factory-itech-button-primary" disabled={!selected.size}
            onClick={() => onConfirm((products ?? []).filter((item) => selected.has(keyOf(item))))}>เพิ่มรายการที่เลือก</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

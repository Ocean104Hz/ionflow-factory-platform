"use client";

import { Fragment, useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { Badge } from "@/src/components/ui/badge";
import { Button } from "@/src/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/src/components/ui/dialog";
import { Input } from "@/src/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/src/components/ui/table";
import type { BOMState, Component, Formula, Master } from "../bom/bom-domain";

export type FormulaOption = { row: Formula; product: Master };
const number = (value: number) => value.toLocaleString("th-TH", { maximumFractionDigits: 6 });
const titles = ["รหัสสินค้า", "สินค้าหลัก", "สูตร", "เวอร์ชัน", "ปริมาณฐาน", "รายการย่อย", "การทำงาน"];

function Items({ title, items, masters }: { title: string; items: Component[]; masters: BOMState["masters"] }) {
  if (!items.length) return null;
  return (
    <div>
      <p className="mb-1 font-medium">{title}</p>
      <ul className="space-y-1">
        {items.map((item) => {
          const master = masters.find((row) => row.id === item.materialId);
          return (
            <li key={item.materialId} className="flex justify-between gap-4">
              <span className="min-w-0 wrap-break-word">{[master?.code ?? item.materialCode, master?.name ?? item.materialName].filter(Boolean).join(" · ") || "—"}</span>
              <span className="shrink-0 tabular-nums">{number(item.quantity)} {item.unit}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Lists every active BOM version, with its materials, so the right version can be checked before it is chosen. */
export function OrderFormulaPicker({ options, masters, selectedId, loading, error, onSelect, onClose }: {
  options: FormulaOption[];
  masters: BOMState["masters"];
  selectedId: string;
  loading: boolean;
  error: string;
  onSelect: (formula: Formula) => void;
  onClose: () => void;
}) {
  const [search, setSearch] = useState("");
  const [openId, setOpenId] = useState("");
  const words = search.trim().toLowerCase();
  const rows = options
    .filter(({ row, product }) => `${row.code} ${row.name} ${row.version} ${product.code} ${product.name} ${product.usageType}`.toLowerCase().includes(words))
    .sort((a, b) => a.product.code.localeCompare(b.product.code, "th")
      || Number(b.product.defaultFormulaId === b.row.id) - Number(a.product.defaultFormulaId === a.row.id)
      || b.row.version.localeCompare(a.row.version, "th", { numeric: true }));
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[85vh] gap-0 overflow-y-auto rounded-xl bg-card p-0 sm:max-w-6xl [&>button]:text-white [&>button]:opacity-100">
        <DialogHeader className="rounded-t-xl bg-[#173b63] px-5 py-4 text-left text-white">
          <DialogTitle className="text-base font-semibold text-white">เลือกสูตรจาก BOM</DialogTitle>
          <DialogDescription className="text-white/80">เลือกสูตรและเวอร์ชัน ระบบจะดึงวัตถุดิบและบรรจุภัณฑ์ของเวอร์ชันนั้นมาทั้งหมด</DialogDescription>
        </DialogHeader>
        <div className="space-y-4 p-5">
          <Input value={search} onChange={(event) => setSearch(event.target.value)} aria-label="ค้นหาสูตร" placeholder="ค้นหาด้วยรหัสสินค้า ชื่อสินค้า รหัสสูตร หรือเวอร์ชัน" className="h-9 rounded-lg" />
          <div className="overflow-hidden rounded-lg border">
            <Table className="min-w-225 text-foreground">
              <TableHeader>
                <TableRow className="border-0 bg-[#173b63] hover:bg-[#173b63]">
                  {titles.map((title) => <TableHead key={title} className="h-11 whitespace-nowrap px-4 py-3 font-semibold text-white">{title}</TableHead>)}
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map(({ row, product }) => {
                  const open = openId === row.id;
                  return (
                    <Fragment key={row.id}>
                      <TableRow className="border-border/60 hover:bg-muted/40">
                        <TableCell className="px-4 py-3">{product.code}</TableCell>
                        <TableCell className="whitespace-normal px-4 py-3">{product.name}</TableCell>
                        <TableCell className="whitespace-normal px-4 py-3">{row.code}<span className="block text-xs text-muted-foreground">{row.name}</span></TableCell>
                        <TableCell className="px-4 py-3">{row.version}{product.defaultFormulaId === row.id && <Badge variant="secondary" className="ml-2">ค่าเริ่มต้น</Badge>}</TableCell>
                        <TableCell className="px-4 py-3 tabular-nums">{number(row.batchSize)} {row.unit}</TableCell>
                        <TableCell className="px-4 py-3">
                          <Button type="button" variant="ghost" size="sm" aria-expanded={open} aria-label={`ดูรายการย่อย ${row.code} เวอร์ชัน ${row.version}`} onClick={() => setOpenId(open ? "" : row.id)}>
                            {open ? <ChevronDown className="size-4" aria-hidden="true" /> : <ChevronRight className="size-4" aria-hidden="true" />}
                            {row.ingredients.length + row.packaging.length} รายการ
                          </Button>
                        </TableCell>
                        <TableCell className="px-4 py-3">
                          <Button type="button" className="factory-itech-button-outline" size="sm" variant="outline" aria-label={`เลือกสูตร ${row.code} เวอร์ชัน ${row.version}`} onClick={() => onSelect(row)}>
                            {selectedId === row.id ? "เลือกอยู่" : "เลือกสูตร"}
                          </Button>
                        </TableCell>
                      </TableRow>
                      {open && (
                        <TableRow className="bg-muted/30 hover:bg-muted/30">
                          <TableCell colSpan={titles.length} className="whitespace-normal px-4 py-3">
                            <div className="grid gap-6 md:grid-cols-2">
                              <Items title="วัตถุดิบ" items={row.ingredients} masters={masters} />
                              <Items title="บรรจุภัณฑ์" items={row.packaging} masters={masters} />
                            </div>
                          </TableCell>
                        </TableRow>
                      )}
                    </Fragment>
                  );
                })}
                {(!rows.length || error) && (
                  <TableRow><TableCell colSpan={titles.length} className="h-28 text-center text-muted-foreground">
                    {error || (loading ? "กำลังโหลดสูตร…" : options.length ? "ไม่พบสูตรที่ค้นหา" : "ยังไม่มีสูตร BOM ที่เปิดใช้งาน")}
                  </TableCell></TableRow>
                )}
              </TableBody>
            </Table>
          </div>
        </div>
        <DialogFooter className="border-t px-5 py-4">
          <DialogClose asChild><Button type="button" className="factory-itech-button-outline" variant="outline">ปิด</Button></DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

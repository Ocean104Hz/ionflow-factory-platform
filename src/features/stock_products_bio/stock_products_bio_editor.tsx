"use client";

import { useId, useState } from "react";
import { Button } from "@/src/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/src/components/ui/dialog";
import { Input } from "@/src/components/ui/input";
import { Label } from "@/src/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/src/components/ui/select";
import { useSettingsPostgres } from "@/src/components/factory/use-settings-postgres";
import { formatThaiSourceDate } from "@/src/lib/date/thai-month";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/src/components/ui/table";
import { dayLabel, daysInPeriod, validPeriod, visibleDays, DAILY_FIELDS, ITEM_FIELDS, SO_FIELDS, SO_LABELS, STOCK_LABELS, SUMMARY_FIELDS, type PreviewRow, type SourceCell } from "./stock_products_bio_domain";
import { recalcStockRow } from "./stock_products_bio_totals";
import { editCell, rowLabel, validDraftRow } from "./stock_products_bio_draft";
import { rowCells } from "./stock_products_bio_client";
export type BioEditorMode = "create" | "edit" | "daily" | "count";
export type BioEditorState = { row: PreviewRow; mode: BioEditorMode; day?: number; returnToDetail?: boolean };
function Field({ label, cell, onChange, date = false, auto = false, amount = false }: { label: string; cell: SourceCell; onChange: (value: SourceCell) => void; date?: boolean; auto?: boolean; amount?: boolean }) {
  const id = useId();
  const [dateText, setDateText] = useState(() => date ? formatThaiSourceDate(cell.text) : "");
  return <div className="min-w-0 space-y-2"><Label htmlFor={id}>{label}</Label><Input id={id} readOnly={auto} className={auto ? "bg-muted/40" : undefined} placeholder={auto ? "-" : amount ? "-" : undefined} value={date ? dateText : auto && /^[-+]?0+(\.0+)?$/.test(cell.text.trim()) ? "" : cell.text} maxLength={32767} onChange={event => { const value = event.currentTarget.value; if (date) setDateText(value); onChange(editCell(cell, value)); }} />{cell.formula && <p className="break-all text-xs text-muted-foreground">สูตรเดิม: ={cell.formula} (แก้ไขค่าจะเปลี่ยนเป็นค่าที่กรอก)</p>}</div>;
}
// หน่วย comes from the settings master (หน่วยนับ). A value that is not in the list yet stays selectable.
function UnitField({ label, cell, units, loading, onChange }: { label: string; cell: SourceCell; units: readonly string[]; loading: boolean; onChange: (value: SourceCell) => void }) {
  const id = useId();
  const current = cell.text.trim();
  const options = current && !units.includes(current) ? [current, ...units] : units;
  return <div className="min-w-0 space-y-2"><Label htmlFor={id}>{label}</Label>
    <Select value={current} disabled={loading && options.length === 0} onValueChange={value => onChange(editCell(cell, value === "__clear_unit__" ? "" : value))}>
      <SelectTrigger id={id} className="w-full min-w-0 bg-surface"><SelectValue placeholder={loading ? "กำลังโหลด..." : "เลือกหน่วย"} /></SelectTrigger>
      <SelectContent><SelectItem value="__clear_unit__">เลือกหน่วย</SelectItem>{options.map(name => <SelectItem key={name} value={name}>{name}</SelectItem>)}</SelectContent>
    </Select>
    {cell.formula && <p className="break-all text-xs text-muted-foreground">สูตรเดิม: ={cell.formula} (แก้ไขค่าจะเปลี่ยนเป็นค่าที่กรอก)</p>}</div>;
}
export function BioEditor({ state, period, onSave, onClose }: { state: BioEditorState; period: string; onSave: (row: PreviewRow) => void; onClose: () => void }) {
  const { state: settings, loading: unitsLoading } = useSettingsPostgres();
  const unitNames = [...new Set(settings.rows.filter(entry => entry.kind === "units" && entry.active).map(entry => entry.name.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, "th"));
  const [row, setRowRaw] = useState(state.row);
  // Stock rows recalculate คงเหลือ / ผลต่าง / daily totals on every edit.
  const setRow: typeof setRowRaw = update => setRowRaw(previous => { const next = typeof update === "function" ? update(previous) : update; return next.kind === "stock" ? recalcStockRow(next, previous.kind === "stock" ? previous : undefined) : next; });
  const [error, setError] = useState("");
  const [discard, setDiscard] = useState(false);
  const dirty = JSON.stringify(row) !== JSON.stringify(state.row);
  const mode = state.mode;
  const day = state.day;
  const title = mode === "create" ? (row.kind === "stock" ? "เพิ่มสินค้าใหม่" : "เพิ่มรายการ SO") : mode === "daily" ? "บันทึกรับ-จ่ายสินค้ารายวัน" : mode === "count" ? "บันทึกตรวจนับสินค้า" : row.kind === "stock" ? "แก้ไขข้อมูลสินค้า" : "แก้ไขรายการ SO";
  function close() { if (dirty) setDiscard(true); else onClose(); }
  return <Dialog open onOpenChange={open => { if (!open) close(); }}><DialogContent className="factory-itech-theme" variant="preview"><DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>งวด {period} · บันทึกลงฉบับร่างก่อน ไม่คำนวณยอดสรุปหรือผลต่างอัตโนมัติ</DialogDescription></DialogHeader>
    <form className="flex min-h-0 flex-1 flex-col gap-4" onSubmit={event => { event.preventDefault(); if (!validDraftRow(row)) { setError(mode === "create" && state.row.kind === "stock" ? "กรุณาระบุรายละเอียด (ชื่อสินค้า)" : "กรุณาตรวจลำดับ/ชื่อสินค้า หรือเลข SO/รายละเอียด และเซลล์ที่มีข้อผิดพลาด"); return; } onSave(row); }}>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto pr-1">
        {row.kind === "stock" && (mode === "create" || mode === "edit") && <><section className="space-y-3 rounded-lg border p-3"><p className="text-sm font-semibold">ข้อมูลสินค้า{mode === "create" && <span className="ml-2 font-normal text-muted-foreground">· ลำดับ {row.item.no.text} (อัตโนมัติ)</span>}</p><div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{ITEM_FIELDS.map((key, i) => mode === "create" && key === "no" ? null : key === "unit" ? <UnitField key={key} label={STOCK_LABELS[i]} cell={row.item[key]} units={unitNames} loading={unitsLoading} onChange={value => setRow(previous => previous.kind === "stock" ? { ...previous, item: { ...previous.item, [key]: value } } : previous)} /> : <Field key={key} label={STOCK_LABELS[i]} cell={row.item[key]} onChange={value => setRow(previous => previous.kind === "stock" ? { ...previous, item: { ...previous.item, [key]: value } } : previous)} />)}</div></section><section className="space-y-3 rounded-lg border p-3"><p className="text-sm font-semibold">ยอดสรุปตาม Excel</p><div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{SUMMARY_FIELDS.map((key, i) => <Field key={key} amount auto={key === "remaining_quantity" || key === "count_difference"} label={STOCK_LABELS[i + 5]} cell={row.summary[key]} onChange={value => setRow(previous => previous.kind === "stock" ? { ...previous, summary: { ...previous.summary, [key]: value } } : previous)} />)}<Field label="หมายเหตุ" cell={row.remark} onChange={value => setRow(previous => previous.kind === "stock" ? { ...previous, remark: value } : previous)} /></div></section></>}
        {row.kind === "stock" && mode === "daily" && <section className="space-y-3 rounded-lg border p-3"><p className="text-sm font-semibold">{rowLabel(row)} · วันที่ {day}</p><div className="grid gap-3 sm:grid-cols-2">{row.daily.filter(entry => entry.day === day).flatMap(entry => DAILY_FIELDS.map((key, i) => <Field key={key} amount label={STOCK_LABELS[i + 6]} cell={entry.values[key]} onChange={value => setRow(previous => previous.kind === "stock" ? { ...previous, daily: previous.daily.map(d => d.day === day ? { ...d, values: { ...d.values, [key]: value } } : d) } : previous)} />))}</div></section>}
        {row.kind === "stock" && mode === "count" && <section className="space-y-3 rounded-lg border p-3"><p className="text-sm font-semibold">{rowLabel(row)} · คงเหลือ {row.summary.remaining_quantity.text || "-"}</p><div className="grid gap-3 sm:grid-cols-2">{(["physical_count", "count_difference"] as const).map((key, i) => <Field key={key} amount auto={key === "count_difference"} label={STOCK_LABELS[14 + i]} cell={row.summary[key]} onChange={value => setRow(previous => previous.kind === "stock" ? { ...previous, summary: { ...previous.summary, [key]: value } } : previous)} />)}</div></section>}
        {row.kind === "so" && <section className="grid gap-3 rounded-lg border p-3 sm:grid-cols-2 xl:grid-cols-3">{SO_FIELDS.map((key, i) => <Field key={key} label={SO_LABELS[i]} cell={row.values[key]} date={key === "date_raw"} onChange={value => setRow(previous => previous.kind === "so" ? { ...previous, values: { ...previous.values, [key]: value } } : previous)} />)}</section>}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {discard && <div role="alert" className="space-y-2 rounded-lg border p-3"><p>ยกเลิกการแก้ไขในฟอร์มนี้หรือไม่?</p><div className="flex flex-wrap gap-2"><Button type="button" variant="outline" onClick={() => setDiscard(false)}>แก้ไขต่อ</Button><Button type="button" variant="destructive" onClick={onClose}>ทิ้งการแก้ไข</Button></div></div>}
      </div><DialogFooter><Button type="button" variant="outline" onClick={close}>ยกเลิก</Button><Button type="submit" disabled={discard}>{mode === "create" ? "เพิ่มลงฉบับร่าง" : "บันทึกลงฉบับร่าง"}</Button></DialogFooter>
    </form></DialogContent></Dialog>;
}
// period is the display label; periodKey is the YYYY-MM the rows belong to (drives the real calendar).
export function BioDetail({ row, period, periodKey, readOnly, onEdit, onClose }: { row: PreviewRow; period: string; periodKey: string; readOnly: boolean; onEdit: (mode: BioEditorMode, day?: number) => void; onClose: () => void }) {
  const labels = row.kind === "stock" ? STOCK_LABELS : SO_LABELS;
  const cells = rowCells(row);
  return <Dialog open onOpenChange={open => { if (!open) onClose(); }}><DialogContent className="factory-itech-theme" variant="preview"><DialogHeader><DialogTitle>{row.kind === "stock" ? "รายละเอียดสินค้า BIO" : "รายละเอียดรายการ SO"}</DialogTitle><DialogDescription>{rowLabel(row)} · {period} · {row.origin === "manual" ? "เพิ่มเอง" : `แถว Excel ${row.source_row}`}</DialogDescription></DialogHeader>
    <div className="min-h-0 flex-1 space-y-4 overflow-y-auto pr-1"><section className="space-y-3 rounded-lg border p-3"><div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm font-semibold">ข้อมูลและยอดสรุป</p><div className="flex gap-2">{!readOnly && <><Button type="button" size="sm" variant="outline" onClick={() => onEdit("edit")}>แก้ไขข้อมูล</Button></>}</div></div><div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">{labels.map((label, i) => <div key={label} className="min-w-0 rounded-lg border p-2"><p className="text-xs text-muted-foreground">{label}</p><p className="break-words text-sm" title={cells[i].formula}>{cells[i].error ?? ((row.kind === "so" && i === 0 ? formatThaiSourceDate(cells[i].text) : cells[i].text) || "-")}</p></div>)}</div></section>
    {row.kind === "stock" && <section className="space-y-2 rounded-lg border p-3"><p className="text-sm font-semibold">รายการรับ-จ่ายรายวัน</p><p className="text-xs text-muted-foreground">แสดงตามวันที่จริงของเดือน {validPeriod(periodKey) ? `(${daysInPeriod(periodKey)} วัน) ` : ""}ยอดสรุปและคงเหลือคำนวณอัตโนมัติ</p><Table className="min-w-200 text-xs"><TableHeader><TableRow><TableHead>วันที่</TableHead>{DAILY_FIELDS.map((key, i) => <TableHead key={key} className="text-right">{STOCK_LABELS[i + 6]}</TableHead>)}{!readOnly && <TableHead>จัดการ</TableHead>}</TableRow></TableHeader><TableBody>{(validPeriod(periodKey) ? visibleDays(periodKey, row.daily) : row.daily).map(entry => <TableRow key={entry.day}><TableCell className="whitespace-nowrap">{validPeriod(periodKey) ? dayLabel(periodKey, entry.day) : entry.day}</TableCell>{DAILY_FIELDS.map(key => <TableCell key={key} className="text-right tabular-nums">{entry.values[key].error ?? (entry.values[key].text || "-")}</TableCell>)}{!readOnly && <TableCell><Button type="button" size="sm" variant="outline" onClick={() => onEdit("daily", entry.day)}>บันทึกรับ-จ่าย</Button></TableCell>}</TableRow>)}</TableBody></Table></section>}
    </div><DialogFooter><Button type="button" variant="outline" onClick={onClose}>ปิด</Button></DialogFooter></DialogContent></Dialog>;
}

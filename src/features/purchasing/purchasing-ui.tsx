"use client";

import { useId, useState, type ReactNode } from "react";
import { Search } from "lucide-react";
import { Button } from "@/src/components/ui/button";
import { Checkbox } from "@/src/components/ui/checkbox";
import { Input } from "@/src/components/ui/input";
import { Label } from "@/src/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/src/components/ui/dialog";
import { Pagination } from "@/src/components/factory/patterns";
import { filterPurchasingRows, type PurchasingLookupRow } from "./purchasing-search";

// Scoped to purchasing forms. Reuses Nan tokens and does not change global UI.
export const purchasingHeaderClass = "grid min-w-0 items-start gap-x-8 gap-y-4 xl:grid-cols-2 [&_label]:leading-5 md:[&>div]:grid md:[&>div]:grid-cols-[140px_minmax(0,1fr)] md:[&>div]:items-start md:[&>div>label]:pt-2 md:[&>div>p]:col-start-2";
export const purchasingDialogHeaderClass = "shrink-0 rounded-lg bg-primary px-4 py-3 pr-12 text-primary-foreground [&_[data-slot=dialog-description]]:text-primary-foreground/90";

export function PurchasingSearchButton({ label, onClick, disabled }: { label: string; onClick: () => void; disabled?: boolean }) {
  return <Button type="button" variant="outline" className="h-9 shrink-0 gap-1.5" disabled={disabled} onClick={onClick} aria-label={label} title={label}><Search className="size-4" aria-hidden="true" /><span className="sr-only">{label}</span></Button>;
}

export function PurchasingLookupField({ id, value, placeholder, onClick, disabled, invalid }: {
  id: string; value: string; placeholder: string; onClick: () => void; disabled?: boolean; invalid?: boolean;
}) {
  return <Button id={id} type="button" variant="outline" aria-haspopup="dialog" aria-invalid={invalid} disabled={disabled}
    onClick={onClick} title={value || placeholder} className="h-9 w-full min-w-0 justify-between gap-2 border-input bg-transparent px-3 font-normal">
    <span className={`min-w-0 flex-1 truncate text-left ${value ? "text-foreground" : "text-muted-foreground"}`}>{value || placeholder}</span>
    <span className="flex shrink-0 items-center border-l border-input pl-3 text-muted-foreground"><Search className="size-4" aria-hidden="true" /></span>
  </Button>;
}

/** Ticking several rows. Ticks survive searching and paging; the first ticked row comes first. */
export type PurchasingMultiplePick<T> = {
  max: number;
  initialIds?: readonly string[];
  onConfirm: (rows: T[]) => void;
};

export function PurchasingPickerDialog<T extends PurchasingLookupRow>({
  title,
  description,
  rows,
  onSelect,
  onClose,
  onClear,
  loading = false,
  error = "",
  selectedId,
  extraControls,
  hideCloseButton = false,
  clearLabel = "ล้างค่าที่เลือก",
  multiple,
}: {
  title: string;
  description?: string;
  rows: readonly T[];
  onClose: () => void;
  onClear?: () => void;
  loading?: boolean;
  error?: string;
  selectedId?: string;
  extraControls?: ReactNode;
  hideCloseButton?: boolean;
  clearLabel?: string;
} & (
  | { onSelect: (row: T) => void; multiple?: undefined }
  | { onSelect?: undefined; multiple: PurchasingMultiplePick<T> }
)) {
  const id = useId();
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [ticked, setTicked] = useState<readonly string[]>(multiple?.initialIds ?? []);
  const picked = multiple ? ticked.flatMap(id => rows.find(row => row.id === id) ?? []) : [];
  const full = multiple !== undefined && picked.length >= multiple.max;
  const toggle = (row: T) => setTicked(
    picked.some(item => item.id === row.id)
      ? picked.filter(item => item.id !== row.id).map(item => item.id)
      : full ? ticked : [...picked.map(item => item.id), row.id],
  );
  const pageSize = 20;
  const filtered = filterPurchasingRows(rows, query);
  const currentPage = Math.min(page, Math.max(1, Math.ceil(filtered.length / pageSize)));
  const showDetail = rows.some(row => Boolean(row.detail));

  return <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
    <DialogContent {...(description ? {} : { "aria-describedby": undefined })} className="factory-itech-theme flex max-h-[90dvh] w-[min(96vw,1000px)] max-w-none flex-col overflow-hidden rounded-2xl sm:max-w-none">
      <DialogHeader className="shrink-0 pr-8"><DialogTitle>{title}</DialogTitle>{description && <DialogDescription>{description}</DialogDescription>}</DialogHeader>
      {extraControls}
      <div className="grid shrink-0 gap-2"><Label htmlFor={id}>ค้นหารหัส / ชื่อ</Label><div className="flex items-center gap-2"><Input id={id} value={query} onChange={event => { setQuery(event.target.value); setPage(1); }} placeholder="พิมพ์รหัส ชื่อ หรือข้อมูลอ้างอิง" /><Button type="button" variant="outline" disabled={!query} onClick={() => { setQuery(""); setPage(1); }}>ล้างคำค้น</Button></div></div>
      {error ? <p role="alert" className="text-sm text-danger">{error}</p> : loading ? <p role="status" className="text-sm">กำลังโหลดข้อมูลหลัก…</p> : <div className="min-h-0 min-w-0 flex-1 overflow-auto rounded-xl border">
        <table className="w-full min-w-120 border-collapse text-sm"><thead className="sticky top-0 bg-muted"><tr className="border-b">{multiple && <th scope="col" className="w-16 px-4 py-3 text-center">เลือก</th>}<th scope="col" className="px-4 py-3 text-left">รหัส</th><th scope="col" className="px-4 py-3 text-left">ชื่อ</th>{showDetail && <th scope="col" className="px-4 py-3 text-left">รายละเอียด</th>}{!multiple && <th scope="col" className="w-28 px-4 py-3 text-center">เลือก</th>}</tr></thead><tbody>
          {filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize).map(row => <tr key={row.id} data-state={picked.includes(row) ? "selected" : undefined} onClick={multiple ? () => toggle(row) : undefined} className={`border-b last:border-b-0 hover:bg-muted/30 ${multiple ? "cursor-pointer data-[state=selected]:bg-muted" : ""}`}>{multiple && <td className="px-4 py-3 text-center"><Checkbox className="rounded-[4px] align-middle" aria-label={`เลือก ${row.code} ${row.name}`} checked={picked.includes(row)} disabled={full && !picked.includes(row)} onClick={event => event.stopPropagation()} onCheckedChange={() => toggle(row)} /></td>}<td className="px-4 py-3 font-medium">{row.code}</td><td className="px-4 py-3 wrap-break-word">{row.name}</td>{showDetail && <td className="px-4 py-3 text-muted-foreground">{row.detail || "—"}</td>}{!multiple && <td className="px-4 py-3 text-center"><Button type="button" size="sm" variant={row.id === selectedId ? "outline" : "default"} onClick={() => onSelect?.(row)} aria-label={`เลือก ${row.code} ${row.name}`}>{row.id === selectedId ? "เลือกอยู่" : "เลือก"}</Button></td>}</tr>)}
          {!filtered.length && <tr><td colSpan={showDetail ? 4 : 3} className="px-4 py-10 text-center text-muted-foreground">{rows.length ? "ไม่พบข้อมูลที่ค้นหา" : "ยังไม่มีข้อมูลที่เลือกได้"}</td></tr>}
        </tbody></table>
      </div>}
      {!loading && !error && <Pagination page={currentPage} pageSize={pageSize} total={filtered.length} onChange={setPage} />}

      {(onClear || !hideCloseButton || multiple) && (
        <DialogFooter className="shrink-0 items-center border-t pt-3">
          {multiple && (
            <p role="status" className="text-sm text-muted-foreground sm:mr-auto">
              เลือกแล้ว {picked.length} จากที่เลือกได้ {multiple.max} รายการ
            </p>
          )}
          {onClear && (
            <Button type="button" variant="outline" onClick={onClear}>
              {clearLabel}
            </Button>
          )}
          {!hideCloseButton && (
            <Button type="button" variant="outline" onClick={onClose}>
              ปิด
            </Button>
          )}
          {multiple && (
            <Button type="button" disabled={!picked.length} onClick={() => multiple.onConfirm(picked)}>
              ใส่รายการที่เลือก
            </Button>
          )}
        </DialogFooter>
      )}

    </DialogContent>
  </Dialog>;
}

export function PurchasingLineTable({ label, columns, minWidth, children }: { label: string; columns: readonly { label: string; width?: number }[]; minWidth: number; children: ReactNode }) {
  return <div className="min-w-0 overflow-hidden rounded-xl border bg-background"><div className="max-h-[48vh] min-w-0 overflow-auto overscroll-contain" role="region" aria-label={label} tabIndex={0}>
    <table className="w-full table-fixed border-collapse text-sm" style={{ minWidth }}><colgroup>{columns.map((column, index) => <col key={index} style={column.width ? { width: column.width } : undefined} />)}</colgroup><thead className="sticky top-0 z-10 bg-muted"><tr className="border-b">{columns.map((column, index) => <th scope="col" key={index} className="px-3 py-3 text-left font-semibold whitespace-nowrap">{column.label}</th>)}</tr></thead><tbody>{children}</tbody></table>
  </div></div>;
}

export function PurchasingCell({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <td className={`min-w-0 border-b px-2 py-2 align-top [&_label]:sr-only ${className}`}>{children}</td>;
}
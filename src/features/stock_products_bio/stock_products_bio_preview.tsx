"use client";
import { businessFetch } from "@/src/lib/factory-path";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Boxes, CalendarDays, FileSpreadsheet, Search, Plus, RefreshCw, RotateCcw, Save, Eye, Pencil, ClipboardCheck, Trash2 } from "lucide-react";
import { RowActionItem, RowActionMenu } from "@/src/components/factory/row-action-menu";
import { PageHeader } from "@/src/components/factory/patterns";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/src/components/ui/select";
import { Badge } from "@/src/components/ui/badge";
import { Button } from "@/src/components/ui/button";
import { Checkbox } from "@/src/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/src/components/ui/dialog";
import { Input } from "@/src/components/ui/input";
import { Label } from "@/src/components/ui/label";
import { ThaiMonthInput } from "@/src/components/ui/thai-month-input";
import { formatThaiMonth, formatThaiSourceDate } from "@/src/lib/date/thai-month";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/src/components/ui/table";
import {
  DAILY_FIELDS, ITEM_FIELDS, dayLabel, daysInPeriod, visibleDays, SUMMARY_FIELDS, SO_LABELS, STOCK_LABELS, STOCK_SHEET,
  rowIdentity, validPeriod, type PreviewRow, type SourceCell, type StockRow,
} from "./stock_products_bio_domain";
import {
  DRAFT_ENDPOINT, errorCode, fetchBioReport, parseImportPreview, parseImportResult, rowCells, selectablePreviewRows, stockPreviewIssues, updateSelection, visibleRows,
  type ImportPreview,
} from "./stock_products_bio_client";

import { BioDetail, BioEditor, type BioEditorMode, type BioEditorState } from "./stock_products_bio_editor";
import { BioPageSizeSelect, BioViewToggle, BioYearSummary, DEFAULT_PAGE_SIZE, pageSizeNumber } from "./stock_products_bio_year_summary";
import { buildDraftChanges, newDraftRow, putDraftRow, rowLabel } from "./stock_products_bio_draft";

import { calculateStockTotals, compareStockTotals, formatStockTotal, isStockTotalRow, sourceStockTotals, type StockTotals } from "./stock_products_bio_totals";

type TotalLine = { label: string; totals: StockTotals };
const ENDPOINT = "/api/stock/products-bio";
const DAILY_LABELS = STOCK_LABELS.slice(6, 13);
const ERROR_MESSAGES: Record<string, string> = {
  BIO_DRAFT_STALE: "ข้อมูลถูกแก้ไขจากที่อื่น กรุณาโหลดข้อมูลใหม่ก่อนบันทึก",
  BIO_DRAFT_UNAVAILABLE: "ไม่สามารถยืนยันผลบันทึกได้ กรุณาโหลดข้อมูลใหม่ก่อนทำรายการต่อ",
  BIO_INVALID_DRAFT_ROW: "กรุณาตรวจข้อมูลสินค้า/รายการ SO",
  INVALID_PERIOD: "กรุณาเลือกปีและเดือนให้ถูกต้อง",
  BIO_REPORT_PERIOD_MISMATCH: "งวดที่เลือกไม่ตรงกับวันที่รายงานใน Excel",
  BIO_REPORT_PERIOD_UNVERIFIED: "ไม่สามารถยืนยันงวดจากหัวรายงาน Excel ได้",
  XLSX_REQUIRED: "กรุณาเลือกไฟล์ .xls หรือ .xlsx ที่มีขนาดไม่เกิน 4 MiB",
  BIO_XLS_SIGNATURE_INVALID: "ไฟล์ .xls ไม่ใช่ Excel 97-2003 ที่รองรับ",
  SHEET_LAYOUT_MISMATCH: "ชื่อหรือจำนวนชีตไม่ตรงกับไฟล์ BIO ทั้ง 17 ชีต",
  HEADER_MISMATCH: "หัวตารางไม่ตรงกับรูปแบบ BIO กรุณาตรวจสอบต้นฉบับ",
  SHEET_SIZE_UNSUPPORTED: "มีข้อมูลอยู่นอกช่วงแถวหรือคอลัมน์ที่รองรับ",
  BIO_PREVIEW_FAILED_XLSX_OR_LAYOUT: "ไม่สามารถอ่านไฟล์ได้ กรุณาตรวจชื่อชีต หัวตาราง และรูปแบบไฟล์",
  BIO_PERIOD_EXISTS_NO_REPLACE: "งวดนี้มีข้อมูลแล้ว ยังไม่รองรับการนำเข้าซ้ำหรือแทนที่",
  BIO_CONFIRM_OR_PREVIEW_MISMATCH: "ไฟล์หรืองวดเปลี่ยนไป กรุณาตรวจ Preview ใหม่",
  ACCESS_DENIED: "บัญชีนี้ไม่มีสิทธิ์ใช้งาน Stock BIO",
  INVALID_CREDENTIALS: "กรุณาเข้าสู่ระบบอีกครั้ง",
  BIO_READ_RESPONSE_INVALID: "ข้อมูลที่ได้รับไม่ตรงกับขอบเขต BIO",
  BIO_PREVIEW_RESPONSE_INVALID: "ผล Preview ไม่ตรงกับรูปแบบที่กำหนด",
  BIO_IMPORT_UNAVAILABLE: "ไม่สามารถยืนยันผลการนำเข้าได้ กรุณากลับรายการและโหลดข้อมูลก่อนตรวจ Preview ใหม่",
  BIO_CONFIRM_RESPONSE_INVALID: "ไม่สามารถยืนยันผลบันทึกได้ กรุณาโหลดข้อมูลจาก DB ก่อนดำเนินการต่อ",
  BIO_STOCK_TOTAL_ROW: "แถวสรุปยอดจาก Excel ไม่ใช่รายการสินค้า",
  STOCK_ROW_REVIEW_REQUIRED: "ต้องตรวจสอบลำดับหรือรายละเอียดสินค้า",
  SO_ROW_REVIEW_REQUIRED: "ต้องตรวจสอบเลข SO หรือรายละเอียดรายการ",
  SOURCE_CELL_REVIEW_REQUIRED: "มีเซลล์ผิดพลาดหรือสูตรไม่มีผลลัพธ์ที่บันทึกไว้",
  INVALID_SOURCE_ROW: "แถวต้นฉบับไม่อยู่ในช่วงข้อมูล",
};
function message(error: unknown): string {
  const code = error instanceof Error ? error.message : "BIO_REQUEST_FAILED";
  return ERROR_MESSAGES[code] ?? `ดำเนินการไม่สำเร็จ (${code}) กรุณาตรวจสอบข้อมูลและสิทธิ์`;
}
function csrf(): string {
  const prefix = "ionflow_factory_csrf=";
  const cookie = document.cookie.split(";").map(v => v.trim()).find(v => v.startsWith(prefix));
  if (!cookie) throw new Error("ACCESS_DENIED");
  return decodeURIComponent(cookie.slice(prefix.length));
}
async function request(form: FormData): Promise<unknown> {
  const response = await businessFetch(ENDPOINT, {
    method: "POST", credentials: "same-origin", cache: "no-store", body: form,
    headers: { "x-csrf-token": csrf() },
  });
  const result: unknown = await response.json();
  if (!response.ok) throw new Error(errorCode(result, "BIO_REQUEST_FAILED"));
  return result;
}
function BioFilterSelect({ label, value, options, disabled, onChange }: {
  label: string; value: string; options: readonly { value: string; label: string }[]; disabled: boolean; onChange: (value: string) => void;
}) {
  const id = useId();
  return <div className="grid min-w-0 gap-2">
    <Label htmlFor={id}>{label}</Label>
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger id={id} className="w-full bg-surface" disabled={disabled}><SelectValue /></SelectTrigger>
      <SelectContent className="factory-itech-theme">{options.map(option => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}</SelectContent>
    </Select>
  </div>;
}
function CellValue({ cell, date = false, amount = false }: { cell: SourceCell; date?: boolean; amount?: boolean }) {
  // Like the Excel sheet, an empty or zero amount shows "-" so filled cells stand out.
  const shown = amount && cell.error === undefined && (cell.text.trim() === "" || /^[-+]?0+(\.0+)?$/.test(cell.text.trim())) ? "-" : cell.text;
  return <span title={cell.formula ? `=${cell.formula}` : undefined} className={cell.error ? "text-danger" : undefined}>{cell.error ?? (date ? formatThaiSourceDate(cell.text) : shown)}</span>;
}
function BioTable({ rows, sheet, issues, selected, busy, selectionDisabled, onSelect, onDaily, onDetails, onEdit, onRemove, canEdit, totals }: {
  rows: readonly PreviewRow[]; sheet: string; issues?: ReadonlyMap<string, string | null>;
  selected: readonly string[]; busy: boolean; selectionDisabled: boolean; onSelect: (key: string, checked: boolean) => void;
  onDaily: (row: StockRow) => void;
  onDetails: (row: PreviewRow) => void; onEdit: (row: PreviewRow, mode: BioEditorMode) => void; onRemove: (row: PreviewRow) => void; canEdit: boolean; totals: readonly TotalLine[];
}) {
  const isStock = sheet === STOCK_SHEET;
  const labels = isStock ? STOCK_LABELS : SO_LABELS;
  const columns = labels.length + (isStock ? 1 : 0) + (issues ? 3 : 1);
  const selection = new Set(selected);
  return (
    <Table className="min-w-275 text-xs" containerProps={{ className: "min-w-0 max-w-full border-t border-border", tabIndex: 0, role: "region", "aria-label": sheet }}>
      <TableHeader variant={issues ? "default" : "history"} className="bg-muted/40">
        <TableRow>
          {issues && <TableHead className="min-w-24">เลือก / แถว Excel</TableHead>}
          {labels.map((label, index) => <TableHead key={label} className={index === 3 ? "min-w-80" : (isStock ? index >= 5 && index < 16 : index === 4 || index >= 6) ? "min-w-24 text-right" : "min-w-24"}>{label}</TableHead>)}
          {isStock && <TableHead className="min-w-28">รับ-จ่ายรายวัน</TableHead>}
          {!issues && <TableHead className="min-w-48">จัดการ</TableHead>}
          {issues && <><TableHead className="min-w-48">คอลัมน์ต้นฉบับที่ยังไม่ Mapping</TableHead><TableHead className="min-w-48">สถานะการตรวจสอบ</TableHead></>}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.length === 0 && <TableRow><TableCell colSpan={columns} className="h-24 text-center text-muted-foreground">ไม่พบข้อมูลในชีตหรือคำค้นหาที่เลือก</TableCell></TableRow>}
        {rows.map(row => {
          const key = rowIdentity(row);
          const issue = issues?.get(key);
          return <TableRow key={key}>
            {issues && <TableCell><div className="flex items-center gap-2"><Checkbox aria-label={`เลือกแถว Excel ${row.source_row}`} checked={selection.has(key)} disabled={busy || selectionDisabled || issue !== null} onCheckedChange={value => onSelect(key, value === true)} />{row.source_row}</div></TableCell>}
            {rowCells(row).map((cell, index) => <TableCell key={index} className={index === 3 ? "max-w-96 whitespace-normal wrap-break-word font-medium" : (isStock ? index >= 5 && index < 16 : index === 4 || index >= 6) ? "text-right tabular-nums" : "whitespace-nowrap"}><CellValue cell={cell} date={row.kind === "so" && index === 0} amount={isStock && index >= 5 && index < 16} /></TableCell>)}
            {row.kind === "stock" && <TableCell><Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => onDaily(row)}>ดูรายวัน</Button></TableCell>}
            {!issues && <TableCell><RowActionMenu label={`จัดการ ${rowLabel(row)}`} readOnly={!canEdit}><RowActionItem disabled={busy} onClick={() => onDetails(row)}><Eye className="size-4" aria-hidden="true" />ดูรายละเอียด</RowActionItem><RowActionItem disabled={!canEdit || busy} onClick={() => onEdit(row, "edit")}><Pencil className="size-4" aria-hidden="true" />แก้ไข{row.kind === "stock" ? "สินค้า" : "รายการ SO"}</RowActionItem>{row.kind === "stock" && <RowActionItem disabled={!canEdit || busy} onClick={() => onEdit(row, "count")}><ClipboardCheck className="size-4" aria-hidden="true" />บันทึกตรวจนับ</RowActionItem>}<RowActionItem className="w-full justify-start text-destructive" disabled={!canEdit || busy} onClick={() => onRemove(row)}><Trash2 className="size-4" aria-hidden="true" />ลบ{row.kind === "stock" ? "สินค้า" : "รายการ SO"}</RowActionItem></RowActionMenu></TableCell>}
            {issues && <TableCell className="max-w-72 whitespace-normal">{row.unmapped.filter(entry => entry.cell.text !== "" || entry.cell.formula !== undefined || entry.cell.error !== undefined).map(entry => <div key={entry.column}>{String.fromCharCode(64 + entry.column)}: <CellValue cell={entry.cell} /></div>)}</TableCell>}
            {issues && <TableCell className="max-w-72 whitespace-normal">{issue === null ? <Badge variant="outline">พร้อมเลือก</Badge> : ERROR_MESSAGES[issue ?? ""] ?? issue ?? "ไม่พบสถานะ"}</TableCell>}
          </TableRow>;
        })}
      </TableBody>
      {isStock && totals.length > 0 && <TableFooter>
        {totals.map(line => <TableRow key={line.label}>
          <TableCell colSpan={ITEM_FIELDS.length + (issues ? 1 : 0)} className="font-semibold">{line.label}</TableCell>
          {SUMMARY_FIELDS.map(key => <TableCell key={key} className="text-right font-semibold tabular-nums">{formatStockTotal(line.totals[key])}</TableCell>)}
          <TableCell colSpan={columns - ITEM_FIELDS.length - SUMMARY_FIELDS.length - (issues ? 1 : 0)} />
        </TableRow>)}
      </TableFooter>}
    </Table>
  );
}

export function StockProductsBioPreview({ initialPeriod }: { initialPeriod: string }) {
  const periodId = useId();
  const fileId = useId();
  const searchId = useId();
  const active = useRef(true);
  // Capture the entry month once; a refresh of server props must not discard a draft.
  const entryPeriod = useRef(initialPeriod);
  const [period, setPeriod] = useState(initialPeriod);
  const [loadedPeriod, setLoadedPeriod] = useState("");
  // "year" is a read-only summary of the whole year; editing and importing stay in the monthly view.
  const [view, setView] = useState<"month" | "year">("month");
  const [stored, setStored] = useState<PreviewRow[]>([]);
  const [draft, setDraft] = useState<PreviewRow[]>([]);
  const [revision, setRevision] = useState("");
  const [detail, setDetail] = useState<PreviewRow | null>(null);
  const [editor, setEditor] = useState<BioEditorState | null>(null);
  const [removeRow, setRemoveRow] = useState<PreviewRow | null>(null);
  const [saveOpen, setSaveOpen] = useState(false);
  const [pending, setPending] = useState<{ kind: "reload" | "discard" | "period"; period?: string } | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [importPeriod, setImportPeriod] = useState("");
  const [createPeriodOpen, setCreatePeriodOpen] = useState(false);
  const [createPeriod, setCreatePeriod] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const sheet = STOCK_SHEET;
  const [bu, setBu] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSizeValue, setPageSizeValue] = useState(DEFAULT_PAGE_SIZE);
  const pageSize = pageSizeNumber(pageSizeValue);
  const [daily, setDaily] = useState<StockRow | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(true);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const changes = useMemo(() => buildDraftChanges(stored, draft), [stored, draft]);
  const dirty = changes.upsert.length + changes.remove.length > 0;
  // The daily dialog follows the period the rows were loaded for, not a period picked but not yet loaded.
  const dailyPeriod = validPeriod(loadedPeriod) ? loadedPeriod : period;
  const canEdit = Boolean(revision && loadedPeriod === period && validPeriod(period) && !importOpen);
  useEffect(() => { if (!dirty) return; const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; }; window.addEventListener("beforeunload", warn); return () => window.removeEventListener("beforeunload", warn); }, [dirty]);
  useEffect(() => {
    const targetPeriod = entryPeriod.current;
    const controller = new AbortController();
    active.current = true;
    void fetchBioReport(targetPeriod, controller.signal).then(({ data, revision: nextRevision }) => {
      if (controller.signal.aborted) return;
      setStored(data); setDraft(data); setRevision(nextRevision); setLoadedPeriod(targetPeriod); setPage(1);
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) setError(message(error));
    }).finally(() => {
      if (!controller.signal.aborted) { active.current = false; setBusy(false); }
    });
    return () => controller.abort();
  }, []);
  const sourceRows = useMemo(() => importOpen ? preview?.workbook.sheets.find(s => s.name === STOCK_SHEET)?.rows ?? [] : draft.filter(row => row.kind === "stock"), [importOpen, preview, draft]);
  const rows = useMemo(() => sourceRows.filter(row => !isStockTotalRow(row)), [sourceRows]);
  const issues = useMemo(() => stockPreviewIssues(preview), [preview]);
  const displayRows = useMemo(() => importOpen ? selectablePreviewRows(rows, issues) : rows, [importOpen, rows, issues]);
  const excludedCount = [...issues.values()].filter(issue => issue !== null).length;
  // Stock-sheet totals remain independent of UI filters for Excel reconciliation.
  const readyTotals = useMemo(() => calculateStockTotals(rows.filter(row => !importOpen || issues.get(rowIdentity(row)) === null)), [rows, importOpen, issues]);
  const chosenTotals = useMemo(() => {
    const chosen = new Set(selected);
    return calculateStockTotals(rows.filter(row => chosen.has(rowIdentity(row)) && issues.get(rowIdentity(row)) === null));
  }, [rows, selected, issues]);
  const excelFooters = useMemo(() => importOpen ? sourceRows.filter((row): row is StockRow => row.kind === "stock" && isStockTotalRow(row)) : [], [importOpen, sourceRows]);
  const excelTotals = useMemo(() => excelFooters.map(row => ({ label: `ยอดรวม Excel (แถว ${row.source_row})`, totals: sourceStockTotals(row) })), [excelFooters]);
  const comparison = excelTotals.length === 1 ? compareStockTotals(readyTotals, excelTotals[0].totals) : "unverified";
  const selectedComparison = excelTotals.length === 1 ? compareStockTotals(chosenTotals, excelTotals[0].totals) : "unverified";

  const buOptions = useMemo(() => {
    const values = new Set(displayRows.filter((r): r is StockRow => r.kind === "stock").map(r => r.item.group.text).filter(Boolean));
    return [{ value: "all", label: "ทุก BU" }, ...[...values].sort().map(value => ({ value: `bu:${value}`, label: value }))];
  }, [displayRows]);
  const filtered = useMemo(() => visibleRows(displayRows, sheet, search, bu), [displayRows, sheet, search, bu]);
  // Sum the same filtered dataset as the table, before pagination.
  const filteredTotals = useMemo(() => calculateStockTotals(filtered), [filtered]);
  const hasFilters = bu !== "" || search.trim() !== "";
  const totalLines: TotalLine[] = importOpen && preview ? [
    ...(hasFilters ? [{ label: "รวมตามตัวกรอง (ทุกหน้า)", totals: filteredTotals }] : []),
    { label: "รวมแถวที่พร้อมนำเข้า (ทั้งไฟล์)", totals: readyTotals },
    { label: "รวมแถวที่เลือก (ทั้งไฟล์)", totals: chosenTotals }, ...excelTotals,
  ] : !importOpen && loadedPeriod !== "" && loadedPeriod === period ? [{ label: hasFilters ? "รวมตามตัวกรอง" : "รวมทั้งหมด", totals: filteredTotals }] : [];
  const pageCount = Number.isFinite(pageSize) ? Math.max(1, Math.ceil(filtered.length / pageSize)) : 1;
  const visiblePage = Math.min(page, pageCount);
  const pageRows = Number.isFinite(pageSize) ? filtered.slice((visiblePage - 1) * pageSize, visiblePage * pageSize) : filtered; // "all" = one page
  const eligibleVisible = filtered.map(rowIdentity).filter(key => issues.get(key) === null);
  const selectedSet = new Set(selected);
  const allVisibleSelected = eligibleVisible.length > 0 && eligibleVisible.every(key => selectedSet.has(key));
  const stockCount = rows.filter(r => r.kind === "stock").length;
  const dailyCount = rows.reduce((n, row) => n + (row.kind === "stock" ? row.daily.filter(d => DAILY_FIELDS.some(k => d.values[k].text !== "" || d.values[k].formula !== undefined || d.values[k].error !== undefined)).length : 0), 0);
  const importAllowed = Boolean(preview?.import_available);
  function resetPreview() { setPreview(null); setSelected([]); setConfirmOpen(false); setPage(1); }
  function resetFilters() { setBu(""); setSearch(""); setPage(1); }
  function changePeriod(value: string) {
    if (dirty) { setPending({ kind: "period", period: value }); return; }
    applyPeriod(value);
  }
  function applyPeriod(value: string) {
    setPeriod(value); setLoadedPeriod(""); setStored([]); setDraft([]); setRevision(""); resetPreview(); resetFilters(); setError(""); setNotice("");
    if (validPeriod(value)) void run(async () => { await loadReport(value); });
  }
  function openImport() {
    if (dirty || active.current) return;
    setImportOpen(true); setImportPeriod(period); setFile(null); resetPreview(); resetFilters(); setError(""); setNotice("");
  }
  function closeImport() {
    setImportOpen(false); setFile(null); resetPreview(); resetFilters(); setError(""); setNotice("");
  }
  async function run(work: () => Promise<void>) {
    if (active.current) return;
    active.current = true; setBusy(true); setError(""); setNotice("");
    try { await work(); } catch (e) { setError(message(e)); }
    finally { active.current = false; setBusy(false); }
  }
  async function loadReport(targetPeriod: string) {
    const { data, revision: nextRevision } = await fetchBioReport(targetPeriod);
    setStored(data); setDraft(data); setRevision(nextRevision); setLoadedPeriod(targetPeriod); setPage(1); return data;
  }
  function read() {
    if (!validPeriod(period)) return;
    if (dirty) { setPending({ kind: "reload" }); return; }
    void run(async () => { await loadReport(period); });
  }
  function beginEdit(row: PreviewRow, mode: BioEditorMode, day?: number, returnToDetail = false) {
    if (!canEdit || active.current) return;
    setDetail(null); setEditor({ row, mode, day, returnToDetail });
  }
  function closeEditor() { if (editor?.returnToDetail) setDetail(editor.row); setEditor(null); }
  function commitEditor(row: PreviewRow) { setDraft(previous => putDraftRow(previous, row)); if (editor?.returnToDetail) setDetail(row); setEditor(null); setNotice("แก้ไขฉบับร่างแล้ว กรุณากดบันทึกข้อมูล"); }
  function addRow() {
    if (canEdit) setEditor({ row: newDraftRow(STOCK_SHEET, [...stored, ...draft]), mode: "create" });
    else if (!dirty && !busy) { setCreatePeriod(period); setCreatePeriodOpen(true); }
  }
  function loadCreatePeriod() {
    if (!validPeriod(createPeriod)) return;
    void run(async () => {
      const data = await loadReport(createPeriod);
      setPeriod(createPeriod); setCreatePeriodOpen(false);
      setEditor({ row: newDraftRow(STOCK_SHEET, data), mode: "create" });
    });
  }
  function acceptPending() {
    const action = pending; setPending(null); if (!action) return;
    if (action.kind === "period" && action.period !== undefined) applyPeriod(action.period);
    else if (action.kind === "reload") void run(async () => { await loadReport(period); });
    else { setDraft(stored); setNotice("ยกเลิกการแก้ไขแล้ว"); }
  }
  function persistDraft() {
    if (!canEdit || !dirty || active.current) return;
    setSaveOpen(false);
    void run(async () => {
      const body = JSON.stringify({ period, revision, changes });
      if (new TextEncoder().encode(body).byteLength > 4 * 1024 * 1024) throw new Error("BIO_INVALID_DRAFT");
      try {
        const response = await businessFetch(DRAFT_ENDPOINT, { method: "POST", credentials: "same-origin", cache: "no-store", headers: { "Content-Type": "application/json", "x-csrf-token": csrf() }, body });
        const result: unknown = await response.json();
        if (!response.ok) throw new Error(errorCode(result, "BIO_DRAFT_UNAVAILABLE"));
        if (typeof result !== "object" || result === null || !("ok" in result) || result.ok !== true || !("saved" in result) || result.saved !== changes.upsert.length || !("cancelled" in result) || result.cancelled !== changes.remove.length) throw new Error("BIO_DRAFT_UNAVAILABLE");
      } catch (e) { setRevision(""); throw e; }
      setStored(draft); setRevision(""); setNotice("บันทึกข้อมูลสำเร็จ");
      try { await loadReport(period); } catch { setError("บันทึกสำเร็จ แต่โหลดข้อมูลใหม่ไม่สำเร็จ กรุณากดโหลดข้อมูลใหม่"); }
    });
  }
  function previewFile(targetFile: File | null = file, targetPeriod: string = importPeriod) {
    if (!targetFile || !validPeriod(targetPeriod) || active.current) return;
    void run(async () => {
      resetPreview(); resetFilters();
      const form = new FormData(); form.set("action", "import_preview"); form.set("file", targetFile); form.set("period", targetPeriod);
      const result = parseImportPreview(await request(form));
      setPreview(result); setNotice("ตรวจสอบ Preview สำเร็จ ยังไม่มีการเขียนฐานข้อมูล กรุณาเลือกแถวที่จะนำเข้า");
    });
  }
  function confirmImport() {
    if (!file || !preview?.import_available || !selected.length || selected.length > 2000 || !validPeriod(importPeriod) || !selected.every(k => issues.get(k) === null)) return;
    void run(async () => {
      setConfirmOpen(false);
      const form = new FormData(); form.set("action", "import_confirm"); form.set("file", file); form.set("period", importPeriod);
      form.set("preview_token", preview.preview_token); form.set("selected_rows", JSON.stringify(selected)); form.set("confirm", "true");
      // Do not retry an uncertain result or leave a stale confirmation enabled.
      resetPreview();
      let count: number;
      try { count = parseImportResult(await request(form), selected.length); }
      catch (e) { setStored([]); setDraft([]); setRevision(""); setLoadedPeriod(""); throw e instanceof Error && Object.hasOwn(ERROR_MESSAGES, e.message) ? e : new Error("BIO_CONFIRM_RESPONSE_INVALID"); }
      closeImport(); setPeriod(importPeriod); setStored([]); setDraft([]); setRevision(""); setLoadedPeriod(""); setNotice(`นำเข้าข้อมูล ${count} รายการสำเร็จ`);
      try { await loadReport(importPeriod); } catch { setError("บันทึกสำเร็จ แต่โหลดข้อมูลใหม่ไม่สำเร็จ กรุณากดโหลดข้อมูลใหม่"); }
    });
  }
  function selectImportFile(next: File | null) {
    resetPreview(); resetFilters(); setError(""); setNotice(""); setFile(null);
    if (!next) return;
    if (!/\.(xls|xlsx)$/i.test(next.name) || !next.size || next.size >= 4 * 1024 * 1024) { setError(ERROR_MESSAGES.XLSX_REQUIRED); return; }
    setFile(next);
    if (validPeriod(importPeriod)) previewFile(next, importPeriod);
  }
  const importPeriodLabel = formatThaiMonth(importPeriod) || "ยังไม่ได้เลือกงวด";
  const periodLabel = formatThaiMonth(period) || "ยังไม่ได้เลือกงวด";
  const filterFields = (<>
    <div className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_auto_auto]">
      <BioFilterSelect label="BU" value={bu ? `bu:${bu}` : "all"} onChange={value => { setBu(value === "all" ? "" : value.slice(3)); setPage(1); }} options={buOptions} disabled={busy} />
      <div className="min-w-0 space-y-2"><Label htmlFor={searchId}>ค้นหาสินค้า</Label><div className="relative"><Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" /><Input id={searchId} type="search" className="pl-9" value={search} disabled={busy} onChange={event => { setSearch(event.currentTarget.value); setPage(1); }} placeholder="ค้นหาจากข้อมูลในชีต" /></div></div>
      <BioPageSizeSelect value={pageSizeValue} onChange={value => { setPageSizeValue(value); setPage(1); }} disabled={busy} />
      <Button type="button" variant="outline" disabled={busy || (!bu && !search)} onClick={() => { setBu(""); setSearch(""); setPage(1); }}><RotateCcw className="size-4" aria-hidden="true" />ล้างตัวกรอง</Button>
    </div>
    <div className="mt-3 flex flex-wrap items-center gap-2"><Badge variant="outline">{filtered.length.toLocaleString("th-TH")} รายการ</Badge>{importOpen && <Button type="button" variant="outline" size="sm" disabled={busy || !importAllowed || eligibleVisible.length === 0} onClick={() => setSelected(previous => updateSelection(previous, eligibleVisible, issues, !allVisibleSelected))}>{allVisibleSelected ? "ยกเลิกแถวที่ค้นพบ" : `เลือกแถวที่ค้นพบและพร้อมนำเข้า (${eligibleVisible.length})`}</Button>}</div>
  </>);
  const dataSection = (<section className="w-full min-w-0 max-w-full space-y-4" aria-label="ข้อมูล Stock BIO">
    <div className="rounded-xl border border-border bg-card p-4 sm:p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><p className="text-sm font-semibold">ตัวกรองสต็อกสินค้า BIO</p></div>
      {filterFields}
    </div>
    <div className="w-full min-w-0 max-w-full overflow-hidden rounded-xl border border-border bg-card">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 sm:px-5"><p className="text-sm font-semibold">สต็อกสินค้าสำเร็จรูปคงเหลือ BIO</p><p className="text-xs text-muted-foreground">{importOpen ? "Preview จากไฟล์" : loadedPeriod ? "ข้อมูลจากฐานข้อมูล" : "กรุณาเลือกงวดและโหลดข้อมูล"} · เก็บค่าตาม Excel</p></div>
      {totalLines.length > 0 && <div className="space-y-1 border-t border-border px-4 py-2 text-xs text-muted-foreground sm:px-5">
        <p>ยอดรวมตาม BU และคำค้นหา รวมทุกหน้าของผลการกรอง · รวมต่างหน่วยตาม Excel · ไม่คำนวณยอดคงเหลือรายสินค้าใหม่</p>
        {importOpen && <p>ยอดพร้อมนำเข้า ยอดที่เลือก และยอด Excel ใช้เปรียบเทียบทั้งไฟล์ ไม่ขึ้นกับตัวกรอง</p>}
        {importOpen && excelTotals.length > 0 && <p>แถวรวมจาก Excel {excelTotals.length} แถว ใช้เปรียบเทียบเท่านั้น ไม่นำเข้าเป็นสินค้า</p>}
        {importOpen && excelTotals.length === 1 && <p role="status" className={comparison !== "match" ? "font-medium text-destructive" : undefined}>{comparison === "match" ? "ยอดแถวที่พร้อมนำเข้าตรงกับยอดรวม Excel" : comparison === "different" ? "ยอดแถวที่พร้อมนำเข้าไม่ตรงกับยอดรวม Excel กรุณาตรวจสอบแถวที่ยังไม่พร้อมนำเข้า" : "ยังเปรียบเทียบยอดรวม Excel ไม่ได้ เนื่องจากมีค่าที่ต้องตรวจสอบ"} · {selectedComparison === "match" ? "ยอดที่เลือกตรงกับ Excel" : "ยอดที่เลือกยังไม่ยืนยันว่าตรงกับ Excel"}</p>}
        {importOpen && excelTotals.length !== 1 && <p>ไม่สามารถยืนยันยอดรวมต้นฉบับเพียงแถวเดียว กรุณาตรวจสอบ Excel</p>}
      </div>}
      <BioTable totals={totalLines} rows={pageRows} sheet={sheet} issues={importOpen ? issues : undefined} selected={selected} busy={busy} selectionDisabled={importOpen && !importAllowed} onSelect={(key, checked) => setSelected(previous => updateSelection(previous, [key], issues, checked))} onDaily={row => importOpen ? setDaily(row) : setDetail(row)} onDetails={setDetail} onEdit={beginEdit} onRemove={setRemoveRow} canEdit={canEdit} />
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-3"><p className="text-xs text-muted-foreground">หน้า {visiblePage} / {pageCount}</p><div className="flex gap-2"><Button type="button" variant="outline" size="sm" disabled={busy || visiblePage <= 1} onClick={() => setPage(visiblePage - 1)}>ก่อนหน้า</Button><Button type="button" variant="outline" size="sm" disabled={busy || visiblePage >= pageCount} onClick={() => setPage(visiblePage + 1)}>ถัดไป</Button></div></div>
    </div>
  </section>);
  return (
    <div className="factory-itech-theme w-full min-w-0 max-w-full space-y-5">
      <PageHeader title="สต็อกสินค้า BIO" description="จัดการสต็อกสินค้าคงเหลือและรับ-จ่ายรายวัน" actions={view === "year" ? null :
        <>
          <Button
            type="button"
            variant="outline"
            disabled={busy || dirty || importOpen || editor !== null}
            title={dirty ? "กรุณาบันทึกหรือยกเลิกการแก้ไขก่อนนำเข้า" : undefined}
            onClick={openImport}
          >
            <FileSpreadsheet className="size-4 text-success" aria-hidden="true" />
            นำเข้า Excel
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={busy || importOpen || (dirty && !canEdit) || editor !== null}
            onClick={addRow}
          >
            <Plus className="size-4" aria-hidden="true" />
            เพิ่มสินค้า
          </Button>
        </>
      } />
      {busy && <p role="status" className="rounded-lg border border-border bg-card p-3 text-sm text-muted-foreground">กำลังดำเนินการ...</p>}
      {notice && <p role="status" className="rounded-lg border border-border bg-card p-3 text-sm text-foreground">{notice}</p>}
      {error && <p role="alert" className="rounded-lg border border-danger/30 bg-danger/5 p-3 text-sm text-danger">{error}</p>}
      <BioViewToggle value={view} onChange={setView} yearDisabled={busy || dirty || importOpen || editor !== null} yearDisabledReason={dirty ? "กรุณาบันทึกหรือยกเลิกการแก้ไขก่อนดูสรุปรายปี" : undefined} />
      {view === "year" && <BioYearSummary currentPeriod={validPeriod(period) ? period : ""} onViewMonth={target => { setView("month"); if (target !== period) changePeriod(target); }} />}
      {view === "month" && <>
      <div className="flex flex-wrap items-end justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3 sm:px-5">
        <div className="flex items-center gap-3"><Boxes className="size-5 shrink-0 text-primary" aria-hidden="true" /><div><p className="font-semibold">{periodLabel}</p><p className="text-xs text-muted-foreground">{STOCK_SHEET}</p></div></div>
        <div className="flex flex-wrap items-end gap-2">
          <div className="space-y-2">
            <Label htmlFor={periodId}>งวดรายงาน (พ.ศ.)</Label>
            <ThaiMonthInput
              theme="itech"
              id={periodId}
              value={period}
              disabled={busy}
              onValueChange={changePeriod}
            />
          </div>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-4"><p className="text-xs text-muted-foreground">เพิ่ม แก้ไข รับ-จ่าย ตรวจนับ และนำรายการออกจากฉบับร่าง ก่อนกดบันทึกข้อมูล</p><div className="flex flex-wrap items-center gap-2"><Button type="button" variant="outline" disabled={busy || importOpen || !validPeriod(period)} onClick={read}><RefreshCw className="size-4" aria-hidden="true" />โหลดข้อมูลใหม่</Button><Button type="button" variant="outline" disabled={busy || !dirty || importOpen} onClick={() => setPending({ kind: "discard" })}><RotateCcw className="size-4" aria-hidden="true" />ยกเลิกการแก้ไข</Button><Button type="button" disabled={busy || !canEdit || !dirty} onClick={() => changes.remove.length ? setSaveOpen(true) : persistDraft()}><Save className="size-4" aria-hidden="true" />บันทึกข้อมูล</Button></div></div>
      {!importOpen && <>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-2">{[{ label: "รายการสินค้า", value: stockCount, Icon: Boxes }, { label: "รายการรับ-จ่ายรายวัน", value: dailyCount, Icon: CalendarDays }].map(({ label, value, Icon }) => <div key={label} className="min-w-0 rounded-xl border border-border bg-card p-4"><div className="flex items-center justify-between gap-2 text-muted-foreground"><p className="text-xs font-medium">{label}</p><Icon className="size-4 shrink-0" aria-hidden="true" /></div><p className="mt-2 text-2xl font-bold tracking-tight tabular-nums">{loadedPeriod === period && loadedPeriod !== "" ? value.toLocaleString("th-TH") : "-"}</p></div>)}</div>
        {dataSection}
      </>}
      </>}
      {importOpen && <Dialog open onOpenChange={open => { if (!open && !active.current && !confirmOpen && daily === null) closeImport(); }}><DialogContent className="factory-itech-theme" variant="preview" showCloseButton={!busy} onEscapeKeyDown={event => { if (active.current || confirmOpen) event.preventDefault(); }} onPointerDownOutside={event => { if (active.current || confirmOpen) event.preventDefault(); }}><DialogHeader><DialogTitle className="flex items-center gap-2"><FileSpreadsheet className="size-5 text-success" aria-hidden="true" />นำเข้า Excel</DialogTitle><DialogDescription>เลือกงวดและไฟล์ Excel ตรวจสอบก่อนยืนยันนำเข้าฐานข้อมูล BIO</DialogDescription></DialogHeader><div className="min-h-0 flex-1 space-y-3 overflow-y-auto pr-1"><div className="space-y-2"><Label htmlFor={`${periodId}-import`}>งวดรายงาน (พ.ศ.)</Label><ThaiMonthInput theme="itech" id={`${periodId}-import`} value={importPeriod} disabled={busy} onValueChange={value => { setImportPeriod(value); resetPreview(); setError(""); setNotice(""); if (file && validPeriod(value)) previewFile(file, value); }} /></div>{busy && <p role="status" className="text-sm text-muted-foreground">กำลังดำเนินการ...</p>}{error && <p role="alert" className="rounded-lg border border-danger/30 bg-danger/5 p-3 text-sm text-danger">{error}</p>}{notice && <p role="status" className="text-sm">{notice}</p>}
        <section aria-label="นำเข้า Excel" className="space-y-3 rounded-xl border border-dashed border-border bg-card p-4 sm:p-5" onDragOver={event => { event.preventDefault(); }} onDrop={event => { event.preventDefault(); if (!busy) selectImportFile(event.dataTransfer.files[0] ?? null); }}>
          <div className="flex flex-wrap items-end gap-3"><div className="min-w-0 space-y-2"><Label htmlFor={fileId}>เลือกหรือลากไฟล์ Excel (.xls, .xlsx)</Label><Input id={fileId} type="file" accept=".xls,.xlsx,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" disabled={busy} onChange={event => { selectImportFile(event.currentTarget.files?.[0] ?? null); event.currentTarget.value = ""; }} /></div><Button type="button" variant="outline" disabled={busy || !file || !validPeriod(importPeriod)} onClick={() => previewFile()}>Preview Excel</Button></div>
          <p className="text-xs text-muted-foreground">เลือกงวดให้ตรงกับวันที่หัวรายงาน รองรับไฟล์ .xls และ .xlsx ไม่รองรับการแทนที่ข้อมูลเดิม</p>
          {file && <p className="text-sm">{file.name}</p>}
          {preview && <><p className="text-sm">{preview.workbook.fileName} · {preview.workbook.sheets.find(s => s.name === STOCK_SHEET)?.headers[1]?.[0]?.text}</p>
            {!importAllowed && <p role="alert" className="text-sm text-danger">งวดนี้มีข้อมูลแล้ว ไม่สามารถยืนยันนำเข้าได้</p>}
            <div className="flex flex-wrap items-center gap-2"><Badge variant="outline">เลือก {selected.length} รายการ</Badge><Button type="button" variant="outline" size="sm" disabled={busy || !selected.length} onClick={() => setSelected([])}>ล้างการเลือกทั้งหมด</Button><Button type="button" disabled={busy || !importAllowed || selected.length === 0 || selected.length > 2000} onClick={() => setConfirmOpen(true)}>ยืนยันนำเข้า</Button></div>
            <p className="text-xs text-muted-foreground">นำเข้าเฉพาะชีตสรุปสินค้าสำเร็จรูปคงเหลือ BIO · ไม่แสดง {excludedCount} แถวที่เลือกไม่ได้ (รวมแถวสรุปและแถวที่ต้องตรวจสอบ) · บันทึกเฉพาะแถวสินค้าที่เลือก</p></>}
        </section>
        {preview && dataSection}</div><DialogFooter><Button type="button" variant="outline" disabled={busy || confirmOpen} onClick={closeImport}>ปิดหน้าต่าง</Button></DialogFooter></DialogContent></Dialog>}

      {createPeriodOpen && <Dialog open onOpenChange={open => { if (!open && !busy) setCreatePeriodOpen(false); }}><DialogContent className="factory-itech-theme" showCloseButton={!busy} onEscapeKeyDown={event => { if (busy) event.preventDefault(); }} onPointerDownOutside={event => { if (busy) event.preventDefault(); }}><DialogHeader><DialogTitle>เลือกเดือนที่จะเพิ่มสินค้า</DialogTitle><DialogDescription>โหลดข้อมูลของงวดที่เลือกก่อนเปิดฟอร์มเพิ่มรายการ</DialogDescription></DialogHeader><div className="space-y-2"><Label htmlFor={`${periodId}-create`}>งวดรายงาน (พ.ศ.)</Label><ThaiMonthInput theme="itech" id={`${periodId}-create`} value={createPeriod} disabled={busy} onValueChange={setCreatePeriod} />{error && <p role="alert" className="text-sm text-destructive">{error}</p>}</div><DialogFooter><Button type="button" variant="outline" disabled={busy} onClick={() => setCreatePeriodOpen(false)}>ยกเลิก</Button><Button type="button" disabled={busy || !validPeriod(createPeriod)} onClick={loadCreatePeriod}>{busy ? "กำลังโหลด..." : "เลือกเดือน"}</Button></DialogFooter></DialogContent></Dialog>}
      {detail && <BioDetail row={detail} period={periodLabel} periodKey={dailyPeriod} readOnly={!canEdit} onEdit={(mode, day) => beginEdit(detail, mode, day, true)} onClose={() => setDetail(null)} />}
      {editor && <BioEditor key={`${rowIdentity(editor.row)}:${editor.mode}:${editor.day ?? ""}`} state={editor} period={periodLabel} onSave={commitEditor} onClose={closeEditor} />}
      {removeRow && <Dialog open onOpenChange={open => { if (!open) setRemoveRow(null); }}><DialogContent className="factory-itech-theme"><DialogHeader><DialogTitle>นำรายการออกจากฉบับร่าง</DialogTitle><DialogDescription>{rowLabel(removeRow)} · งวด {periodLabel} · ยังไม่เปลี่ยนฐานข้อมูลจนกดบันทึก</DialogDescription></DialogHeader><DialogFooter><Button type="button" variant="outline" onClick={() => setRemoveRow(null)}>ยกเลิก</Button><Button type="button" variant="destructive" onClick={() => { setDraft(previous => previous.filter(row => rowIdentity(row) !== rowIdentity(removeRow))); setRemoveRow(null); }}>นำออกจากฉบับร่าง</Button></DialogFooter></DialogContent></Dialog>}
      {saveOpen && <Dialog open onOpenChange={open => { if (!open) setSaveOpen(false); }}><DialogContent className="factory-itech-theme"><DialogHeader><DialogTitle>ยืนยันบันทึกและยกเลิกรายการ</DialogTitle><DialogDescription>บันทึก {changes.upsert.length} รายการ และเปลี่ยนสถานะ {changes.remove.length} รายการเป็น CANCELLED โดยไม่ลบข้อมูลต้นฉบับถาวร</DialogDescription></DialogHeader><div className="max-h-48 overflow-y-auto text-sm">{stored.filter(row => changes.remove.includes(rowIdentity(row))).map(row => <p key={rowIdentity(row)}>{rowLabel(row)} · {row.source_sheet_name}</p>)}</div><DialogFooter><Button type="button" variant="outline" onClick={() => setSaveOpen(false)}>กลับไปตรวจสอบ</Button><Button type="button" variant="destructive" disabled={!canEdit || busy} onClick={persistDraft}>ยืนยันบันทึก</Button></DialogFooter></DialogContent></Dialog>}
      {pending && <Dialog open onOpenChange={open => { if (!open) setPending(null); }}><DialogContent className="factory-itech-theme"><DialogHeader><DialogTitle>มีข้อมูลที่ยังไม่ได้บันทึก</DialogTitle><DialogDescription>{pending.kind === "reload" ? "เมื่อโหลดสำเร็จจะแทนที่ฉบับร่าง" : "การดำเนินการนี้จะทิ้งฉบับร่างที่ยังไม่ได้บันทึก"}</DialogDescription></DialogHeader><DialogFooter><Button type="button" variant="outline" onClick={() => setPending(null)}>กลับไปตรวจสอบ</Button><Button type="button" variant="destructive" onClick={acceptPending}>ทิ้งฉบับร่างและดำเนินการ</Button></DialogFooter></DialogContent></Dialog>}
      <Dialog open={daily !== null} onOpenChange={open => { if (!open) setDaily(null); }}><DialogContent className="factory-itech-theme" variant="preview"><DialogTitle>รายละเอียดรับ-จ่ายรายวัน</DialogTitle><DialogDescription>{daily?.item.name.text} · {daily?.item.code.text} · {importPeriodLabel} · {validPeriod(dailyPeriod) ? `แสดงตามวันที่จริงของเดือน (${daysInPeriod(dailyPeriod)} วัน)` : "แสดงรายวัน"}</DialogDescription><div className="min-h-0 flex-1 overflow-y-auto"><Table className="min-w-275 text-xs"><TableHeader className="sticky top-0 z-10 bg-background"><TableRow><TableHead>วันที่</TableHead>{DAILY_LABELS.map(label => <TableHead key={label} className="min-w-24 text-right">{label}</TableHead>)}</TableRow></TableHeader><TableBody>{daily && (validPeriod(dailyPeriod) ? visibleDays(dailyPeriod, daily.daily) : daily.daily).map(entry => <TableRow key={entry.day}><TableCell className="whitespace-nowrap">{validPeriod(dailyPeriod) ? dayLabel(dailyPeriod, entry.day) : entry.day}</TableCell>{DAILY_FIELDS.map(key => <TableCell key={key} className="text-right tabular-nums"><CellValue cell={entry.values[key]} /></TableCell>)}</TableRow>)}</TableBody></Table></div></DialogContent></Dialog>
      <Dialog open={confirmOpen} onOpenChange={open => { if (!busy) setConfirmOpen(open); }}><DialogContent className="factory-itech-theme"><DialogTitle>ยืนยันนำเข้า Stock BIO?</DialogTitle><DialogDescription>จะบันทึกเฉพาะสินค้า {selected.length} รายการที่เลือกจากชีตสรุปสินค้าสำเร็จรูปคงเหลือ BIO สำหรับงวด {importPeriodLabel} ชีตอื่นจะไม่ถูกบันทึก และงวดนี้จะไม่สามารถนำเข้าซ้ำได้ กรุณาตรวจสอบก่อนยืนยัน</DialogDescription><div className="flex flex-wrap justify-end gap-2"><Button type="button" variant="outline" disabled={busy} onClick={() => setConfirmOpen(false)}>กลับไปตรวจสอบ</Button><Button type="button" disabled={busy || !importAllowed || selected.length === 0 || selected.length > 2000} onClick={confirmImport}>ยืนยันบันทึก</Button></div></DialogContent></Dialog>
    </div>
  );
}

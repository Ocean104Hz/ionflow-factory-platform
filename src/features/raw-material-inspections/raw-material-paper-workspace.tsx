"use client";
import { businessFetch } from "@/src/lib/factory-path";

import { ConfirmDialog } from "@/src/components/factory/confirm-dialog";
import { DocumentEditBanner } from "@/src/components/factory/document-edit-banner";
import { DocumentHistoryActions } from "@/src/components/factory/row-action-menu";
import { FactoryDataTable } from "@/src/components/factory/patterns";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { DocumentNumberGeneratorDialog } from "@/src/components/factory/document-number-generator";
import {
  canApplyNumberDate,
  numberMatchesDraft,
  type NumberReservation,
} from "@/src/lib/document-number/contract";
import {
  ClipboardList,
  FileText,
  Users,
  Clock,
  Lock,
  Info,
  Save,
  FileSpreadsheet,
  Search,
} from "lucide-react";
import { Input } from "@/src/components/ui/input";
import { Button } from "@/src/components/ui/button";
import ThaiBuddhistDatePicker from "@/src/components/ui/thai-buddhist-date-picker";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/src/components/ui/select";
import { useUnitMaster } from "@/src/features/master-data/use-unit-master";
import { PurchasingPickerDialog } from "@/src/features/purchasing/purchasing-ui";
import { usePaperRawMaterials } from "./use-paper-raw-materials";
import { useSupplierMaster } from "./use-supplier-master";
import {
  paperUnitNames,
  validatePaperUnitSelection,
  paperSupplierCodes,
  validatePaperSupplierSelection,
  blankPaperRows,
  isPaperResult,
  paperChecks,
  paperResults,
  updatePaperRow,
  buildPaperInput,
  rowsFromPaper,
  validatePaperInput,
  formatPaperMaterial,
  type PaperInput,
  type PaperRecord,
  type PaperField,
  type PaperResult,
  type PaperRow,
} from "./paper-domain";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "@/src/components/ui/table";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogCancel,
  AlertDialogAction,
} from "@/src/components/ui/alert-dialog";
import { formatThaiDate, todayInBangkok } from "@/src/lib/date/thai-date";
import { PaperPrintRequest, PaperPrintPreview } from "./paper-print-preview";
import { Checkbox } from "@/src/components/ui/checkbox";
import {
  PageHeader,
  DocumentViewActions,
  HistoryFilterBar,
  Pagination,
} from "@/src/components/factory/patterns";

const endpoint = "/api/qc-raw-material-paper";

async function readResponse<T>(response: Response): Promise<T> {
  const value = (await response.json().catch(() => null)) as
    | { ok: true; data: T }
    | { ok: false; message?: string }
    | null;
  if (!response.ok || !value?.ok)
    throw new Error(
      value && !value.ok
        ? value.message || "ดำเนินการไม่สำเร็จ"
        : "ไม่สามารถเชื่อมต่อระบบได้",
    );
  return value.data;
}

function verifiedRecord(value: PaperRecord): PaperRecord {
  if (!value || typeof value.id !== "string" || typeof value.version !== "string")
    throw new Error("ข้อมูลตอบกลับไม่ถูกต้อง กรุณาโหลดใหม่");
  return { ...validatePaperInput(value), id: value.id, version: value.version };
}

async function writePaper(
  method: "POST" | "PUT" | "DELETE",
  data: object,
  id?: string,
) {
  const csrf = await fetch("/api/auth/csrf", {
    cache: "no-store",
    credentials: "same-origin",
  });
  const token = (await csrf.json().catch(() => null)) as {
    ok?: boolean;
    csrfToken?: string;
  } | null;
  if (!csrf.ok || !token?.ok || !token.csrfToken)
    throw new Error("ไม่สามารถยืนยันคำขอได้");
  return businessFetch(id ? `${endpoint}?id=${encodeURIComponent(id)}` : endpoint, {
    method,
    credentials: "same-origin",
    headers: {
      "Content-Type": "application/json",
      "x-csrf-token": token.csrfToken,
    },
    body: JSON.stringify(data),
  });
}

// Saved-document history helpers. All exports use saved records, never unsaved drafts.
function filterPaperHistory(
  records: PaperRecord[],
  search: string,
  from: string,
  to: string,
): PaperRecord[] {
  const query = search.trim().toLowerCase();
  if (from && to && from > to) return [];
  return records
    .filter(
      (record) =>
        (!from || record.date >= from) &&
        (!to || record.date <= to) &&
        [
          record.number,
          record.date,
          formatThaiDate(record.date),
          ...record.lines.flatMap((line) => [
            line.materialCode,
            line.materialName,
            line.supplierCode,
            line.note,
          ]),
        ].some((value) => value.toLowerCase().includes(query)),
    )
    .sort(
      (a, b) =>
        b.date.localeCompare(a.date) ||
        b.number.localeCompare(a.number, undefined, { numeric: true }) ||
        a.id.localeCompare(b.id),
    );
}

function paperHistoryExportRows(records: PaperRecord[]): string[][] {
  return [
    [
      "เอกสารเลขที่",
      "วันที่",
      "ลำดับ",
      "รหัสวัตถุดิบ",
      "ชื่อวัตถุดิบ",
      "รหัส Supplier",
      "จำนวน",
      "หน่วย",
      ...paperChecks.map((check) => check.label),
      "หมายเหตุ",
    ],
    ...records.flatMap((record) =>
      record.lines.map((line) => [
        record.number,
        formatThaiDate(record.date),
        String(line.lineNo),
        line.materialCode,
        line.materialName,
        line.supplierCode,
        line.quantity,
        line.unit,
        ...paperChecks.map(
          (check) =>
            paperResults.find((result) => result.value === line[check.key])
              ?.label ?? "",
        ),
        line.note,
      ]),
    ),
  ];
}

function escapeSheetXml(value: string): string {
  return Array.from(value)
    .filter((char) => {
      const point = char.codePointAt(0) ?? 0;
      return (
        point === 9 ||
        point === 10 ||
        point === 13 ||
        (point >= 32 && point <= 0xd7ff) ||
        (point >= 0xe000 && point <= 0xfffd) ||
        (point >= 0x10000 && point <= 0x10ffff)
      );
    })
    .join("")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\r/g, "&#13;");
}

// Minimal, uncompressed ZIP for a single-sheet OOXML workbook. No new dependency.
function buildPaperHistoryXlsx(
  records: PaperRecord[],
): Uint8Array<ArrayBuffer> {
  const rows = paperHistoryExportRows(records);
  const sheet = rows
    .map(
      (row, index) =>
        `<row r="${index + 1}">${row.map((value, col) => `<c r="${String.fromCharCode(65 + col)}${index + 1}" t="inlineStr"><is><t xml:space="preserve">${escapeSheetXml(value)}</t></is></c>`).join("")}</row>`,
    )
    .join("");
  const xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const entries: [string, string][] = [
    [
      "[Content_Types].xml",
      xml +
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
    ],
    [
      "_rels/.rels",
      xml +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    ],
    [
      "xl/workbook.xml",
      xml +
        '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="QC Raw Material" sheetId="1" r:id="rId1"/></sheets></workbook>',
    ],
    [
      "xl/_rels/workbook.xml.rels",
      xml +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
    ],
    [
      "xl/worksheets/sheet1.xml",
      xml +
        `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${sheet}</sheetData></worksheet>`,
    ],
  ];
  const encoder = new TextEncoder();
  const local: Uint8Array<ArrayBuffer>[] = [],
    central: Uint8Array<ArrayBuffer>[] = [];
  let offset = 0,
    centralSize = 0;
  for (const [name, content] of entries) {
    const filename = encoder.encode(name),
      bytes = encoder.encode(content);
    let crc = 0xffffffff;
    for (const byte of bytes) {
      crc ^= byte;
      for (let bit = 0; bit < 8; bit++)
        crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
    crc = (crc ^ 0xffffffff) >>> 0;
    const header = new Uint8Array(30 + filename.length),
      h = new DataView(header.buffer);
    h.setUint32(0, 0x04034b50, true);
    h.setUint16(4, 20, true);
    h.setUint16(12, 33, true);
    h.setUint32(14, crc, true);
    h.setUint32(18, bytes.length, true);
    h.setUint32(22, bytes.length, true);
    h.setUint16(26, filename.length, true);
    header.set(filename, 30);
    const entry = new Uint8Array(46 + filename.length),
      d = new DataView(entry.buffer);
    d.setUint32(0, 0x02014b50, true);
    d.setUint16(4, 20, true);
    d.setUint16(6, 20, true);
    d.setUint16(14, 33, true);
    d.setUint32(16, crc, true);
    d.setUint32(20, bytes.length, true);
    d.setUint32(24, bytes.length, true);
    d.setUint16(28, filename.length, true);
    d.setUint32(42, offset, true);
    entry.set(filename, 46);
    local.push(header, bytes);
    central.push(entry);
    offset += header.length + bytes.length;
    centralSize += entry.length;
  }
  const end = new Uint8Array(22),
    e = new DataView(end.buffer);
  e.setUint32(0, 0x06054b50, true);
  e.setUint16(8, entries.length, true);
  e.setUint16(10, entries.length, true);
  e.setUint32(12, centralSize, true);
  e.setUint32(16, offset, true);
  const result = new Uint8Array(offset + centralSize + end.length);
  let position = 0;
  for (const chunk of [...local, ...central, end]) {
    result.set(chunk, position);
    position += chunk.length;
  }
  return result;
}

function downloadPaperHistory(records: PaperRecord[]) {
  if (!records.length) return;
  const data = buildPaperHistoryXlsx(records);
  const url = URL.createObjectURL(
    new Blob([data], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download =
    records.length === 1
      ? `QC-${records[0].number.replace(/[^a-zA-Z0-9_-]/g, "_")}.xlsx`
      : `QC-Raw-Material-${todayInBangkok()}.xlsx`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function Panel({
  title,
  icon,
  children,
}: {
  title: string;
  icon: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="min-w-0 rounded-xl border border-[#e2e8f0] bg-white shadow-sm">
      <h2 className="flex items-center gap-2 border-b border-[#e2e8f0] px-4 py-3 text-base font-semibold text-[#172033]">
        <span className="text-[#173b63]" aria-hidden="true">
          {icon}
        </span>
        {title}
      </h2>
      <div className="min-w-0 p-3 sm:p-4">{children}</div>
    </section>
  );
}

const resultColors: Record<PaperResult, string> = {
  "": "#64748b",
  pass: "#15803d",
  acceptable: "#b45309",
  fail: "#dc2626",
};

function ResultPicker({
  label,
  value,
  onChange,
  disabled,
}: {
  label: string;
  value: PaperResult;
  onChange: (value: PaperResult) => void;
  disabled: boolean;
}) {
  const selected = paperResults.find((result) => result.value === value);
  return (
    <Select
      disabled={disabled}
      value={value || "unset"}
      onValueChange={(next) => {
        const result = next === "unset" ? "" : next;
        if (isPaperResult(result)) onChange(result);
      }}
    >
      <SelectTrigger
        size="sm"
        aria-label={label}
        className="nan-qc-inspection-control w-full min-w-0 rounded-lg border-[#d1d5db] bg-white px-2 text-sm shadow-none focus-visible:border-[#9ec23a] focus-visible:ring-[#9ec23a]/30"
        style={{ color: resultColors[value] }}
      >
        <SelectValue>
          {selected ? `${selected.symbol} ${selected.label}` : "เลือก"}
        </SelectValue>
      </SelectTrigger>
      <SelectContent
        position="popper"
        align="start"
        className="min-w-36 rounded-lg border-[#e2e8f0] bg-white text-[#172033] shadow-lg"
      >
        {paperResults.map((result) => (
          <SelectItem
            key={result.value}
            value={result.value}
            className="text-xs focus:bg-[#f1f5f9] focus:text-[#172033]"
          >
            <span
              style={{ color: resultColors[result.value] }}
              className="inline-block w-4 font-bold"
            >
              {result.symbol}
            </span>
            {result.label}
          </SelectItem>
        ))}
        <SelectItem value="unset" className="text-xs text-[#64748b]">
          ล้างผลตรวจ
        </SelectItem>
      </SelectContent>
    </Select>
  );
}

export function RawMaterialPaperWorkspace({
  children,
}: {
  children: ReactNode;
}) {
  const { unitLoad, activeUnits, reloadUnits } = useUnitMaster();
  const { materialLoad, materials, reloadMaterials } = usePaperRawMaterials();
  const { supplierLoad, suppliers, activeSuppliers, reloadSuppliers } =
    useSupplierMaster();
  const unitNames = paperUnitNames(activeUnits);
  const supplierCodes = paperSupplierCodes(activeSuppliers);
  const [initialDate, setInitialDate] = useState(() => todayInBangkok());
  const [date, setDate] = useState(initialDate);
  const [number, setNumber] = useState("");
  const [reservation, setReservation] = useState<NumberReservation | null>(
    null,
  );
  const [numberDialogOpen, setNumberDialogOpen] = useState(false);
  const [rows, setRows] = useState(blankPaperRows);
  const [materialPickerRow, setMaterialPickerRow] = useState<number | null>(
    null,
  );
  const [supplierPickerRow, setSupplierPickerRow] = useState<number | null>(
    null,
  );
  const [tab, setTab] = useState<"form" | "history">("form");
  const [historyKind, setHistoryKind] = useState<"paper" | "legacy">("paper");
  const [legacyMounted, setLegacyMounted] = useState(false);
  const [records, setRecords] = useState<PaperRecord[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [editing, setEditing] = useState<PaperRecord | null>(null);
  const [viewOnly, setViewOnly] = useState(false);
  const [search, setSearch] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [pageSize, setPageSize] = useState(10);
  const [page, setPage] = useState(1);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [printRecord, setPrintRecord] = useState<PaperRecord | null>(null);
  const [pending, setPending] = useState<
    | { kind: "open"; record: PaperRecord; readOnly: boolean }
    | { kind: "new" }
    | { kind: "archive"; record: PaperRecord }
    | null
  >(null);

  const materialRows = useMemo(
    () =>
      materials.map((item) => ({
        id: item.code,
        code: item.code,
        name: item.name,
        detail: [item.categoryCode, item.categoryName]
          .filter(Boolean)
          .join(" - "),
        item,
      })),
    [materials],
  );

  const selectableSuppliers = useMemo(
    () =>
      activeSuppliers.filter(
        (item) =>
          item.code.trim() === item.code &&
          item.code.length > 0 &&
          item.code.length <= 100,
      ),
    [activeSuppliers],
  );

  const supplierRows = useMemo(
    () =>
      selectableSuppliers.map((item) => ({
        id: item.id,
        code: item.code,
        name: item.name,
        item,
      })),
    [selectableSuppliers],
  );

  const supplierNameByCode = useMemo(
    () => new Map(suppliers.map((item) => [item.code, item.name])),
    [suppliers],
  );

  const dirty =
    number !== (editing?.number ?? "") ||
    (editing
      ? date !== editing.date ||
        JSON.stringify(rows) !== JSON.stringify(rowsFromPaper(editing))
      : date !== initialDate ||
        rows.some((r) => Object.values(r).some((v) => v !== "")));

  useEffect(() => {
    const controller = new AbortController();
    businessFetch(endpoint, {
      cache: "no-store",
      credentials: "same-origin",
      signal: controller.signal,
    })
      .then(readResponse<PaperRecord[]>)
      .then((data) => {
        if (!controller.signal.aborted) {
          setRecords(data.map(verifiedRecord));
          setLoaded(true);
        }
      })
      .catch((e: unknown) => {
        if (!controller.signal.aborted)
          setLoadError(e instanceof Error ? e.message : "โหลดข้อมูลไม่สำเร็จ");
      });
    return () => controller.abort();
  }, []);

  function reset() {
    reloadUnits();
    reloadMaterials();
    reloadSuppliers();
    const today = todayInBangkok();
    setInitialDate(today);
    setDate(today);
    setNumber("");
    setReservation(null);
    setNumberDialogOpen(false);
    setMaterialPickerRow(null);
    setSupplierPickerRow(null);
    setRows(blankPaperRows());
    setEditing(null);
    setViewOnly(false);
    setError("");
  }

  function open(record: PaperRecord, readOnly: boolean) {
    reloadUnits();
    reloadMaterials();
    reloadSuppliers();
    setDate(record.date);
    setNumber(record.number);
    setReservation(null);
    setNumberDialogOpen(false);
    setMaterialPickerRow(null);
    setSupplierPickerRow(null);
    setRows(rowsFromPaper(record));
    setEditing(record);
    setViewOnly(readOnly);
    setError("");
    setNotice("");
    setTab("form");
  }

  function requestOpen(record: PaperRecord, readOnly: boolean) {
    if (dirty) setPending({ kind: "open", record, readOnly });
    else open(record, readOnly);
  }

  async function save() {
    if (lock.current || viewOnly || !loaded) return;
    setError("");
    setNotice("");
    if (
      !editing &&
      !numberMatchesDraft(
        reservation,
        number,
        date,
        reservation?.warehouseCode ?? "",
      )
    ) {
      setError("กรุณาจองเลขเอกสารใหม่ให้ตรงกับวันที่ก่อนบันทึก");
      return;
    }
    let input: PaperInput;
    try {
      input = buildPaperInput(date, number, rows);
      validatePaperSupplierSelection(
        input,
        editing,
        supplierLoad.status === "ready" ? supplierCodes : null,
      );
      validatePaperUnitSelection(
        input,
        editing,
        unitLoad.status === "ready" ? unitNames : null,
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "ข้อมูลไม่ถูกต้อง");
      return;
    }
    lock.current = true;
    setBusy(true);
    try {
      const saved = verifiedRecord(
        await readResponse<PaperRecord>(
          await writePaper(
            editing ? "PUT" : "POST",
            {
              ...input,
              version: editing?.version,
              ...(!editing ? { numberReservationId: reservation?.id } : {}),
            },
            editing?.id,
          ),
        ),
      );
      if (editing && saved.id !== editing.id)
        throw new Error("ข้อมูลตอบกลับไม่ตรงกับเอกสาร กรุณาโหลดใหม่");
      setRecords((prev) => [saved, ...prev.filter((r) => r.id !== saved.id)]);
      reset();
      setNotice(`บันทึกเอกสาร ${saved.number} สำเร็จ`);
      setHistoryKind("paper");
      setTab("history");
    } catch (e) {
      setError(e instanceof Error ? e.message : "บันทึกไม่สำเร็จ");
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  async function archive(record: PaperRecord) {
    if (lock.current || !loaded) return;
    lock.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const removed = await readResponse<{ id: string }>(
        await writePaper("DELETE", { version: record.version }, record.id),
      );
      if (removed.id !== record.id)
        throw new Error("ข้อมูลตอบกลับไม่ตรงกับเอกสาร กรุณาโหลดใหม่");
      setRecords((prev) => prev.filter((r) => r.id !== record.id));
      if (editing?.id === record.id) reset();
      setNotice(`ลบเอกสาร ${record.number} แล้ว`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "ลบเอกสารไม่สำเร็จ");
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  function confirm() {
    const action = pending;
    setPending(null);
    if (!action) return;
    if (action.kind === "new") {
      reset();
      setTab("form");
    } else if (action.kind === "open") open(action.record, action.readOnly);
    else void archive(action.record);
  }

  const disabled = busy || viewOnly;
  const filtered = filterPaperHistory(records, search, fromDate, toDate);
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const visibleRecords = filtered.slice(
    (currentPage - 1) * pageSize,
    currentPage * pageSize,
  );
  const selectedRecords = filtered.filter((record) =>
    selectedIds.includes(record.id),
  );
  const allVisibleSelected =
    visibleRecords.length > 0 &&
    visibleRecords.every((record) => selectedIds.includes(record.id));
  const someVisibleSelected = visibleRecords.some((record) =>
    selectedIds.includes(record.id),
  );

  function exportRecords(savedRecords: PaperRecord[]) {
    try {
      setError("");
      downloadPaperHistory(savedRecords);
    } catch {
      setError("ไม่สามารถนำออก Excel ได้ กรุณาลองใหม่");
    }
  }

  function change<K extends keyof PaperRow>(
    index: number,
    key: K,
    value: PaperRow[K],
  ) {
    setRows((previous) => updatePaperRow(previous, index, key, value));
  }

  function materialCell(row: PaperRow, index: number) {
    const displayValue = row.materialName || row.materialCode;
    const placeholder =
      materialLoad.status === "loading"
        ? "กำลังโหลด..."
        : materialLoad.status === "error"
          ? "โหลดไม่สำเร็จ"
          : "เลือกรหัสวัตถุดิบ";
    const tooltip = row.materialCode
      ? formatPaperMaterial(row.materialCode, row.materialName)
      : materialLoad.status === "error"
        ? materialLoad.message
        : placeholder;
    return (
      <TableCell className="nan-qc-inspection-cell">
        <button
          type="button"
          disabled={disabled || materialLoad.status === "loading"}
          aria-haspopup="dialog"
          aria-label={`รหัสวัตถุดิบ แถว ${index + 1}${displayValue ? `: ${displayValue}` : ""}`}
          title={tooltip}
          onClick={() => setMaterialPickerRow(index)}
          className="nan-qc-inspection-control flex min-w-0 items-center justify-between gap-2 border px-2 text-left transition outline-none focus-visible:border-[#9ec23a] focus-visible:ring-2 focus-visible:ring-[#9ec23a]/30 disabled:cursor-not-allowed"
        >
          <span
            className={`min-w-0 flex-1 truncate ${
              displayValue ? "text-[#172033]" : "text-[#64748b]"
            }`}
          >
            {displayValue || placeholder}
          </span>
          <span className="flex shrink-0 items-center border-l border-[#e2e8f0] pl-2 text-[#64748b]">
            <Search className="size-4" aria-hidden="true" />
          </span>
        </button>
      </TableCell>
    );
  }

  function supplierCell(row: PaperRow, index: number) {
    const supplierName = row.supplierCode
      ? supplierNameByCode.get(row.supplierCode)
      : undefined;
    const placeholder =
      supplierLoad.status === "loading"
        ? "กำลังโหลด..."
        : supplierLoad.status === "error"
          ? "โหลดไม่สำเร็จ"
          : "เลือกผู้ขาย";
    const tooltip = row.supplierCode
      ? supplierName
        ? `${row.supplierCode} · ${supplierName}`
        : row.supplierCode
      : supplierLoad.status === "error"
        ? supplierLoad.message
        : placeholder;
    return (
      <TableCell className="nan-qc-inspection-cell">
        <button
          type="button"
          disabled={disabled || supplierLoad.status === "loading"}
          aria-haspopup="dialog"
          aria-label={`รหัส Supplier แถว ${index + 1}${row.supplierCode ? `: ${row.supplierCode}` : ""}`}
          title={tooltip}
          onClick={() => setSupplierPickerRow(index)}
          className="nan-qc-inspection-control flex min-w-0 items-center justify-between gap-2 border px-2 text-left transition outline-none focus-visible:border-[#9ec23a] focus-visible:ring-2 focus-visible:ring-[#9ec23a]/30 disabled:cursor-not-allowed"
        >
          <span
            className={`min-w-0 flex-1 truncate ${
              row.supplierCode ? "text-[#172033]" : "text-[#64748b]"
            }`}
          >
            {row.supplierCode || placeholder}
          </span>
          <span className="flex shrink-0 items-center border-l border-[#e2e8f0] pl-2 text-[#64748b]">
            <Search className="size-4" aria-hidden="true" />
          </span>
        </button>
      </TableCell>
    );
  }

  function textCell(
    row: PaperRow,
    index: number,
    key: PaperField,
    label: string,
  ) {
    return (
      <TableCell className="nan-qc-inspection-cell">
        <Input
          disabled={disabled}
          maxLength={
            key === "note"
              ? 1000
              : key === "unit"
                ? 50
                : key === "quantity"
                  ? 19
                  : 100
          }
          aria-label={`${label} แถว ${index + 1}`}
          value={row[key]}
          onChange={(event) => change(index, key, event.target.value)}
          inputMode={key === "quantity" ? "decimal" : undefined}
          className="nan-qc-inspection-control w-full min-w-0 rounded-lg border-[#d1d5db] bg-white px-2 text-sm shadow-none focus-visible:border-[#9ec23a] focus-visible:ring-[#9ec23a]/30"
        />
      </TableCell>
    );
  }

  function unitCell(row: PaperRow, index: number) {
    const current = unitNames.includes(row.unit);
    const selected = current
      ? `unit:${row.unit}`
      : row.unit
        ? "__existing"
        : "__none";
    const unavailable = unitLoad.status !== "ready";
    const placeholder =
      unitLoad.status === "loading"
        ? "กำลังโหลด"
        : unitLoad.status === "error"
          ? "โหลดไม่สำเร็จ"
          : "เลือก";
    return (
      <TableCell className="nan-qc-inspection-cell">
        <Select
          disabled={disabled || unavailable}
          value={selected}
          onValueChange={(next) => {
            if (next === "__none") change(index, "unit", "");
            else {
              const name = unitNames.find((name) => `unit:${name}` === next);
              if (name !== undefined) change(index, "unit", name);
            }
          }}
        >
          <SelectTrigger
            size="sm"
            aria-label={`หน่วย แถว ${index + 1}`}
            title={
              unitLoad.status === "error"
                ? unitLoad.message
                : row.unit || placeholder
            }
            className="nan-qc-inspection-control w-full min-w-0 rounded-lg border-[#d1d5db] bg-white px-2 text-sm shadow-none focus-visible:border-[#9ec23a] focus-visible:ring-[#9ec23a]/30"
          >
            <SelectValue>{row.unit || placeholder}</SelectValue>
          </SelectTrigger>
          <SelectContent
            position="popper"
            align="start"
            className="min-w-36 rounded-lg border-[#e2e8f0] bg-white text-[#172033] shadow-lg"
          >
            {row.unit && !current && (
              <SelectItem value="__existing" disabled>
                {row.unit} (ค่าเดิม)
              </SelectItem>
            )}
            {unitNames.map((name) => (
              <SelectItem key={name} value={`unit:${name}`}>
                {name}
              </SelectItem>
            ))}
            <SelectItem value="__none">ล้างหน่วย</SelectItem>
          </SelectContent>
        </Select>
      </TableCell>
    );
  }

  const head =
    "nan-qc-inspection-head !h-auto !text-white !whitespace-normal text-center font-semibold";
  const selectedSupplierId =
    supplierPickerRow !== null
      ? selectableSuppliers.find(
          (item) => item.code === rows[supplierPickerRow]?.supplierCode,
        )?.id
      : undefined;

  return (
    <div
      className="nan-qc-paper min-w-0 space-y-4 text-sm text-[#172033]"
      style={{ fontFamily: "Arial, Helvetica, sans-serif" }}
    >
      {tab === "form" && editing && !viewOnly && (
        <DocumentEditBanner
          documentNumber={editing.number}
          unsaved={dirty}
          disabled={busy}
          onCancel={() => {
            reset();
            setTab("history");
          }}
        />
      )}
      <PageHeader
        title="ใบตรวจสอบคุณภาพวัตถุดิบ"
        description="จัดการเอกสารและประวัติการตรวจสอบคุณภาพวัตถุดิบ"
        actions={
          <DocumentViewActions
            showingForm={tab === "form"}
            disabled={busy}
            onCreate={() => {
              if (lock.current) return;
              if (dirty) {
                setPending({ kind: "new" });
                return;
              }
              reset();
              setTab("form");
            }}
            unsaved={dirty}
            onHistory={() => {
              if (lock.current) return;
              setTab("history");
            }}
          />
        }
      />
      {notice && (
        <p
          role="status"
          className="rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-green-800"
        >
          {notice}
        </p>
      )}
      {loadError && (
        <p
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-red-800"
        >
          {loadError} · กรุณาตรวจสอบ Migration และรีเฟรชหน้า
        </p>
      )}
      {!loaded && !loadError && (
        <p role="status" className="text-xs text-[#64748b]">
          กำลังโหลดข้อมูล...
        </p>
      )}
      {error && (
        <p
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-red-800"
        >
          {error}
        </p>
      )}
      {tab === "form" && (
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          {editing && viewOnly && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-white p-3">
              <span>
                รายละเอียดเอกสาร: {editing.number}
              </span>
              <div className="flex gap-2">
                {viewOnly && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setViewOnly(false)}
                  >
                    แก้ไข
                  </Button>
                )}
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  onClick={() => (dirty ? setPending({ kind: "new" }) : reset())}
                >
                  สร้างรายงานใหม่
                </Button>
              </div>
            </div>
          )}
          <Panel title="ส่วนหัวเอกสาร" icon={<FileText className="size-5" />}>
            <div className="grid gap-4 sm:grid-cols-2">
              <ThaiBuddhistDatePicker
                labelClassName="leading-none"
                label="วันที่ *"
                disabled={disabled}
                value={date}
                onChange={(value) => {
                  if (!editing && value !== date) {
                    setReservation(null);
                    setNumber("");
                  }
                  setDate(value);
                }}
              />
              <div className="grid gap-1.5 text-sm text-[#475569]">
                <label htmlFor="qc-paper-number">
                  เอกสารเลขที่ <span className="text-red-600">*</span>
                </label>
                <div className="flex min-w-0 gap-2">
                  <Input
                    id="qc-paper-number"
                    disabled={disabled}
                    readOnly
                    value={number}
                    placeholder="-"
                    maxLength={100}
                    className="min-w-0 flex-1 rounded-lg border-[#d1d5db] bg-white focus-visible:border-[#9ec23a] focus-visible:ring-[#9ec23a]/30"
                  />
                  {!editing && (
                    <DocumentNumberGeneratorDialog
                      type="qc_raw_material"
                      date={date}
                      open={numberDialogOpen}
                      onOpenChange={setNumberDialogOpen}
                      trigger={
                        <Button
                          type="button"
                          disabled={disabled || !loaded}
                          className="h-10 shrink-0 rounded-lg bg-[#173b63]! px-3 font-semibold text-white! shadow-none hover:bg-[#173b63]/90"
                        >
                          <FileText className="size-4" aria-hidden="true" />
                          สร้างเลขที่เอกสาร
                        </Button>
                      }
                      onApply={(value) => {
                        if (!canApplyNumberDate(date, value.documentDate))
                          throw new Error("วันที่เอกสารไม่ตรงกับเลขที่จอง");
                        setDate(value.documentDate);
                        setNumber(value.documentNo);
                        setReservation(value);
                        setError("");
                      }}
                    />
                  )}
                </div>
              </div>
            </div>
          </Panel>
          <Panel
            title="รายการตรวจสอบ"
            icon={<ClipboardList className="size-5" />}
          >
            {!viewOnly && materialLoad.status === "error" && (
              <div
                role="alert"
                className="mb-2 flex flex-wrap items-center gap-2 text-xs text-red-800"
              >
                <span>{materialLoad.message}</span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  onClick={reloadMaterials}
                >
                  โหลดรหัสวัตถุดิบใหม่
                </Button>
              </div>
            )}
            {!viewOnly && supplierLoad.status === "error" && (
              <div
                role="alert"
                className="mb-2 flex flex-wrap items-center gap-2 text-xs text-red-800"
              >
                <span>{supplierLoad.message}</span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  onClick={reloadSuppliers}
                >
                  โหลดข้อมูลผู้ขายใหม่
                </Button>
              </div>
            )}
            {!viewOnly && unitLoad.status === "error" && (
              <div
                role="alert"
                className="mb-2 flex flex-wrap items-center gap-2 text-xs text-red-800"
              >
                <span>{unitLoad.message}</span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  onClick={reloadUnits}
                >
                  โหลดหน่วยนับใหม่
                </Button>
              </div>
            )}
            <div
              className="nan-qc-inspection-grid max-w-full overflow-x-auto rounded-xl border border-[#e2e8f0]"
              role="region"
              aria-label="ตารางตรวจสอบวัตถุดิบ เลื่อนแนวนอนได้"
              tabIndex={0}
            >
              <Table className="nan-qc-inspection-table w-full table-fixed text-sm">
                <colgroup>
                  <col style={{ width: "5%" }} />
                  <col style={{ width: "16%" }} />
                  <col style={{ width: "13.5%" }} />
                  <col style={{ width: "7%" }} />
                  <col style={{ width: "6%" }} />
                  {paperChecks.map(({ key }) => (
                    <col key={key} style={{ width: "9.5%" }} />
                  ))}
                  <col style={{ width: "14.5%" }} />
                </colgroup>
                <TableHeader className="bg-[#173b63]">
                  <TableRow className="hover:bg-[#173b63]!">
                    <TableHead scope="col" rowSpan={2} className={head}>
                      ลำดับ
                    </TableHead>
                    <TableHead scope="col" rowSpan={2} className={head}>
                      รหัสวัตถุดิบ
                    </TableHead>
                    <TableHead scope="col" rowSpan={2} className={head}>
                      รหัส Supplier
                    </TableHead>
                    <TableHead scope="col" rowSpan={2} className={head}>
                      จำนวน
                    </TableHead>
                    <TableHead scope="col" rowSpan={2} className={head}>
                      หน่วย
                    </TableHead>
                    <TableHead scope="colgroup" colSpan={4} className={head}>
                      การตรวจสอบคุณภาพ
                    </TableHead>
                    <TableHead scope="col" rowSpan={2} className={head}>
                      หมายเหตุ
                    </TableHead>
                  </TableRow>
                  <TableRow className="hover:bg-[#173b63]!">
                    {paperChecks.map(({ key, label }) => (
                      <TableHead key={key} scope="col" className={head}>
                        {label}
                      </TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((row, index) => (
                    <TableRow key={index} className="nan-qc-inspection-row">
                      <TableHead
                        scope="row"
                        className="nan-qc-inspection-index h-auto! text-center font-medium text-[#172033]!"
                      >
                        <span>{index + 1}</span>
                      </TableHead>
                      {materialCell(row, index)}
                      {supplierCell(row, index)}
                      {textCell(row, index, "quantity", "จำนวน")}
                      {unitCell(row, index)}
                      {paperChecks.map(({ key, label }) => (
                        <TableCell key={key} className="nan-qc-inspection-cell">
                          <ResultPicker
                            disabled={disabled}
                            label={`${label} แถว ${index + 1}`}
                            value={row[key]}
                            onChange={(value) => change(index, key, value)}
                          />
                        </TableCell>
                      ))}
                      {textCell(row, index, "note", "หมายเหตุ")}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-2 rounded-lg bg-[#e8f0fb] px-3 py-2 text-sm font-medium text-[#173b63]">
              <Info className="size-4" aria-hidden="true" />
              {paperResults.map(({ value, symbol, label }) => (
                <span key={value}>
                  {symbol} = {label}
                </span>
              ))}
            </div>
          </Panel>
          <Panel title="รายชื่อผู้ลงนาม" icon={<Users className="size-5" />}>
            <p className="mb-2 text-xs text-[#64748b]">
              ยังไม่เปิดระบบลงนามและแจ้งเตือนอัตโนมัติ
            </p>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="rounded-xl border border-[#e2e8f0] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-semibold">ผู้ตรวจสอบคุณภาพ</h3>
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#fffbeb] px-2 py-1 text-xs font-medium text-[#b45309]">
                    <Clock className="size-3.5" aria-hidden="true" />
                    รอลงนาม
                  </span>
                </div>
                <p className="mt-3 text-xs leading-relaxed text-[#475569]">
                  รอเชื่อมระบบลงนามของผู้ตรวจสอบคุณภาพ
                </p>
              </div>
              <div className="rounded-xl border border-[#e2e8f0] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-semibold">รับทราบโดย</h3>
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#f1f5f9] px-2 py-1 text-xs font-medium text-[#475569]">
                    <Lock className="size-3.5" aria-hidden="true" />
                    รอลำดับก่อนหน้า
                  </span>
                </div>
                <p className="mt-3 text-xs leading-relaxed text-[#475569]">
                  รับทราบหลังผู้ตรวจสอบคุณภาพลงนาม (ยังไม่เปิดใช้งาน)
                </p>
              </div>
            </div>
          </Panel>
          <div className="flex flex-wrap items-center justify-end gap-3">
            {editing && viewOnly && <PaperPrintPreview record={editing} />}
            {!viewOnly && (
              <Button
                type="submit"
                disabled={busy || !loaded}
                className="rounded-lg bg-[#173b63]! px-5 text-white!"
              >
                <Save className="size-4" aria-hidden="true" />
                {busy ? "กำลังบันทึก..." : "บันทึก"}
              </Button>
            )}
          </div>
        </form>
      )}
      {tab === "history" && (
        <section className="nan-qc-history factory-itech-theme min-w-0 space-y-4">
          <div className="flex gap-2">
            <Button type="button" size="sm" variant={historyKind === "paper" ? "default" : "outline"}
              onClick={() => setHistoryKind("paper")}>ฟอร์มใหม่</Button>
            <Button type="button" size="sm" variant={historyKind === "legacy" ? "default" : "outline"}
              onClick={() => { setLegacyMounted(true); setHistoryKind("legacy"); }}>เอกสารรูปแบบเดิม</Button>
          </div>
          {historyKind === "paper" && (
            <div className="min-w-0 space-y-4">
              <HistoryFilterBar
                title="ประวัติใบตรวจสอบคุณภาพวัตถุดิบ"
                filteredCount={filtered.length}
                totalCount={records.length}
                search={search}
                from={fromDate}
                to={toDate}
                pageSize={pageSize}
                pageSizeOptions={[10, 20, 50, 100]}
                searchPlaceholder="ค้นหา (เอกสาร/Supplier/รหัสหรือชื่อวัตถุดิบ)"
                onSearchChange={(value) => {
                  setSearch(value);
                  setPage(1);
                  setSelectedIds([]);
                }}
                onFromChange={(value) => {
                  setFromDate(value);
                  setPage(1);
                  setSelectedIds([]);
                }}
                onToChange={(value) => {
                  setToDate(value);
                  setPage(1);
                  setSelectedIds([]);
                }}
                onPageSizeChange={(value) => {
                  setPageSize(value);
                  setPage(1);
                }}
                onClear={() => {
                  setSearch("");
                  setFromDate("");
                  setToDate("");
                  setPage(1);
                  setSelectedIds([]);
                }}
              />
              {selectedRecords.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span>เลือก {selectedRecords.length} เอกสาร</span>
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      type="button"
                      variant="outline"
                      onClick={() => exportRecords(selectedRecords)}
                    >
                      <FileSpreadsheet />
                      นำออก Excel
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => setSelectedIds([])}
                    >
                      ล้างการเลือก
                    </Button>
                  </div>
                </div>
              )}
              <FactoryDataTable
                variant="history"
                rows={visibleRecords}
                rowKey={(record) => record.id}
                rowState={(record) =>
                  selectedIds.includes(record.id) ? "selected" : undefined
                }
                minWidth={1060}
                state={!loaded && !loadError ? "loading" : "normal"}
                emptyMessage={loadError ? "โหลดข้อมูลไม่สำเร็จ" : "ไม่พบเอกสาร"}
                columns={[
                  {
                    key: "select",
                    label: "เลือก",
                    width: 64,
                    header: (
                      <Checkbox
                        aria-label="เลือกเอกสารทั้งหมดในหน้านี้"
                        disabled={!visibleRecords.length || busy}
                        checked={
                          allVisibleSelected
                            ? true
                            : someVisibleSelected
                              ? "indeterminate"
                              : false
                        }
                        onCheckedChange={(value) =>
                          setSelectedIds((previous) =>
                            value === true
                              ? [
                                  ...new Set([
                                    ...previous,
                                    ...visibleRecords.map((record) => record.id),
                                  ]),
                                ]
                              : previous.filter(
                                  (id) =>
                                    !visibleRecords.some(
                                      (record) => record.id === id,
                                    ),
                                ),
                          )
                        }
                        className="rounded-sm border-white bg-white text-[#173b63]"
                      />
                    ),
                    textOverflow: "wrap",
                    render: (record) => (
                      <Checkbox
                        aria-label={`เลือกเอกสาร ${record.number}`}
                        checked={selectedIds.includes(record.id)}
                        disabled={busy}
                        onCheckedChange={(value) =>
                          setSelectedIds((previous) =>
                            value === true
                              ? [...new Set([...previous, record.id])]
                              : previous.filter((id) => id !== record.id),
                          )
                        }
                        className="rounded-sm"
                      />
                    ),
                  },
                  {
                    key: "number",
                    label: "#",
                    width: 64,
                    textOverflow: "wrap",
                    render: (record) =>
                      (currentPage - 1) * pageSize +
                      visibleRecords.indexOf(record) +
                      1,
                  },
                  {
                    key: "document_no",
                    label: "เลขที่เอกสาร",
                    width: 160,
                    textOverflow: "wrap",
                    render: (record) => (
                      <Button
                        type="button"
                        variant="ghost"
                        className="h-auto px-0 py-0 text-[#173b63] hover:underline"
                        disabled={busy}
                        onClick={() => requestOpen(record, true)}
                      >
                        {record.number}
                      </Button>
                    ),
                  },
                  {
                    key: "date",
                    label: "วันที่",
                    width: 130,
                    textOverflow: "wrap",
                    render: (record) => formatThaiDate(record.date),
                  },
                  {
                    key: "material_code",
                    label: "รหัสวัตถุดิบ",
                    width: 220,
                    textOverflow: "wrap",
                    render: (record) => {
                      const unique = Array.from(
                        new Map(
                          record.lines.map((line) => [
                            `${line.materialCode}\0${line.materialName}`,
                            {
                              code: line.materialCode,
                              name: line.materialName,
                            },
                          ]),
                        ).values(),
                      );
                      return (
                        <div className="space-y-1 text-left">
                          {unique.map((item) => (
                            <div
                              key={`${item.code}\0${item.name}`}
                              className="leading-snug"
                            >
                              <p className="font-medium text-[#172033]">
                                {item.code}
                              </p>
                              {item.name && (
                                <p className="text-xs text-[#64748b]">
                                  {item.name}
                                </p>
                              )}
                            </div>
                          ))}
                        </div>
                      );
                    },
                  },
                  {
                    key: "supplier_code",
                    label: "รหัส Supplier",
                    width: 160,
                    textOverflow: "wrap",
                    render: (record) =>
                      [
                        ...new Set(
                          record.lines.map((line) => line.supplierCode),
                        ),
                      ].join(", "),
                  },
                  {
                    key: "line_count",
                    label: "จำนวนรายการ",
                    width: 120,
                    textOverflow: "wrap",
                    render: (record) => record.lines.length,
                  },
                  {
                    key: "actions",
                    label: "จัดการ",
                    width: 140,
                    render: (record) => (
                      <DocumentHistoryActions
                        label={`จัดการ ${record.number}`}
                        disabled={busy || printRecord !== null}
                        onView={() => requestOpen(record, true)}
                        onPrint={() => {
                          setError("");
                          setPrintRecord((previous) => previous ?? record);
                        }}
                        onEdit={() => requestOpen(record, false)}
                        onExport={() => exportRecords([record])}
                        onDelete={() => setPending({ kind: "archive", record })}
                      />
                    ),
                  },
                ]}
                pagination={
                  <Pagination
                    page={currentPage}
                    pageSize={pageSize}
                    total={filtered.length}
                    onChange={setPage}
                  />
                }
              />
            </div>
          )}
        </section>
      )}
      {materialPickerRow !== null && (
        <PurchasingPickerDialog
          title={`เลือกรหัสวัตถุดิบ (แถว ${materialPickerRow + 1})`}
          description="ดึงข้อมูลที่เปิดใช้งานจากทะเบียนรหัสวัตถุดิบ RM (stock_raw_material_codes)"
          rows={materialRows}
          loading={materialLoad.status === "loading"}
          error={materialLoad.status === "error" ? materialLoad.message : ""}
          selectedId={rows[materialPickerRow]?.materialCode || undefined}
          onClose={() => setMaterialPickerRow(null)}
          onClear={() => {
            setRows((previous) =>
              previous.map((item, index) =>
                index === materialPickerRow
                  ? { ...item, materialCode: "", materialName: "" }
                  : item,
              ),
            );
            setMaterialPickerRow(null);
          }}
          onSelect={(selected) => {
            setRows((previous) =>
              previous.map((item, index) =>
                index === materialPickerRow
                  ? {
                      ...item,
                      materialCode: selected.item.code,
                      materialName: selected.item.name,
                    }
                  : item,
              ),
            );
            setMaterialPickerRow(null);
          }}
        />
      )}
      {supplierPickerRow !== null && (
        <PurchasingPickerDialog
          title={`เลือกผู้ขาย (แถว ${supplierPickerRow + 1})`}
          description="ดึงข้อมูลผู้ขายที่เปิดใช้งานจากหน้าตั้งค่าระบบ (ผู้ขาย)"
          rows={supplierRows}
          loading={supplierLoad.status === "loading"}
          error={supplierLoad.status === "error" ? supplierLoad.message : ""}
          selectedId={selectedSupplierId}
          onClose={() => setSupplierPickerRow(null)}
          onClear={() => {
            change(supplierPickerRow, "supplierCode", "");
            setSupplierPickerRow(null);
          }}
          onSelect={(selected) => {
            change(supplierPickerRow, "supplierCode", selected.item.code);
            setSupplierPickerRow(null);
          }}
        />
      )}
      {printRecord && (
        <PaperPrintRequest
          key={printRecord.id}
          record={printRecord}
          onFinish={(message) => {
            setPrintRecord(null);
            if (message) setError(message);
          }}
        />
      )}
      {legacyMounted && (
        <div hidden={tab !== "history" || historyKind !== "legacy"}>
          {children}
        </div>
      )}
      <ConfirmDialog
        live
        variant="destructive"
        open={pending?.kind === "archive"}
        onOpenChange={(open) => { if (!open) setPending(null); }}
        title="ต้องการลบเอกสารนี้หรือไม่?"
        description={`คุณกำลังจะลบเอกสารเลขที่ ${pending?.kind === "archive" ? pending.record.number : ""}\nการลบนี้จะนำเอกสารออกจากประวัติ`}
        onConfirm={confirm}
      />
      <AlertDialog
        open={pending !== null && pending.kind !== "archive"}
        onOpenChange={(open) => {
          if (!open) setPending(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              แทนที่ข้อมูลที่ยังไม่บันทึก?
            </AlertDialogTitle>
            <AlertDialogDescription>
              ข้อมูลในฟอร์มปัจจุบันที่ยังไม่ได้บันทึกจะถูกแทนที่
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>ยกเลิก</AlertDialogCancel>
            <AlertDialogAction onClick={confirm}>ยืนยัน</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

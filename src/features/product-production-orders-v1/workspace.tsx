"use client";

import { useId, useRef, useState } from "react";
import { AlertCircle, FileSpreadsheet, Printer, Search } from "lucide-react";
import { Button } from "@/src/components/ui/button";
import { ConfirmDialog } from "@/src/components/factory/confirm-dialog";
import { DocumentNumberGeneratorDialog } from "@/src/components/factory/document-number-generator";
import type { NumberReservation } from "@/src/lib/document-number/contract";
import { DocumentEditBanner } from "@/src/components/factory/document-edit-banner";
import { DocumentHistoryActions } from "@/src/components/factory/row-action-menu";
import ThaiBuddhistDatePicker from "@/src/components/ui/thai-buddhist-date-picker";
import { formatThaiDate, todayInBangkok } from "@/src/lib/date/thai-date";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/src/components/ui/dialog";
import { Input } from "@/src/components/ui/input";
import { Label } from "@/src/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/src/components/ui/table";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/src/components/ui/alert-dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/src/components/ui/select";
import { Textarea } from "@/src/components/ui/textarea";
import { PageHeader, DocumentViewActions, HistoryFilterBar, Pagination } from "@/src/components/factory/patterns";
import type { Formula } from "../bom/bom-domain";
import { useBOM } from "../bom/bom-provider";
import { productionRequest, useProductionV1Data } from "../production-flow/production-v1-client";
import { isOutputAmount, outputUnitOf, plannedUnitOf } from "./order-unit";
import { isBlankMaterial, materialsError, materialsFromFormula, materialsFromOrder, materialsInput, padMaterials, replaceFormulaRows, type MaterialRow } from "./order-materials";
import { OrderMaterialsTable, OrderPackagingTable } from "./order-materials-table";
import { OrderFormulaPicker } from "./order-formula-picker";
import type { ProductionOrderV1 } from "./types";
import { ProductionOrderPrint } from "./production-order-print";
import { ProductionFormulaDocument } from "../production-flow/production-formula-sheet";
import { MasterSelect } from "@/src/features/master-data/master-select";
import { productionOrderV1Export } from "./production-order-export";
import { useHistorySelection } from "@/src/components/factory/history-selection";

type ManagedProductionOrder = ProductionOrderV1 & { revision?: string };


type Signers = {
  preparedBy: string;
  qaOfficer: string;
  productionOfficer: string;
  manager: string;
};

const signerFields: Array<{ key: keyof Signers; label: string }> = [
  { key: "preparedBy", label: "ผู้ออกใบสั่งผลิต" },
  { key: "qaOfficer", label: "ฝ่ายตรวจสอบคุณภาพ" },
  { key: "productionOfficer", label: "ฝ่ายผลิต" },
  { key: "manager", label: "ผู้จัดการ" },
];


const historyColumns = [
  "เลขที่เอกสาร",
  "โรงงานผลิต",
  "วันที่ผลิต",
  "ผลิตปุ๋ย",
  "จำนวน",
  "ผลิตแล้ว",
  "จัดการ",
];

const number = (value: number, digits = 0) => value.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: 3 });
/** The amount as typed: a multiple of the formula, or the output itself in older orders. */
function orderAmount(order: ProductionOrderV1) {
  const line = order.sheet.lines[0];
  return isOutputAmount(Number(order.amount), line) ? `${number(line.plannedQuantity)} ${plannedUnitOf(line)}` : `${order.amount} เท่า`;
}

function quantity(value: string): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

function Field({
  label,
  value,
  onChange,
  type = "text",
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: React.HTMLInputTypeAttribute;
  placeholder?: string;
}) {
  const id = useId();
  // NAN_PRODUCTION_V1_THAI_DATE: keep ISO values, render Buddhist calendar.
  if (type === "date") {
    return (
      <div className="min-w-0 [&>div>label]:leading-none">
        <ThaiBuddhistDatePicker labelClassName="leading-none" label={label} value={value} onChange={onChange} placeholder={placeholder} />
      </div>
    );
  }
  return (
    <div className="min-w-0 space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        type={type}
        value={value}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}

function DocumentSection({
  title,
  subtitle,
  action,
  children,
}: {
  title: React.ReactNode;
  subtitle?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-gray-200 px-4 py-3">
        <div>
          <h2 className="font-semibold text-[#1e3868]">{title}</h2>
          {subtitle ? (
            <p className="mt-1 text-xs text-gray-500">{subtitle}</p>
          ) : null}
        </div>
        {action}
      </div>
      <div className="p-4">{children}</div>
    </section>
  );
}

export function ProductProductionOrdersV1Workspace() {
  const [tab, setTab] = useState("history");
  const [date, setDate] = useState<string>(() => todayInBangkok());
  const [location, setLocation] = useState("");
  const [draftBaseline, setDraftBaseline] = useState({ date, location, materials: "" });
  const [formula, setFormula] = useState("");
  const [mixingReference, setMixingReference] = useState("");
  const { state: bom, ingredientOptions, loading: formulasLoading, error: formulasError } = useBOM();
  const { data, loading, error, refresh } = useProductionV1Data<{ documents: ManagedProductionOrder[]; produced: Record<string, number> }>("order");
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [stockWarning, setStockWarning] = useState("");
  const [saveError, setSaveError] = useState("");
  const [page, setPage] = useState(1);
  const [view, setView] = useState<ManagedProductionOrder | null>(null);
  const [editing, setEditing] = useState<ManagedProductionOrder | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ManagedProductionOrder | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [switchTo, setSwitchTo] = useState<ManagedProductionOrder | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [printRecord, setPrintRecord] = useState<ManagedProductionOrder | null>(null);
  const printBusy = useRef(false);
  const [amount, setAmount] = useState("");
  const [materials, setMaterials] = useState<MaterialRow[]>(() => padMaterials([]));
  const [note, setNote] = useState("");
  const [signers, setSigners] = useState<Signers>({
    preparedBy: "",
    qaOfficer: "",
    productionOfficer: "",
    manager: "",
  });
  const [historySearch, setHistorySearch] = useState("");
  const [historyFrom, setHistoryFrom] = useState("");
  const [historyTo, setHistoryTo] = useState("");
  const [pageSize, setPageSize] = useState("10");
  const [docNumberOpen, setDocNumberOpen] = useState(false);
  const [prdReservation, setPrdReservation] = useState<(NumberReservation & { docNo: string }) | null>(null);
  const prdBusy = false;
  const [formulaOpen, setFormulaOpen] = useState(false);
  const [referenceOpen, setReferenceOpen] = useState(false);
  const [referenceSearch, setReferenceSearch] = useState("");
  const [referenceDate, setReferenceDate] = useState("");
  const [importOpen, setImportOpen] = useState(false);
  const formulaOptions = bom.formulas.filter((row) => row.status === "ACTIVE").flatMap((row) => {
    const product = bom.masters.find((master) => master.id === row.masterId);
    return product ? [{ row, product }] : [];
  });
  const selectedFormula = formulaOptions.find(({ row }) => row.id === formula);
  const planned = quantity(amount);
  // Before an amount is typed, the tables show the quantities of the BOM as they are.
  const shownAmount = planned || 1;
  const savedLine = editing && formula === editing.formulaId ? editing.sheet.lines[0] : null;
  // An unchanged formula keeps the unit and output stored with the order, even if the BOM was edited later.
  const unit = savedLine ? plannedUnitOf(savedLine) : outputUnitOf(selectedFormula?.row.unit ?? "");
  const formulaOutput = editing && savedLine ? savedLine.plannedQuantity / Number(editing.amount) : selectedFormula?.row.batchSize ?? 0;
  const packaging = editing && savedLine
    ? materialsFromOrder(savedLine.packaging, Number(editing.amount))
    : selectedFormula ? materialsFromFormula({ ...selectedFormula.row, ingredients: selectedFormula.row.packaging }, bom.masters) : [];
  const productId = bom.formulas.find((row) => row.id === formula)?.masterId ?? selectedFormula?.product.id;
  const versions = formulaOptions.filter(({ product }) => product.id === productId)
    .map(({ row, product }) => ({ id: row.id, label: `${row.version}${product.defaultFormulaId === row.id ? " (ค่าเริ่มต้น)" : ""}` }));
  // The version stored in an order stays selectable even after it is retired from the BOM.
  if (savedLine && !versions.some((row) => row.id === formula)) versions.unshift({ id: formula, label: savedLine.formulaVersion });
  function chooseFormula(next: string, row?: Formula) {
    if (!next) return;
    setFormula(next);
    if (editing && next === editing.formulaId)
      setMaterials((current) => replaceFormulaRows(current, materialsFromOrder(editing.sheet.lines[0].ingredients, Number(editing.amount))));
    else if (row) setMaterials((current) => replaceFormulaRows(current, materialsFromFormula(row, bom.masters)));
  }
  function changeAmount(value: string) {
    setAmount(value);
    // Usage follows the output again, except in a row whose quantity is still invalid.
    setMaterials((current) => current.map((row) => row.perUnit === null ? row : { ...row, text: null }));
  }
  const filtered = (data?.documents ?? []).filter((order) =>
    (!historyFrom || order.date >= historyFrom) && (!historyTo || order.date <= historyTo) &&
    `${order.documentNumber} ${order.location} ${order.sheet.lines[0].productName}`.toLowerCase().includes(historySearch.trim().toLowerCase()),
  );
  const historyPages = Math.max(1, Math.ceil(filtered.length / Number(pageSize)));
  const currentPage = Math.min(page, historyPages);
  const visibleOrders = filtered.slice((currentPage - 1) * Number(pageSize), currentPage * Number(pageSize));
  const historyPicker = useHistorySelection(
    { ...productionOrderV1Export(data?.produced ?? {}), allRows: filtered },
    visibleOrders,
    (order) => order.id,
  );
  const historyDateError = Boolean(historyFrom && historyTo && historyFrom > historyTo);
  const activeHistoryFilter = Boolean(historySearch || historyFrom || historyTo);

  const hasUnsavedChanges = editing
    ? date !== editing.date || location !== editing.location || formula !== editing.formulaId || amount !== editing.amount ||
      note !== editing.note || mixingReference !== editing.mixingReference || JSON.stringify(materials) !== draftBaseline.materials ||
      (Object.keys(signers) as (keyof Signers)[]).some((key) => signers[key] !== editing.signers[key])
    : Boolean(prdReservation || date !== draftBaseline.date || location !== draftBaseline.location || formula || amount ||
      materials.some((row) => !isBlankMaterial(row)) || note || mixingReference || Object.values(signers).some(Boolean));

  function resetOrderForm() {
    const today = todayInBangkok();
    setDraftBaseline({ date: today, location: "", materials: "" });
    setEditing(null); setDate(today); setLocation("");
    setPrdReservation(null);
    setFormula(""); setAmount(""); setMaterials(padMaterials([])); setNote(""); setMixingReference("");
    setSigners({ preparedBy: "", qaOfficer: "", productionOfficer: "", manager: "" });
  }

  function beginEdit(order: ManagedProductionOrder) {
    if (saving || deleting || prdBusy) return;
    // Do not silently discard unfinished data or a reserved number.
    if (editing || hasUnsavedChanges) setSwitchTo(order);
    else openForEdit(order);
  }

  function openForEdit(order: ManagedProductionOrder) {
    const orderMaterials = padMaterials(materialsFromOrder(order.sheet.lines[0].ingredients, Number(order.amount)));
    setDraftBaseline({ date: order.date, location: order.location, materials: JSON.stringify(orderMaterials) });
    setEditing(order); setDate(order.date); setLocation(order.location); setFormula(order.formulaId);
    setAmount(order.amount); setMaterials(orderMaterials); setNote(order.note); setMixingReference(order.mixingReference);
    setSigners({ ...order.signers }); setPrdReservation(null);
    setSaveError(""); setNotice(""); setStockWarning(""); setTab("form");
  }

  function cancelEdit() {
    if (saving) return;
    resetOrderForm(); setSaveError(""); setTab("history");
  }

  async function confirmDelete() {
    if (!deleteTarget || deleting || saving) return;
    setDeleting(true); setDeleteError("");
    try {
      await productionRequest<{ id: string; documentNumber: string }>("order", {
        action: "delete", id: deleteTarget.id, expectedRevision: deleteTarget.revision ?? deleteTarget.createdAt,
      });
      if (editing?.id === deleteTarget.id) resetOrderForm();
      setStockWarning(""); setNotice(`ลบ ${deleteTarget.documentNumber} แล้ว${deleteTarget.stockPostings?.length ? " และคืนสต๊อกวัตถุดิบแล้ว" : ""}`); setDeleteTarget(null); refresh();
    } catch (issue) { setDeleteError(issue instanceof Error ? issue.message : "ลบเอกสารไม่สำเร็จ"); }
    finally { setDeleting(false); }
  }

  function openOrderDetails(order: ManagedProductionOrder) {
    setView(order);
  }

  function printOrder(order: ManagedProductionOrder) {
    if (printBusy.current) return;
    printBusy.current = true;
    setView(null);
    setPrintRecord(order);
  }

  function finishPrint(error?: string) {
    printBusy.current = false;
    setPrintRecord(null);
    if (error) setSaveError(error);
  }

  async function save() {
    if (saving || prdBusy) return;
    if (!editing && !prdReservation) { setSaveError("กรุณาสร้างและยืนยันใช้เลข PRD ก่อนบันทึก"); return; }
    if (editing && date.slice(0, 7) !== editing.date.slice(0, 7)) { setSaveError("แก้ไขวันที่ข้ามเดือนหรือปีของเลข PRD เดิมไม่ได้"); return; }
    if (!editing && prdReservation && Date.parse(prdReservation.expiresAt) <= Date.now()) {
      setPrdReservation(null); setSaveError("เลข PRD หมดอายุ กรุณาสร้างเลขใหม่"); return;
    }
    if (!formula) { setSaveError("กรุณาเลือกสูตรก่อนบันทึก"); return; }
    if (!planned) { setSaveError("ปริมาณการผลิตต้องมากกว่า 0"); return; }
    const materialIssue = materialsError(materials, planned);
    if (materialIssue) { setSaveError(materialIssue); return; }
    setSaving(true);
    setSaveError("");
    setNotice(""); setStockWarning("");
    try {
      // Machine-line rows are no longer entered here; an older order keeps the ones it already has.
      const row = { date, location, formulaId: formula, amount, note, mixingReference, rows: editing?.rows ?? [], signers,
        materials: materialsInput(materials, planned) };
      const result = await productionRequest<ManagedProductionOrder>("order", editing ? {
        action: "edit", id: editing.id, expectedRevision: editing.revision ?? editing.createdAt, row,
      } : {
        action: "save", row: { ...row, documentNumber: prdReservation?.documentNo, numberReservationId: prdReservation?.id },
      });
      setStockWarning(result.stockShort?.length ? `สต๊อกวัตถุดิบไม่พอ (บันทึกแล้ว ยอดคงเหลือติดลบ): ${result.stockShort.join(", ")}` : "");
      const issued = result.stockPostings?.length ?? 0;
      const skipped = (result.stockSkipped ?? []).map((item) => `${item.name} (${item.reason})`).join(", ");
      setNotice([`${editing ? "แก้ไข" : "บันทึก"} ${result.documentNumber} แล้ว`, issued ? `ตัดสต๊อกวัตถุดิบ ${issued} รายการ` : "",
        skipped ? `ไม่ได้ตัดสต๊อก: ${skipped}` : ""].filter(Boolean).join(" · "));
      if (editing) resetOrderForm();
      else {
        setDraftBaseline({ date, location, materials: "" });
        setPrdReservation(null);
        setFormula(""); setAmount(""); setMaterials(padMaterials([])); setNote(""); setMixingReference("");
        setSigners({ preparedBy: "", qaOfficer: "", productionOfficer: "", manager: "" });
      }
      setTab("history");
      refresh();
    } catch (issue) { setSaveError(issue instanceof Error ? issue.message : "บันทึกไม่สำเร็จ"); }
    finally { setSaving(false); }
  }

  return (
    <div className="min-w-0 pb-10 text-[#1e3868]">
      {/* <PageHeader title="ใบสั่งผลิตสินค้า" description="จัดทำและติดตามใบสั่งผลิตสินค้า" /> */}
      {notice && <p role="status" className="mb-4 text-sm">{notice}</p>}
      {stockWarning && <p role="alert" className="mb-4 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">{stockWarning}</p>}
      {saveError && <p role="alert" className="mb-4 text-sm text-danger">{saveError}</p>}
      {error && <div className="mb-4 flex items-center gap-2"><p role="alert">{error}</p><Button className="factory-itech-button-primary" onClick={refresh}>ลองใหม่</Button></div>}
      {editing && (
        <div className="mb-5"><DocumentEditBanner
          documentNumber={editing.documentNumber}
          onCancel={() => setCancelling(true)}
          disabled={saving || deleting}
        /></div>
      )}
      <PageHeader
        title="ใบสั่งผลิตสินค้า"
        description="จัดการเอกสารใบสั่งผลิตสินค้า"
        actions={
          <DocumentViewActions
            showingForm={tab === "form"}
            disabled={loading || saving || deleting || prdBusy}
            onCreate={() => setTab("form")}
            unsaved={hasUnsavedChanges}
            onHistory={() => setTab("history")}
          />
        }
      />
      <div className="min-w-0 space-y-4">
        {tab === "form" && (<div className="min-w-0 space-y-4">
          <DocumentSection
            title={editing ? `แก้ไขใบสั่งงาน ${editing.documentNumber}` : "ใบสั่งงาน"}
            subtitle="ข้อมูลหัวเอกสารและแผนการผลิต"
            action={
              <Button
                type="button"
                className="h-9 factory-itech-button-primary"
                disabled={Boolean(editing)}
                onClick={() => setImportOpen(true)}
              >
                <FileSpreadsheet className="size-4" aria-hidden="true" />
                นำเข้า Excel
              </Button>
            }
          >
            <div className="grid grid-cols-1 gap-4 md:grid-cols-8">
              <Field label="วันที่ผลิต" type="date" value={date} onChange={(value) => { if (value !== date) { setPrdReservation(null); } setDate(value); }} />
              <div className="min-w-0 space-y-2 md:col-span-2">
                <Label>เลขที่เอกสาร</Label>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <Input value={editing?.documentNumber ?? prdReservation?.documentNo ?? ""} readOnly placeholder="กรุณาสร้างเลข PRD" className="min-w-0 flex-1 bg-muted/40" />
                  <Button
                    type="button"
                    variant="outline"
                    className="factory-itech-button-outline"
                    disabled={prdBusy || saving || Boolean(editing)}
                    onClick={() => { if (prdReservation) setPrdReservation(null); else setDocNumberOpen(true); }}
                  >
                    {editing ? "เลขเดิม" : prdReservation ? "ล้างเลข PRD" : "สร้างเลข PRD"}
                  </Button>
                </div>
              </div>
              <div className="min-w-0 self-start">
                <MasterSelect
                  kind="sites"
                  label="สถานที่"
                  value={location}
                  onChange={setLocation}
                  optional={false}
                />
              </div>
              <div className="min-w-0 space-y-2 md:col-span-2">
                <Label>สูตร</Label>
                <div className="flex gap-2">
                  <Input
                    value={editing && formula === editing.formulaId ? `${editing.sheet.lines[0].productName} · ${editing.sheet.lines[0].formulaCode}` : selectedFormula ? `${selectedFormula.product.name} · ${selectedFormula.row.code}` : ""}
                    readOnly
                    placeholder="ค้นหาสูตรปุ๋ย"
                  />
                  <Button className="factory-itech-button-outline"
                    type="button"
                    variant="outline"
                    size="icon"
                    onClick={() => setFormulaOpen(true)}
                    aria-label="ค้นหาสูตรปุ๋ย"
                    title="ค้นหาสูตรปุ๋ย"
                  >
                    <Search className="size-4" />
                  </Button>
                </div>
              </div>
              <div className="min-w-0 space-y-2">
                <Label htmlFor="production-order-version">เวอร์ชัน BOM</Label>
                <Select value={formula} disabled={saving || !versions.length} onValueChange={(id) => chooseFormula(id, formulaOptions.find(({ row }) => row.id === id)?.row)}>
                  <SelectTrigger id="production-order-version" className="w-full"><SelectValue placeholder="เลือกสูตรก่อน" /></SelectTrigger>
                  <SelectContent>{versions.map((row) => <SelectItem key={row.id} value={row.id}>{row.label}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <Field
                label="ปริมาณการผลิต"
                type="number"
                value={amount}
                onChange={changeAmount}
                placeholder="0.000"
              />
              {/* <div className="min-w-0 space-y-2 md:col-span-8">
                <Label>อ้างอิงเอกสาร ใบรายงานผสมปุ๋ยผง</Label>
                <div className="flex flex-col gap-2 lg:flex-row">
                  <Input
                    value={mixingReference}
                    onChange={(event) => setMixingReference(event.target.value)}
                    placeholder="กรอกเลขที่ใบรายงานผสมปุ๋ยผง (ถ้ามี)"
                    className="min-w-0 flex-1 bg-muted/40"
                  />
                  <Button
                    type="button"
                    className="factory-itech-button-primary"
                    onClick={() => setReferenceOpen(true)}
                  >
                    <Link2 className="size-4" aria-hidden="true" />
                    ผูกกับ ใบรายงานผสมปุ๋ยผง
                  </Button>
                  <Button className="factory-itech-button-outline" type="button" variant="outline" disabled={!mixingReference} onClick={() => setMixingReference("")}>ล้างเลขอ้างอิง</Button>
                </div>
              </div> */}
            </div>
          </DocumentSection>

          <DocumentSection title="รายการเบิกวัตถุดิบ" subtitle={savedLine || selectedFormula
            ? `จากสูตร ${savedLine?.formulaCode ?? selectedFormula?.row.code} เวอร์ชัน ${savedLine?.formulaVersion ?? selectedFormula?.row.version} · แก้ไข เพิ่ม หรือลบได้`
            : "เลือกสูตรเพื่อดึงรายการย่อยจาก BOM"}>
            <OrderMaterialsTable
              rows={materials} setRows={setMaterials} output={shownAmount} formulaOutput={formulaOutput} outputUnit={unit}
              stock={ingredientOptions} stockLoading={formulasLoading} disabled={saving}
            />
            {!planned && (savedLine || selectedFormula) && <p role="status" className="mt-2 text-sm text-muted-foreground">แสดงปริมาณตามสูตร BOM กรอกปริมาณการผลิตก่อนบันทึก</p>}
            <OrderPackagingTable rows={packaging} output={shownAmount} />
          </DocumentSection>

          <DocumentSection title="หมายเหตุ">
            <div>
              <Label htmlFor="production-order-note" className="sr-only">หมายเหตุ</Label>
              <Textarea
                id="production-order-note"
                value={note}
                onChange={(event) => setNote(event.target.value)}
                placeholder="พิมพ์ข้อความที่นี่..."
                className="min-h-28 resize-y"
              />
            </div>
          </DocumentSection>

          <DocumentSection title="รายชื่อผู้ลงนาม">
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
              {signerFields.map((field) => (
                <div key={field.key} className="space-y-3 rounded-xl border p-4">
                  <Label htmlFor={`signer-${field.key}`}>{field.label}</Label>
                  <Input
                    id={`signer-${field.key}`}
                    value={signers[field.key]}
                    onChange={(event) =>
                      setSigners((current) => ({ ...current, [field.key]: event.target.value }))
                    }
                    placeholder="ชื่อ-สกุล"
                  />
                </div>
              ))}
            </div>
          </DocumentSection>

          <div className="flex flex-col gap-3 rounded-xl border bg-card p-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="flex items-start gap-2 text-sm text-muted-foreground">
              <AlertCircle className="mt-0.5 size-4 shrink-0" />
              {editing ? "แก้ไขข้อมูลโดยใช้เลข PRD เดิม (วันที่ต้องอยู่ในเดือนและปีเดิม)" : "กรุณายืนยันใช้เลข PRD ก่อนบันทึก (เลขจองมีอายุ 24 ชั่วโมง)"}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button type="button" disabled={saving || prdBusy || ((!editing || formula !== editing.formulaId) && (formulasLoading || Boolean(formulasError)))} onClick={() => void save()} className="h-10 px-6 factory-itech-button-primary">
                {saving ? "กำลังบันทึก…" : editing ? "บันทึกการแก้ไข" : "บันทึก"}
              </Button>
            </div>
          </div>
        </div>)}

        {tab === "history" && (<div className="min-w-0">
          <div className="factory-itech-theme min-w-0 space-y-4">
            <HistoryFilterBar
              title="ประวัติใบสั่งผลิตสินค้า"
              filteredCount={filtered.length}
              totalCount={data?.documents.length ?? 0}
              search={historySearch}
              from={historyFrom}
              to={historyTo}
              pageSize={Number(pageSize)}
              searchPlaceholder="ค้นหา (เลขที่เอกสาร/โรงงาน/สูตรปุ๋ย)"
              dateError={historyDateError ? "วันที่สิ้นสุดต้องไม่น้อยกว่าวันที่เริ่มต้น" : undefined}
              onSearchChange={(value) => { setHistorySearch(value); setPage(1); }}
              onFromChange={(value) => { setHistoryFrom(value); setPage(1); }}
              onToChange={(value) => { setHistoryTo(value); setPage(1); }}
              onPageSizeChange={(value) => { setPageSize(String(value)); setPage(1); }}
            />
            {historyPicker.bar}
            <div className="min-w-0 overflow-hidden rounded-xl border bg-card shadow-sm">
              <Table className="w-full min-w-275 table-fixed text-foreground" containerProps={{ className: "rounded-lg border", role: "region", "aria-label": "ตารางประวัติใบสั่งผลิตสินค้า เลื่อนแนวนอนเพื่อดูข้อมูล", tabIndex: 0 }}>
                <TableHeader variant="history">
                  <TableRow className="border-0">
                    <TableHead className="w-10 px-2 py-3">{historyPicker.headerCheckbox}</TableHead>
                    <TableHead className="w-10 px-2 py-3">#</TableHead>
                    {historyColumns.map((label, index) => (
                      <TableHead key={label} className={`whitespace-nowrap px-4 py-3 ${index === historyColumns.length - 1 ? "w-44" : ""}`}>
                        {label}
                      </TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {visibleOrders.map((order) => {
                    const actual = data?.produced[order.id] ?? 0;
                    const values = [
                      order.documentNumber,
                      order.location,
                      order.date ? formatThaiDate(order.date) || order.date : "—",
                      order.sheet.lines[0].productName,
                      orderAmount(order),
                      `${number(actual, 3)} ${plannedUnitOf(order.sheet.lines[0])}`,
                      // order.note || "—",
                      // order.signers.preparedBy,
                      // order.signers.qaOfficer,
                      // order.signers.productionOfficer,
                      // order.signers.manager,
                    ];
                    return (
                      <TableRow key={order.id} data-state={historyPicker.isSelected(order) ? "selected" : undefined} className="border-border/60 hover:bg-muted/40">
                        <TableCell className="px-2 py-3 align-top">{historyPicker.rowCheckbox(order)}</TableCell>
                        <TableCell className="px-2 py-3 align-top text-sm tabular-nums">{historyPicker.rowNumber(order)}</TableCell>
                        {values.map((value, columnIndex) => (
                          <TableCell key={historyColumns[columnIndex]} className={`whitespace-normal wrap-break-word px-4 py-3 align-top text-sm ${columnIndex >= 4 ? "tabular-nums" : ""}`}>
                            {columnIndex === 0 ? (
                              <Button type="button" variant="link" className="block h-auto w-full overflow-hidden text-ellipsis whitespace-nowrap p-0 text-left font-medium text-foreground" title={order.documentNumber} onClick={() => openOrderDetails(order)}>{order.documentNumber}</Button>
                            ) : value}
                          </TableCell>
                        ))}
                        <TableCell className="px-4 py-3 align-top text-sm">

                          <DocumentHistoryActions
                            label={`จัดการ ${order.documentNumber}`}
                            onView={() => openOrderDetails(order)}
                            onPrint={() => printOrder(order)}
                            onEdit={
                              saving || deleting || prdBusy
                                ? undefined
                                : () => beginEdit(order)
                            }
                            onDelete={
                              saving || deleting || prdBusy
                                ? undefined
                                : () => {
                                  setDeleteError("");
                                  setDeleteTarget(order);
                                }
                            }
                          />
                        </TableCell>
                      </TableRow>
                    );
                  })}
                  {!filtered.length && (
                    <TableRow><TableCell colSpan={historyColumns.length + 2} className="py-12 text-center text-sm text-muted-foreground">
                      {loading ? "กำลังโหลดข้อมูล..." : historyDateError ? "กรุณาตรวจสอบช่วงวันที่" : "ไม่พบข้อมูลตามเงื่อนไข"}
                    </TableCell></TableRow>
                  )}
                </TableBody>
              </Table>
              <Pagination
                variant="history"
                page={currentPage}
                pageSize={Number(pageSize)}
                total={filtered.length}
                onChange={setPage}
                summary={<>ทั้งหมด <strong>{filtered.length}</strong> รายการ{activeHistoryFilter && <span className="ml-1 text-muted-foreground">(จาก {data?.documents.length ?? 0})</span>}</>}
              />
            </div>
          </div>
        </div>)}
      </div>
      <Dialog open={view !== null} onOpenChange={(open) => { if (!open) setView(null); }}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-4xl">
          <DialogHeader><DialogTitle>{view?.documentNumber}</DialogTitle>
            <DialogDescription>ใบสั่งผลิต V1 · {view?.location}</DialogDescription>
          </DialogHeader>
          {view && <div className="space-y-3">
            <ProductionFormulaDocument sheet={view.sheet} thaiDates />
            {view.mixingReference && <p>อ้างอิงใบรายงานผสมปุ๋ยผง {view.mixingReference}</p>}
            {view.note && <p>หมายเหตุ {view.note}</p>}
            <dl className="grid gap-2 sm:grid-cols-2">{signerFields.map(({ key, label }) => (
              <div key={key}><dt>{label}</dt><dd>{view.signers[key] || "—"}</dd></div>
            ))}</dl>
            {view.rows.some(({ id, ...row }) => id && Object.values(row).some(Boolean)) && <Table><TableHeader><TableRow>{["วันที่ผลิต", ...["T1", "T2", "T4"].map((line) => `${line} (${plannedUnitOf(view.sheet.lines[0])}) / Lot`), "กะ", "ผู้ผลิต"].map((label) => <TableHead key={label}>{label}</TableHead>)}</TableRow></TableHeader>
              <TableBody>{view.rows.map((row) => <TableRow key={row.id}>
                <TableCell>{formatThaiDate(row.date) || row.date || "—"}</TableCell>
                <TableCell>{row.lineT1Qty || "—"} / {row.lineT1Lot || "—"}</TableCell>
                <TableCell>{row.lineT2Qty || "—"} / {row.lineT2Lot || "—"}</TableCell>
                <TableCell>{row.lineT4Qty || "—"} / {row.lineT4Lot || "—"}</TableCell>
                <TableCell>{row.shift || "—"}</TableCell><TableCell>{row.producer || "—"}</TableCell>
              </TableRow>)}</TableBody>
            </Table>}
          </div>}
          {view && <DialogFooter><Button type="button" className="factory-itech-button-primary" disabled={printRecord !== null} onClick={() => printOrder(view)}><Printer className="size-4" />พิมพ์เอกสาร</Button></DialogFooter>}
        </DialogContent>
      </Dialog>

      {printRecord && <ProductionOrderPrint order={printRecord} onFinish={finishPrint} />}

      <AlertDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open && !deleting) {
            setDeleteTarget(null);
          }
        }}
      >
        <AlertDialogContent appearance="destructive">
          <AlertDialogHeader>
            <AlertDialogTitle>
              ต้องการลบเอกสารนี้หรือไม่?
            </AlertDialogTitle>

            <AlertDialogDescription>
              {`คุณกำลังจะลบเอกสารเลขที่ ${deleteTarget?.documentNumber ?? ""}`}
            </AlertDialogDescription>
          </AlertDialogHeader>

          <div className="space-y-2 text-center text-sm text-muted-foreground">
            <p>
              เลข PRD ที่เคยใช้แล้วจะไม่ถูกนำกลับมาใช้อีก
            </p>

            <p>
              เอกสารที่มีรายงานการผลิตหรือใบรับยอดผลิตอ้างอิงอยู่
              จะไม่สามารถลบได้
            </p>

            {deleteError && (
              <p role="alert" className="text-destructive">
                {deleteError}
              </p>
            )}
          </div>

          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>
              ยกเลิก
            </AlertDialogCancel>

            <AlertDialogAction
              variant="destructive"
              disabled={deleting || saving}
              onClick={(event) => {
                event.preventDefault();
                void confirmDelete();
              }}
            >
              {deleting ? "กำลังลบ…" : "ลบเอกสาร"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <DocumentNumberGeneratorDialog type="product_production_orders_v1" date={date} open={docNumberOpen} onOpenChange={setDocNumberOpen}
        onApply={(reservation) => { setPrdReservation({ ...reservation, docNo: reservation.documentNo }); setDocNumberOpen(false); }}
      />
      {formulaOpen && (
        <OrderFormulaPicker
          options={formulaOptions} masters={bom.masters} selectedId={formula} loading={formulasLoading} error={formulasError}
          onSelect={(row) => { chooseFormula(row.id, row); setFormulaOpen(false); }}
          onClose={() => setFormulaOpen(false)}
        />
      )}

      <Dialog open={referenceOpen} onOpenChange={(open) => { setReferenceOpen(open); if (!open) setReferenceDate(""); }}>
        <DialogContent className="max-h-[88vh] overflow-hidden p-0 sm:max-w-6xl">
          <DialogHeader className="border-b px-5 py-4 text-left">
            <DialogTitle className="text-xl text-[#84CAED]">
              เลือก ใบรายงานผสมปุ๋ยผง
            </DialogTitle>
            <DialogDescription>
              ใบสั่งผลิต - · เลือกแล้ว 0 เอกสาร
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 px-5">
            <div className="grid gap-3 md:grid-cols-[1fr_14rem]">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-gray-400" />
                <Input
                  value={referenceSearch}
                  onChange={(event) => setReferenceSearch(event.target.value)}
                  placeholder="ค้นหาวันที่ / สถานที่ / สูตรปุ๋ย / Lot / กะ / รถตัก"
                  className="h-11 pl-10"
                />
              </div>
              <div className="min-w-0 [&>div>label]:sr-only [&>div>button]:h-11">
                <ThaiBuddhistDatePicker labelClassName="leading-none" label="กรองตามวันที่" value={referenceDate} onChange={setReferenceDate} />
              </div>
            </div>
            <p className="text-sm text-gray-500">พบ 0 รายการ</p>
            <div className="rounded-xl border bg-gray-50 px-4 py-8 text-center text-sm text-gray-500">
              ยังไม่พบเอกสาร ใบรายงานผสมปุ๋ยผง สำหรับเลือกอ้างอิง
            </div>
          </div>
          <DialogFooter className="border-t px-5 py-4 sm:justify-between">
            <span className="text-sm text-gray-600">เลือกแล้ว 0 เอกสาร</span>
            <div className="flex gap-2">
              <DialogClose asChild>
                <Button className="factory-itech-button-outline" variant="outline">ยกเลิก</Button>
              </DialogClose>
              <Button disabled className="factory-itech-button-primary">
                ยืนยันเลือก (0)
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={importOpen} onOpenChange={setImportOpen}>
        <DialogContent className="p-0 sm:max-w-4xl">
          <DialogHeader className="bg-[#84CAED] px-5 py-4 text-left text-white">
            <DialogTitle>ตรวจสอบรายการนำเข้า Excel</DialogTitle>
            <DialogDescription className="text-white/90">
              ตรวจสอบข้อมูลก่อนยืนยันนำเข้า
            </DialogDescription>
          </DialogHeader>
          <div className="px-5 py-6 text-center">
            <FileSpreadsheet className="mx-auto size-9 text-gray-400" aria-hidden="true" />
            <p className="mt-3 font-medium text-[#1e3868]">ยังไม่ได้เลือกไฟล์ Excel</p>
            <p className="mt-1 text-sm text-gray-500">
              การอ่านและนำเข้าไฟล์จะเปิดใช้เมื่อเชื่อมระบบข้อมูล
            </p>
          </div>
          <DialogFooter className="border-t px-5 py-4">
            <DialogClose asChild>
              <Button className="factory-itech-button-outline" variant="outline">ปิด</Button>
            </DialogClose>
            <Button disabled className="factory-itech-button-primary">
              ยืนยันนำเข้า
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <ConfirmDialog live variant="destructive" open={switchTo !== null} onOpenChange={(open) => { if (!open) setSwitchTo(null); }}
        title={`เปิด ${switchTo?.documentNumber ?? ""} แทน?`} confirmLabel="เปิดเอกสาร" confirmDisabled={saving || deleting}
        description={prdReservation ? "ข้อมูลที่กรอกค้างไว้จะหายไป และเลข PRD ที่จองไว้จะยังถูกจองจนหมดอายุ"
          : hasUnsavedChanges ? "ข้อมูลที่กรอกหรือแก้ไขไว้ยังไม่ได้บันทึกและจะหายไป" : `กำลังเปิดแก้ไข ${editing?.documentNumber ?? ""} อยู่ โดยยังไม่มีการแก้ไข`}
        onConfirm={() => { if (switchTo) openForEdit(switchTo); setSwitchTo(null); }} />
      <ConfirmDialog live variant="destructive" open={cancelling} onOpenChange={setCancelling} title="ยกเลิกการแก้ไข?" cancelLabel="แก้ไขต่อ" confirmLabel="ยกเลิกการแก้ไข" confirmDisabled={saving}
        description={hasUnsavedChanges ? "ข้อมูลที่แก้ไขไว้ยังไม่ได้บันทึกและจะหายไป เอกสารเดิมยังอยู่" : "ยังไม่มีการแก้ไข เอกสารเดิมยังอยู่"} onConfirm={cancelEdit} />
    </div>
  );
}

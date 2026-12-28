"use client";
import { businessFetch } from "@/src/lib/factory-path";

// import { formatThaiDate } from "@/src/lib/date/thai-date";

import { DocumentEditBanner } from "@/src/components/factory/document-edit-banner";
import { useRef, useState, type ComponentProps, type ChangeEvent } from "react";
import {
  FileSpreadsheet,
  // Link2,
  Plus,
  RefreshCw,
  Save,
  Search,
} from "lucide-react";
import Image from "next/image";
import { Button } from "@/src/components/ui/button";
import { Input } from "@/src/components/ui/input";
import ThaiBuddhistDatePicker from "@/src/components/ui/thai-buddhist-date-picker";
import { MasterSelect } from "@/src/features/master-data/master-select";
import { ReceivingHistory } from "./receiving-history";
import { Label } from "@/src/components/ui/label";
import { DocumentViewActions, PageHeader, SectionCard } from "@/src/components/factory/patterns";
import { ConfirmDialog } from "@/src/components/factory/confirm-dialog";
import { DocumentNumberGeneratorDialog } from "@/src/components/factory/document-number-generator";
import type { NumberReservation } from "@/src/lib/document-number/contract";
import { todayInBangkok } from "./document-number";
import {
  blankReceivingItem,
  blankReceivingSigners,
  validateReceivingDraft,
  type ReceivingItem,
  type ReceivingSigners,
  type ReceivingValidation,
} from "./receiving-domain";
import type { SavedReceivingDocument } from "./receiving-mock-store";
import { warehouseRequest } from "@/src/features/inventory/warehouse-client";
import { readFactoryCsrfToken } from "@/src/components/factory/use-settings-postgres";
import { MAX_RECEIVING_IMAGES, MAX_RECEIVING_IMAGE_BYTES, receivingImageLimit, type ReceivingImage, type ReceivingImageMime } from "./receiving-image-contract";
import { ReceivingPoDialog, type ReceivingPO } from "./receiving-po-dialog";
import { ReceivingItemsSection } from "./receiving-items";
import { ReceivingSignersSection } from "./receiving-signers";

export type ReceivingHeaderValues = {
  location: string;
  receiveDate: string;
  poDate: string;
  documentNo: string;
  poNo: string;
  supplierCode: string;
  supplierName: string;
  prNo: string;
  warehouseCode: string;
  qcDocumentNumbers: string[];
  vendorBookNo: string;
  vendorDocumentNo: string;
};

function emptyReceivingHeader(): ReceivingHeaderValues {
  return {
    location: "",
    receiveDate: todayInBangkok(),
    poDate: "",
    documentNo: "",
    poNo: "",
    supplierCode: "",
    supplierName: "",
    prNo: "",
    warehouseCode: "",
    qcDocumentNumbers: [],
    vendorBookNo: "",
    vendorDocumentNo: "",
  };
}

type TextFieldProps = Omit<
  ComponentProps<typeof Input>,
  "id" | "value" | "onChange"
> & {
  id: string;
  label: string;
  value: string;
  onValueChange: (value: string) => void;
  hint?: string;
  error?: string;
};

function TextField({
  id,
  label,
  value,
  onValueChange,
  hint,
  error,
  ...props
}: TextFieldProps) {
  return (
    <div className="grid min-w-0 content-start gap-1">
      <Label htmlFor={id} className="text-sm font-normal text-gray-600">
        {label}
      </Label>
      <Input
        id={id}
        value={value}
        aria-invalid={Boolean(error)}
        onChange={(event) => onValueChange(event.target.value)}
        {...props}
      />
      {hint ? (
        <p className="text-xs leading-relaxed text-muted-foreground">{hint}</p>
      ) : null}
      {error ? (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function ReceivingHeaderWorkspace() {
  const [form, setForm] = useState<ReceivingHeaderValues>(emptyReceivingHeader);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [items, setItems] = useState<ReceivingItem[]>(() => [
    blankReceivingItem("row-1", todayInBangkok()),
  ]);
  const [signers, setSigners] = useState<ReceivingSigners>(
    blankReceivingSigners,
  );
  const [note, setNote] = useState("");
  const [validation, setValidation] = useState<ReceivingValidation | null>(
    null,
  );
  const [saveNotice, setSaveNotice] = useState("");
  const [saveError, setSaveError] = useState("");
  const nextRowId = useRef(2);
  const [editingDocumentNo, setEditingDocumentNo] = useState<string | null>(
    null,
  );
  const [numberOpen, setNumberOpen] = useState(false);
  const [reservation, setReservation] = useState<NumberReservation | null>(null);
  const [poOpen, setPoOpen] = useState(false);
  const generatingDocNo = numberOpen;
  const [tab, setTab] = useState("history");
  const [version, setVersion] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [attachments, setAttachments] = useState<ReceivingImage[]>([]);
  const [pendingImages, setPendingImages] = useState<Map<string, File>>(new Map());
  const [imageError, setImageError] = useState("");
  const isEditing = editingDocumentNo !== null;
  const contentOf = (header: ReceivingHeaderValues, lines: ReceivingItem[], names: ReceivingSigners, remark: string, images: ReceivingImage[]) =>
    JSON.stringify([header, lines, names, remark, images.map((image) => image.id)]);
  const content = contentOf(form, items, signers, note, attachments);
  const [baseline, setBaseline] = useState(content);
  const hasUnsavedChanges = content !== baseline || pendingImages.size > 0;

  function clearSaveFeedback() {
    setSaveNotice("");
    setSaveError("");
    setValidation(null);
  }

  function generateNumber() {
    if (isEditing || generatingDocNo) return;
    setNumberOpen(true);
  }

  function change<K extends keyof ReceivingHeaderValues>(
    field: K,
    value: ReceivingHeaderValues[K],
  ) {
    if (field === "receiveDate" && isEditing) return;
    if (field === "receiveDate" && value !== form.receiveDate) {

      setReservation(null);
      setForm((previous) => ({
        ...previous,
        receiveDate: String(value),
        documentNo: "",
      }));
      setNotice(
        form.documentNo
          ? `เปลี่ยนวันที่แล้ว กรุณายืนยันเลขใหม่ เลข ${form.documentNo} ที่จองไว้ยังคงอยู่จนหมดอายุ ไม่ได้ยกเลิกการจอง`
          : "",
      );
      setError("");
      clearSaveFeedback();
      return;
    }
    setForm((previous) => ({ ...previous, [field]: value }));
    setNotice("");
    setError("");
    clearSaveFeedback();
  }

  function openSavedDocument(saved: SavedReceivingDocument) {
    const opened = structuredClone(saved);
    setForm(opened.header);
    setItems(opened.items);
    setSigners(opened.signers);
    setNote(opened.note);
    setAttachments(opened.attachments ?? []);
    setPendingImages(new Map());
    setBaseline(contentOf(opened.header, opened.items, opened.signers, opened.note, opened.attachments ?? []));
    setImageError("");
    nextRowId.current = Math.max(
      2,
      ...opened.items.map((item) =>
        /^row-\d+$/.test(item.id) ? Number(item.id.slice(4)) + 1 : 2,
      ),
    );
    setEditingDocumentNo(opened.header.documentNo);
    setVersion(opened.savedAt);
    setReservation(null);

    setTab("form");
    clearSaveFeedback();
    setError("");
    setNotice(
      "ไม่สามารถเปลี่ยนเลขเอกสารหรือวันที่รับเข้าได้",
    );
  }

  function resetHeader() {
    const blankHeader = emptyReceivingHeader();
    const blankItems = [blankReceivingItem("row-1", todayInBangkok())];
    setForm(blankHeader);
    setItems(blankItems);
    setBaseline(contentOf(blankHeader, blankItems, blankReceivingSigners(), "", []));
    nextRowId.current = 2;
    setSigners(blankReceivingSigners());
    setNote("");
    setAttachments([]);
    setPendingImages(new Map());
    setImageError("");
    setError("");
    setEditingDocumentNo(null);
    setVersion(null);
    setReservation(null);

    clearSaveFeedback();
    setNotice(
      "เริ่มเอกสารใหม่แล้ว เอกสารที่บันทึกไว้ยังอยู่ เลขจองที่ยังไม่ใช้คงอยู่จนหมดอายุและอาจนำกลับมาใช้หลังหมดอายุ",
    );
  }

  function applyPO(po: ReceivingPO) {
    setForm(previous => ({
      ...previous, poNo: po.po_no, poDate: po.po_date,
      supplierCode: po.supplier_code_snapshot, supplierName: po.supplier_name_snapshot,
      prNo: po.request_ref_no, warehouseCode: po.warehouse_code
    }));
    setItems(po.items.map((line, index) => ({
      ...blankReceivingItem(`row-${index + 1}`, po.po_date),
      quantity: line.ordered_qty, unit: line.unit, description: line.material_name_snapshot,
      materialCode: line.material_code_snapshot, unitPrice: line.unit_price
    })));
    nextRowId.current = po.items.length + 1;
    clearSaveFeedback();
    setError("");
    setNotice(`ดึงข้อมูลจาก ${po.po_no} แล้ว กรุณาตรวจสอบจำนวนรับจริงก่อนบันทึก`);
    setPoOpen(false);
  }

  function updateItems(next: ReceivingItem[]) {
    setItems(next);
    clearSaveFeedback();
  }

  function addItem() {
    const id = `row-${nextRowId.current++}`;
    setItems((previous) => [
      ...previous,
      blankReceivingItem(id, form.receiveDate),
    ]);
    clearSaveFeedback();
  }

  async function addImages(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    setImageError("");
    const combined = [...attachments, ...Array.from(pendingImages, ([id, file]) => ({ id, name: file.name, mime: file.type as ReceivingImageMime, size: file.size }))];
    const accepted: Array<[string, File]> = [];
    for (const file of files) {
      if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) { setImageError("รองรับเฉพาะไฟล์ JPG, PNG และ WebP"); return; }
      if (file.size < 1 || file.size > MAX_RECEIVING_IMAGE_BYTES) { setImageError("รูปภาพแต่ละไฟล์ต้องมีขนาดไม่เกิน 5 MB"); return; }
      accepted.push([crypto.randomUUID(), file]);
    }
    const next = [...combined, ...accepted.map(([id, file]) => ({ id, name: file.name, mime: file.type as ReceivingImageMime, size: file.size }))];
    const issue = receivingImageLimit(next);
    if (issue) { setImageError(issue); return; }
    setPendingImages((previous) => new Map([...previous, ...accepted]));
  }

  async function syncImages(documentNo: string) {
    const files = await Promise.all(Array.from(pendingImages, async ([id, file]) => {
      const data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error("อ่านรูปภาพไม่สำเร็จ"));
        reader.onload = () => {
          const result = reader.result;
          if (typeof result !== "string") { reject(new Error("อ่านรูปภาพไม่สำเร็จ")); return; }
          resolve(result.slice(result.indexOf(",") + 1));
        };
        reader.readAsDataURL(file);
      });
      return { id, name: file.name, mime: file.type, data };
    }));
    const selection = [...attachments.map((image) => image.id), ...pendingImages.keys()];
    const response = await businessFetch("/api/warehouse-receipt-images", { method: "POST", cache: "no-store", headers: { "Content-Type": "application/json", "x-csrf-token": await readFactoryCsrfToken() }, body: JSON.stringify({ action: "sync", documentNo, selection, files }) });
    const result = await response.json().catch(() => null);
    if (!response.ok || !result?.ok) throw new Error(result?.message ?? "บันทึกรูปภาพไม่สำเร็จ");
    setAttachments(result.data as ReceivingImage[]);
    setPendingImages(new Map());
  }

  async function saveDocument() {
    if (saving) return;
    const nextValidation = validateReceivingDraft(form, items, "shared");
    setValidation(nextValidation.valid ? null : nextValidation);
    setSaveNotice("");
    if (!nextValidation.valid) {
      setSaveError(
        "บันทึกไม่ได้ กรุณาตรวจสอบช่องกรอกที่แจ้งเตือนในส่วนหัวและตารางสินค้า",
      );
      return;
    }
    if (!isEditing && (
      !reservation || reservation.documentNo !== form.documentNo ||
      reservation.documentDate !== form.receiveDate ||
      !(Date.parse(reservation.expiresAt) > Date.now())
    )) {
      setReservation(null);
      setSaveError("กรุณาสร้างเลขเอกสารใหม่ เนื่องจากเลขที่จองไม่ตรงกับเอกสารหรือหมดอายุแล้ว");
      return;
    }
    setSaving(true);
    try {
      const saved = await warehouseRequest<SavedReceivingDocument>("receiving", {
        action: "save", document: { header: form, items, note, signers }, version, token: reservation?.id, reservationId: reservation?.id,
      });
      setVersion(saved.savedAt);
setEditingDocumentNo(saved.header.documentNo);
setReservation(null);

      await syncImages(saved.header.documentNo);
      resetHeader();
      setNotice("");
      setSaveError("");
      setSaveNotice(
        `บันทึกเอกสาร ${saved.header.documentNo} แล้ว (${saved.items.length} รายการ, ${saved.amountTotal} บาท)`,
      );
    } catch (cause) {
  setSaveError(
    cause instanceof Error
      ? cause.message
      : "บันทึกเอกสารไม่ได้",
  );
} finally {
  setSaving(false);
}
  }

  // const thaiDate = formatThaiDate(form.receiveDate);

  return (
    <div className="factory-itech-theme min-w-0 space-y-5">
      {tab === "form" && editingDocumentNo && (
        <DocumentEditBanner
          documentNumber={editingDocumentNo}
          unsaved={hasUnsavedChanges}
          disabled={saving || generatingDocNo}
          onCancel={() => {
            resetHeader();
            setNotice("");
            setTab("history");
          }}
        />
      )}
      <PageHeader
        title="รับวัตถุดิบและวัสดุ"
        description="บันทึกและเปิดใบรับวัตถุดิบและวัสดุ"
        actions={tab === "history" && editingDocumentNo ? (
          <ConfirmDialog
            title="สร้างใบรับใหม่?"
            description="หากใบรับที่เปิดไว้มีการแก้ไขที่ยังไม่ได้บันทึก ข้อมูลนั้นจะถูกแทนที่"
            trigger={<Button type="button" variant="outline" disabled={saving || generatingDocNo}><Plus aria-hidden="true" />สร้างเอกสาร</Button>}
            onConfirm={() => { resetHeader(); setTab("form"); }}
          />
        ) : (
          <DocumentViewActions
            showingForm={tab === "form"}
            disabled={saving || generatingDocNo}
            onCreate={() => setTab("form")}
            unsaved={hasUnsavedChanges}
            onHistory={() => setTab("history")}
          />
        )}
      />

      <div>

        {tab === "form" && (<div>
          <fieldset disabled={saving || generatingDocNo} className="min-w-0 space-y-5">
            <SectionCard
              title="ส่วนหัวเอกสาร"
              subtitle="กรอกข้อมูลเอกสารและกดสร้างเลข INB ก่อนดำเนินการขั้นตอนถัดไป"
              action={
                <div className="flex flex-wrap gap-2">
                  {/* <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setTab("history")}
            >
              เปิดใบรับเดิม
            </Button> */}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled
                    title="จะเปิดใช้งานหลังทำระบบเลือก PO"
                  >
                    <RefreshCw className="size-4" />
                    เชื่อม PO เดิมอีกครั้ง
                  </Button>
                  <Button onClick={() => setPoOpen(true)}
                    type="button"
                    size="sm"
                  >
                    <Search className="size-4" />
                    ดึงจาก PO
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    disabled
                    title="การนำเข้า Excel จะอยู่ในเฟสถัดไป"
                  >
                    <FileSpreadsheet className="size-4" />
                    นำเข้า Excel
                  </Button>
                </div>
              }
            >
              <div className="grid min-w-0 items-start gap-4 md:grid-cols-3">
                <div className="min-w-0 space-y-2 [&_label]:leading-5">
                  <MasterSelect
                    kind="sites"
                    label="สถานที่"
                    value={form.location}
                    onChange={(value) => change("location", value)}
                    optional={false}
                  />
                  {validation?.header.location && (
                    <p role="alert" className="text-xs text-destructive">
                      {validation.header.location}
                    </p>
                  )}
                </div>

                <div className="grid min-w-0 content-start gap-2 [&_label]:leading-5">
                  <ThaiBuddhistDatePicker
                    label="วันที่รับเข้า"
                    value={form.receiveDate}
                    disabled={isEditing || saving || generatingDocNo}
                    onChange={(value) => change("receiveDate", value)}
                    error={validation?.header.receiveDate}
                  />
                  {/* <p className="text-xs leading-relaxed text-muted-foreground">
              {isEditing
                ? "เอกสารเดิมใช้วันที่รับเข้าเดิม หากต้องการวันที่ใหม่ให้สร้างใบรับใหม่"
                : thaiDate
                  ? `วันที่แบบ พ.ศ.: ${thaiDate}`
                  : "เลือกวันที่รับเข้าก่อนสร้างเลขเอกสาร"}
            </p> */}
                </div>

                <div className="min-w-0 [&_label]:leading-5">
                  <ThaiBuddhistDatePicker
                    label="วันที่ PO"
                    value={form.poDate}
                    disabled={saving || generatingDocNo}
                    onChange={(value) => change("poDate", value)}
                    error={validation?.header.poDate}
                  />
                </div>

                <div className="grid min-w-0 content-start gap-1">
                  <Label
                    htmlFor="inbound-document-number"
                    className="text-sm font-normal text-gray-600"
                  >
                    เอกสารเลขที่
                  </Label>
                  <div className="flex min-w-0 flex-wrap items-center gap-2 sm:flex-nowrap">
                    <Input
                      id="inbound-document-number"
                      readOnly
                      value={form.documentNo}
                      placeholder="กดสร้างเลข INB"
                      aria-invalid={Boolean(validation?.header.documentNo)}
                      className="min-w-0 flex-1 rounded-lg border-gray-200 bg-white text-sm tabular-nums"
                      aria-describedby="inbound-number-hint"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      onClick={generateNumber}
                      disabled={isEditing}
                      className="shrink-0 rounded-lg border-primary text-primary hover:bg-primary/5"
                    >
                      สร้างเลข INB
                    </Button>
                  </div>
                  <p
                    id="inbound-number-hint"
                    className="text-xs leading-relaxed text-muted-foreground"
                  >
                    เลขเอกสารกลาง · เลขจะจองไว้ 24 ชั่วโมงเมื่อกดยืนยัน
                  </p>
                  {validation?.header.documentNo ? (
                    <p role="alert" className="text-xs text-destructive">
                      {validation.header.documentNo}
                    </p>
                  ) : null}
                </div>

                <TextField
                  id="inbound-po-number"
                  label="ใบสั่งซื้อเลขที่ PO"
                  placeholder="เลือก/พิมพ์ใบสั่งซื้อเลขที่ PO"
                  value={form.poNo}
                  onValueChange={(value) => change("poNo", value)}
                />

                <TextField
                  id="inbound-supplier-code"
                  label="รหัสผู้จำหน่าย"
                  placeholder="เลือก/พิมพ์รหัสผู้จำหน่าย"
                  value={form.supplierCode}
                  onValueChange={(value) => change("supplierCode", value)}
                />

                <TextField
                  id="inbound-supplier-name"
                  label="ชื่อผู้จำหน่าย"
                  placeholder="เลือก/พิมพ์ชื่อผู้จำหน่าย"
                  value={form.supplierName}
                  onValueChange={(value) => change("supplierName", value)}
                  error={validation?.header.supplierName}
                />

                <TextField
                  id="inbound-pr-number"
                  label="ใบขอสั่งซื้อเลขที่ PR No."
                  placeholder="พิมพ์ใบขอสั่งซื้อเลขที่ PR No."
                  value={form.prNo}
                  onValueChange={(value) => change("prNo", value)}
                />

                <TextField
                  id="inbound-warehouse-code"
                  label="รหัสคลัง"
                  placeholder="เลือก/พิมพ์รหัสคลัง"
                  value={form.warehouseCode}
                  onValueChange={(value) => change("warehouseCode", value)}
                  error={validation?.header.warehouseCode}
                />
              </div>

              {/* <div className="mt-5 grid min-w-0 gap-1.5">
                <Label htmlFor="inbound-qc-reference" className="text-sm font-normal text-gray-600">
                  อ้างอิงเอกสารเลขที่ใบตรวจสอบคุณภาพวัตถุดิบ
                </Label>
                <div className="flex min-w-0 flex-wrap items-center gap-2 lg:flex-nowrap">
                  <Input
                    id="inbound-qc-reference"
                    readOnly
                    value={form.qcDocumentNumbers.join(", ")}
                    placeholder="จะเลือกเอกสารใบตรวจสอบคุณภาพวัตถุดิบได้ในเฟสถัดไป"
                    className="min-w-0 flex-1"
                  />
                  <Button
                    type="button"
                    disabled
                    size="sm"
                    title="ยังไม่ได้เชื่อมหน้าต่างเลือกเอกสาร QC"
                  >
                    <Link2 className="size-4" />
                    ผูกกับใบตรวจสอบคุณภาพ
                  </Button>
                  <Button type="button" variant="outline" disabled size="sm">
                    ล้างการผูก
                  </Button>
                </div>
              </div> */}

              <div className="mt-4 grid min-w-0 gap-4 md:grid-cols-[110px_minmax(0,1fr)_minmax(0,1fr)] md:items-start">
                <p className="text-sm text-gray-600 md:mt-6 md:pt-2">หลักฐานผู้จำหน่าย</p>
                <TextField
                  id="inbound-vendor-book"
                  label="ใบสั่งของเล่มที่"
                  placeholder="พิมพ์ใบสั่งของเล่มที่"
                  value={form.vendorBookNo}
                  onValueChange={(value) => change("vendorBookNo", value)}
                />
                <TextField
                  id="inbound-vendor-doc"
                  label="เลขที่"
                  placeholder="พิมพ์เลขที่"
                  value={form.vendorDocumentNo}
                  onValueChange={(value) => change("vendorDocumentNo", value)}
                />
              </div>

              {notice ? (
                <p
                  role="status"
                  className="mt-4 rounded-md border border-border bg-muted/60 px-3 py-2 text-sm text-foreground"
                >
                  {notice}
                </p>
              ) : null}
              {error ? (
                <p
                  role="alert"
                  className="mt-4 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
                >
                  {error}
                </p>
              ) : null}

              {/* <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t pt-4">
                <p className="max-w-2xl text-xs leading-relaxed text-muted-foreground">
                  เลข PO สามารถดึงจากใบสั่งซื้อที่อนุมัติแล้ว ส่วน QC เป็นข้อมูลอ้างอิง
                </p>
                <ConfirmDialog
                  title="เริ่มเอกสารใหม่?"
                  description="ข้อมูลที่ยังไม่บันทึกจะถูกล้าง ไม่ลบเอกสารที่บันทึกไว้ และเลขจองเดิมยังคงอยู่จนหมดอายุ"
                  onConfirm={resetHeader}
                  trigger={
                    <Button type="button" variant="outline">
                      <RefreshCw className="size-4" />
                      เริ่มเอกสารใหม่
                    </Button>
                  }
                />
              </div> */}
            </SectionCard>

            <SectionCard title="รูปภาพประกอบ" subtitle="แนบภาพ JPG, PNG หรือ WebP ได้สูงสุด 5 รูป (รวมไม่เกิน 20 MB)">
              <div className="space-y-3 rounded-xl border border-dashed border-border bg-surface p-4">
                <Input type="file" accept="image/jpeg,image/png,image/webp" multiple disabled={saving || attachments.length + pendingImages.size >= MAX_RECEIVING_IMAGES} onChange={addImages} className="cursor-pointer" />
                {imageError ? <p role="alert" className="text-sm text-destructive">{imageError}</p> : null}
                {(attachments.length > 0 || pendingImages.size > 0) ? <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                  {attachments.map((image) => (
                    <div key={image.id} className="space-y-1">
                      <Image
                        src={`/api/warehouse-receipt-images?documentNo=${encodeURIComponent(form.documentNo)}&imageId=${encodeURIComponent(image.id)}`}
                        alt={image.name}
                        width={300}
                        height={300}
                        unoptimized
                        className="aspect-square w-full rounded-lg border object-cover"
                      />

                      <p className="truncate text-xs" title={image.name}>
                        {image.name}
                      </p>

                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={saving}
                        onClick={() =>
                          setAttachments((previous) =>
                            previous.filter((item) => item.id !== image.id),
                          )
                        }
                      >
                        นำออก
                      </Button>
                    </div>
                  ))}
                  {Array.from(pendingImages, ([id, file]) => <div key={id} className="space-y-1">
                    <div className="flex aspect-square w-full items-center justify-center rounded-lg border bg-muted text-xs text-muted-foreground">รูปภาพที่เลือก</div>
                    <p className="truncate text-xs" title={file.name}>{file.name}</p>
                    <Button type="button" size="sm" variant="outline" disabled={saving} onClick={() => setPendingImages((previous) => { const next = new Map(previous); next.delete(id); return next; })}>นำออก</Button>
                  </div>)}
                </div> : <p className="text-sm text-muted-foreground">ยังไม่มีรูปภาพประกอบ</p>}
              </div>
            </SectionCard>

            <ReceivingItemsSection
              items={items}
              onChange={updateItems}
              onAdd={addItem}
              note={note}
              onNoteChange={(value) => {
                setNote(value);
                clearSaveFeedback();
              }}
              validation={validation}
            />

            <ReceivingSignersSection
              value={signers}
              onChange={(value) => {
                setSigners(value);
                clearSaveFeedback();
              }}
            />

            <div className="no-print flex flex-col gap-3 rounded-xl border bg-surface p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0 flex-1">
                {saveNotice ? (
                  <p role="status" className="text-sm text-success">
                    {saveNotice}
                  </p>
                ) : null}
                {saveError ? (
                  <p role="alert" className="text-sm text-destructive">
                    {saveError}
                  </p>
                ) : null}
                {!saveNotice && !saveError ? (
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    การบันทึกใบรับยังไม่เพิ่มยอดสต็อก
                  </p>
                ) : null}
              </div>
              <Button type="button" onClick={saveDocument} disabled={saving} className="sm:min-w-32">
                <Save className="size-4" /> บันทึก
              </Button>
            </div>
          </fieldset>
        </div>)}
        {tab === "history" && (<div className="mt-4">
          <ReceivingHistory onOpen={openSavedDocument} />
        </div>)}
      </div>

      {poOpen && <ReceivingPoDialog onClose={() => setPoOpen(false)} onSelect={applyPO} />}
      <DocumentNumberGeneratorDialog type="raw_material_receiving" date={form.receiveDate} open={numberOpen} onOpenChange={setNumberOpen}
        onApply={(value) => { setReservation(value); setForm((current) => ({ ...current, documentNo: value.documentNo })); setNumberOpen(false); }} />
    </div>
  );
}

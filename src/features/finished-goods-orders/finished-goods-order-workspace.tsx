"use client";

import { DocumentEditBanner } from "@/src/components/factory/document-edit-banner";
import { useEffect, useId, useRef, useState } from "react";
import { ConfirmDialog } from "@/src/components/factory/confirm-dialog";
import { DocumentNumberGeneratorDialog } from "@/src/components/factory/document-number-generator";
import {
  canApplyNumberDate,
  type NumberReservation,
} from "@/src/lib/document-number/contract";
import {
  finishedGoodsStockWarnings,
  type FinishedGoodsOrder,
  type FinishedGoodsOrderDraft,
} from "./finished-goods-order-domain";
import {
  deleteFinishedGoodsOrder,
  filterFinishedGoodsOrders,
  hasUsableFinishedGoodsNumber,
  loadFinishedGoodsOrders,
  saveFinishedGoodsOrder,
  sortFinishedGoodsOrders,
  updateFinishedGoodsOrder,
} from "./finished-goods-order-client";
import { Plus, Search, Trash2 } from "lucide-react";
import {
  DocumentHistoryActions,
} from "@/src/components/factory/row-action-menu";
import { FinishedGoodsOrderViewDialog } from "./finished-goods-order-document";

import { FinishedGoodsOrderPrintPreview } from "./finished-goods-order-print-preview";
import {
  FinishedGoodsMaterialPickerModal,
  type FinishedGoodsMaterial,
} from "./finished-goods-material-picker-modal";
import {
  DocumentViewActions,
  FactoryDataTable,
  HistoryFilterBar,
  PageHeader,
  Pagination,
  SectionCard,
} from "@/src/components/factory/patterns";
import {
  readFactoryCsrfToken,
  useSettingsPostgres,
} from "@/src/components/factory/use-settings-postgres";
import { Button } from "@/src/components/ui/button";
import { Checkbox } from "@/src/components/ui/checkbox";
import { Input } from "@/src/components/ui/input";
import { Label } from "@/src/components/ui/label";
import ThaiBuddhistDatePicker from "@/src/components/ui/thai-buddhist-date-picker";
import { formatThaiDate, todayInBangkok } from "@/src/lib/date/thai-date";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/src/components/ui/select";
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
import { finishedGoodsOrderExport } from "./finished-goods-order-export";

type Item = {
  id: number;
  code: string;
  name: string;
  quantity: string;
  unit: string;
  note: string;
  pendingItemId?: string;
};
type ItemField = Exclude<keyof Item, "id" | "pendingItemId">;
type Signer = { name: string; date: string };
const title = "ใบสั่งผลิตสินค้าสำเร็จรูป";
const fields: { key: ItemField; label: string }[] = [
  { key: "code", label: "รหัสสินค้า" },
  { key: "name", label: "รายการสินค้า" },
  { key: "quantity", label: "จำนวน" },
  { key: "unit", label: "หน่วย" },
  { key: "note", label: "หมายเหตุ" },
];
function blankItem(id: number): Item {
  return { id, code: "", name: "", quantity: "", unit: "", note: "" };
}
function blankRows() {
  return Array.from({ length: 7 }, (_, i) => blankItem(i + 1));
}
function blankSigner(): Signer {
  return { name: "", date: "" };
}
function SignerCard({
  title,
  value,
  onChange,
}: {
  title: string;
  value: Signer;
  onChange: (value: Signer) => void;
}) {
  const id = useId();
  return (
    <div className="min-w-0 space-y-3 rounded-xl border border-border bg-surface p-4">
      <h3 className="text-sm font-medium text-foreground">{title}</h3>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="min-w-0 space-y-2">
          <Label htmlFor={`${id}-name`}>ชื่อ / รหัสผู้ใช้</Label>
          <Input
            id={`${id}-name`}
            placeholder="ชื่อ-สกุล"
            value={value.name}
            onChange={(e) =>
              onChange({ ...value, name: e.currentTarget.value })
            }
          />
        </div>
        <ThaiBuddhistDatePicker
          labelClassName="leading-none"
          label="วันที่"
          value={value.date}
          onChange={(date) => onChange({ ...value, date })}
        />
      </div>
    </div>
  );
}
export function FinishedGoodsOrderWorkspace() {
  const [tab, setTab] = useState<"history" | "form">("history");
  const [filters, setFilters] = useState({ search: "", from: "", to: "" });
  const [pageSize, setPageSize] = useState(10);
  const [page, setPage] = useState(1);
  const [location, setLocation] = useState("");
  // The day the blank form was opened: its starting date, not an unsaved change.
  const [openedDate, setOpenedDate] = useState(() => todayInBangkok());
  const [date, setDate] = useState(openedDate);
  const [numberOpen, setNumberOpen] = useState(false);
  const [reservation, setReservation] = useState<NumberReservation | null>(
    null,
  );
  const [records, setRecords] = useState<FinishedGoodsOrder[]>([]);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyError, setHistoryError] = useState("");
  const [reload, setReload] = useState(0);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [saveError, setSaveError] = useState("");
  const [notice, setNotice] = useState("");
  const [stockWarnings, setStockWarnings] = useState<string[]>([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [viewing, setViewing] = useState<FinishedGoodsOrder | null>(null);
  const [printOrder, setPrintOrder] = useState<FinishedGoodsOrder | null>(null);
  const [deletingOrder, setDeletingOrder] =
  useState<FinishedGoodsOrder | null>(null);
  // Set while an existing document is being edited. Its number and date stay as first issued.
  const [editing, setEditing] = useState<{
    id: string;
    documentNumber: string;
  } | null>(null);
  const [stock, setStock] = useState(false);
  const [order, setOrder] = useState(false);
  const [other, setOther] = useState(false);
  const [otherReason, setOtherReason] = useState("");
  const [items, setItems] = useState<Item[]>(blankRows);
  const [clearing, setClearing] = useState(false);
  const [nextId, setNextId] = useState(8);
  const [responsible, setResponsible] = useState<Signer>(blankSigner);
  const [approver, setApprover] = useState<Signer>(blankSigner);
  const { state, loading, loadError, retry } = useSettingsPostgres();
  const sites = state.rows.filter((row) => row.kind === "sites" && row.active);
  const units = state.rows.filter((row) => row.kind === "units" && row.active);
  const dirty = Boolean(
    location ||
    date !== openedDate ||
    reservation ||
    editing ||
    stock ||
    order ||
    other ||
    otherReason ||
    items.length !== 7 ||
    items.some((item) => fields.some((field) => item[field.key] !== "")) ||
    responsible.name ||
    responsible.date ||
    approver.name ||
    approver.date,
  );
  function clearForm() {
    setEditing(null);
    setLocation("");
    const today = todayInBangkok();
    setOpenedDate(today);
    setDate(today);
    setReservation(null);
    setNumberOpen(false);
    setSaveError("");
    setStock(false);
    setOrder(false);
    setOther(false);
    setOtherReason("");
    setItems(blankRows());
    setNextId(8);
    setResponsible(blankSigner());
    setApprover(blankSigner());
  }
  function reset() {
    if (savingRef.current) return;
    if (dirty) setClearing(true);
    else clearForm();
  }
  function handlePrintPreview(record: FinishedGoodsOrder) {
    setViewing(null);
    setPrintOrder(record);
  }
  function back() {
    if (savingRef.current) return;
    clearForm();
    setTab("history");
  }
  function updateItem(id: number, field: ItemField, value: string) {
    setItems((previous) =>
      previous.map((item) =>
        item.id === id ? { ...item, [field]: value } : item,
      ),
    );
  }
  function addItem() {
    if (items.length >= 100) return;
    setItems((previous) => [...previous, blankItem(nextId)]);
    setNextId((previous) => previous + 1);
  }
  function addMaterials(materials: FinishedGoodsMaterial[]) {
    const unitFor = (text: string) => {
      const norm = (value: string) =>
        value
          .normalize("NFC")
          .replace(/[\s.]+/g, "")
          .toLowerCase();
      const key = norm(text);
      return key
        ? (units.find(
          (unit) => norm(unit.name) === key || norm(unit.id) === key,
        )?.id ?? "")
        : "";
    };
    const queue = [...materials];
    let id = nextId;
    const next = items.map((item) => {
      if (item.code || item.name || queue.length === 0) return item;
      const material = queue.shift()!;
      return {
        ...item,
        code: material.code,
        name: material.name,
        unit: unitFor(material.unit),
        pendingItemId: material.pendingItemId,
      };
    });
    while (queue.length > 0 && next.length < 100) {
      const material = queue.shift()!;
      next.push({
        ...blankItem(id++),
        code: material.code,
        name: material.name,
        unit: unitFor(material.unit),
        pendingItemId: material.pendingItemId,
      });
    }
    setItems(next);
    setNextId(id);
    setPickerOpen(false);
    if (queue.length > 0)
      setSaveError("เพิ่มรายการได้สูงสุด 100 แถว รายการที่เกินไม่ถูกเพิ่ม");
  }
  function startEdit(record: FinishedGoodsOrder) {
    if (savingRef.current) return;
    clearForm();
    setNotice("");
    setEditing({ id: record.id, documentNumber: record.documentNumber });
    setLocation(record.location);
    setDate(record.date);
    setStock(record.stock);
    setOrder(record.order === true);
    setOther(record.other);
    setOtherReason(record.otherReason);
    setItems(record.items.map((item) => ({ ...item })));
    setNextId(Math.max(0, ...record.items.map((item) => item.id)) + 1);
    setResponsible({ ...record.responsible });
    setApprover({ ...record.approver });
    setTab("form");
  }
  async function removeRecord(record: FinishedGoodsOrder) {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setNotice("");
    try {
      await deleteFinishedGoodsOrder(record.id, await readFactoryCsrfToken());
      setRecords((previous) => previous.filter((row) => row.id !== record.id));
      setNotice(
        `ลบ ${record.documentNumber} เรียบร้อยแล้ว${record.stockPostings?.length || record.productPostings?.length ? " และคืนยอดในหน้าสต็อกแล้ว" : ""}${record.items.some((item) => item.pendingItemId) ? " และคืนยอดสินค้ารอบรรจุแล้ว" : ""}`,
      );
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "ลบเอกสารไม่สำเร็จ");
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }
  function updateFilter(key: keyof typeof filters, value: string) {
    setFilters((current) => ({ ...current, [key]: value }));
    setPage(1);
  }
  const filtered = filterFinishedGoodsOrders(records, filters);
  const pendingCount = items.filter((item) => item.pendingItemId).length;
  const bioCount = items.filter(
    (item) => item.code && !item.pendingItemId,
  ).length;
  const activePage = Math.min(
    page,
    Math.max(1, Math.ceil(filtered.length / pageSize)),
  );
  useEffect(() => {
    const controller = new AbortController();
    void loadFinishedGoodsOrders(controller.signal)
      .then((value) => {
        if (!controller.signal.aborted) {
          setRecords(sortFinishedGoodsOrders(value));
          setHistoryError("");
        }
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted)
          setHistoryError(
            error instanceof Error ? error.message : "โหลดประวัติไม่สำเร็จ",
          );
      })
      .finally(() => {
        if (!controller.signal.aborted) setHistoryLoading(false);
      });
    return () => controller.abort();
  }, [reload]);
  function retryHistory() {
    setHistoryError("");
    setHistoryLoading(true);
    setReload((value) => value + 1);
  }
  function changeDate(value: string) {
    if (value !== date) {
      setReservation(null);
      setSaveError("");
    }
    setDate(value);
  }
  async function save() {
    if (
      savingRef.current ||
      loading ||
      loadError ||
      historyLoading ||
      historyError
    )
      return;
    setNotice("");
    if (
      !editing &&
      (!reservation || !hasUsableFinishedGoodsNumber(reservation, date))
    ) {
      setReservation(null);
      setSaveError("กรุณาสร้างเลขเอกสารใหม่ให้ตรงกับวันที่สั่งผลิต");
      return;
    }
    if (!location) {
      setSaveError("กรุณาเลือกสถานที่ผลิต");
      return;
    }
    const documentNumber =
      editing?.documentNumber ?? reservation?.documentNo ?? "";
    const document: FinishedGoodsOrderDraft = {
      location,
      date,
      documentNumber,
      stock,
      order,
      other,
      otherReason,
      items,
      responsible,
      approver,
    };
    savingRef.current = true;
    setSaving(true);
    setSaveError("");
    try {
      const csrf = await readFactoryCsrfToken();
      const saved = editing
        ? await updateFinishedGoodsOrder(editing.id, document, csrf)
        : await saveFinishedGoodsOrder(document, reservation!.id, csrf);
      setRecords((previous) =>
        sortFinishedGoodsOrders([
          saved,
          ...previous.filter((row) => row.id !== saved.id),
        ]),
      );
      clearForm();
      setFilters({ search: "", from: "", to: "" });
      setPage(1);
      setTab("history");
      setNotice(
        `${editing ? "แก้ไข" : "บันทึก"} ${saved.documentNumber} เรียบร้อยแล้ว`,
      );
      setStockWarnings(finishedGoodsStockWarnings(saved));
    } catch (error) {
      setSaveError(
        error instanceof Error ? error.message : "บันทึกเอกสารไม่สำเร็จ",
      );
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }
  return (
    <div className="factory-itech-theme min-w-0 space-y-5">
      <AlertDialog
        open={stockWarnings.length > 0}
        onOpenChange={(open) => {
          if (!open) setStockWarnings([]);
        }}
      >
        <AlertDialogContent className="factory-itech-theme">
          <AlertDialogHeader>
            <AlertDialogTitle>บันทึกแล้ว แต่ต้องไปเติมยอดสินค้า</AlertDialogTitle>
            <AlertDialogDescription>
              กรุณาใส่ยอดยกมาของสินค้าต่อไปนี้ในหน้าสต็อก
              ถ้าไม่เติม ยอดคงเหลือจะไม่ถูกต้องหรือติดลบ
            </AlertDialogDescription>
          </AlertDialogHeader>
          <ul className="max-h-60 list-inside list-disc overflow-y-auto text-sm">
            {stockWarnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
          <AlertDialogFooter>
            <AlertDialogAction>รับทราบ</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {tab === "form" && editing && (
        <DocumentEditBanner
          documentNumber={editing.documentNumber}
          unsaved={dirty}
          disabled={saving}
          onCancel={back}
        />
      )}
      <PageHeader
        title={title}
        description="FR-P2-04/Rev.00 · โรงงานกาญจนบุรี 2"
        actions={
          <DocumentViewActions
            showingForm={tab === "form"}
            disabled={saving}
            onCreate={() => {
              clearForm();
              setNotice("");
              setTab("form");
            }}
            unsaved={dirty}
            unsavedMessage="ข้อมูลที่กรอกหรือแก้ไขไว้ยังไม่ได้บันทึกและจะหายไป"
            onHistory={back}
          />
        }
      />
      {notice && (
        <p
          role="status"
          className="rounded-xl border bg-surface p-3 text-sm text-primary"
        >
          {notice}
        </p>
      )}
      {tab === "history" ? (
        <div className="min-w-0 space-y-4">
          {historyError && (
            <div
              role="alert"
              className="flex flex-wrap items-center gap-2 text-sm text-danger"
            >
              {historyError}
              <Button type="button" variant="outline" onClick={retryHistory}>
                ลองใหม่
              </Button>
            </div>
          )}
          <HistoryFilterBar
            title={`ประวัติ${title}`}
            filteredCount={filtered.length}
            totalCount={records.length}
            search={filters.search}
            from={filters.from}
            to={filters.to}
            pageSize={pageSize}
            searchPlaceholder="ค้นหา (เลขที่เอกสาร/สถานที่/รายการสินค้า)"
            onSearchChange={(value) => updateFilter("search", value)}
            onFromChange={(value) => updateFilter("from", value)}
            onToChange={(value) => updateFilter("to", value)}
            onPageSizeChange={(value) => {
              setPageSize(value);
              setPage(1);
            }}
            onClear={() => {
              setFilters({ search: "", from: "", to: "" });
              setPage(1);
            }}
          />
          <FactoryDataTable<FinishedGoodsOrder>
            variant="history"
            selection={{ ...finishedGoodsOrderExport, allRows: filtered }}
            rows={filtered.slice(
              (activePage - 1) * pageSize,
              activePage * pageSize,
            )}
            rowKey={(row) => row.id}
            minWidth={720}
            emptyMessage={
              historyLoading
                ? "กำลังโหลดประวัติเอกสาร..."
                : historyError
                  ? "โหลดประวัติไม่สำเร็จ"
                  : "ไม่พบเอกสาร"
            }
            pagination={
              <Pagination
                variant="history"
                page={activePage}
                pageSize={pageSize}
                total={filtered.length}
                onChange={setPage}
              />
            }
            columns={[
              {
                key: "number",
                label: "เลขที่เอกสาร",
                render: (row) => row.documentNumber,
              },
              {
                key: "date",
                label: "วันที่",
                render: (row) => formatThaiDate(row.date) || "-",
              },
              {
                key: "location",
                label: "สถานที่",
                render: (row) => row.locationName,
              },
              { key: "reason", label: "เหตุผล", render: (row) => row.reason },

              {
                key: "action",
                label: "จัดการ",
                render: (row) => (
                  <DocumentHistoryActions
                    label={`จัดการ ${row.documentNumber}`}
                    disabled={saving}
                    onView={() => setViewing(row)}
                    onPrint={() => handlePrintPreview(row)}
                    onEdit={() => startEdit(row)}
                    onDelete={() => setDeletingOrder(row)}
                  />
                ),
              },
            ]}
          />
        </div>
      ) : (
        <fieldset disabled={saving} className="min-w-0 space-y-5">
          <SectionCard title="ส่วนหัวเอกสาร">
            {loadError && (
              <div
                role="alert"
                className="mb-3 flex flex-wrap items-center gap-2 text-sm text-danger"
              >
                โหลดข้อมูลหลักไม่สำเร็จ: {loadError}
                <Button type="button" variant="outline" onClick={retry}>
                  ลองใหม่
                </Button>
              </div>
            )}
            <div className="grid items-end gap-4 md:grid-cols-3">
              <div className="min-w-0 space-y-2">
                <Label htmlFor="fg-location">สถานที่</Label>
                <Select
                  value={location}
                  disabled={loading || Boolean(loadError)}
                  onValueChange={(value) =>
                    setLocation(value === "__clear_site__" ? "" : value)
                  }
                >
                  <SelectTrigger
                    id="fg-location"
                    className="w-full min-w-0 bg-surface"
                  >
                    <SelectValue
                      placeholder={
                        loading ? "กำลังโหลด..." : "เลือกสถานที่ผลิต"
                      }
                    />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__clear_site__">
                      เลือกสถานที่ผลิต
                    </SelectItem>
                    {sites.map((site) => (
                      <SelectItem key={site.id} value={site.id}>
                        {site.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <ThaiBuddhistDatePicker
                labelClassName="leading-none"
                label="วันที่สั่งผลิต"
                value={date}
                onChange={changeDate}
                disabled={Boolean(editing)}
              />
              <div className="min-w-0 space-y-2">
                <Label htmlFor="fg-number">เอกสารเลขที่</Label>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <Input
                    id="fg-number"
                    readOnly
                    value={
                      reservation?.documentNo ?? editing?.documentNumber ?? ""
                    }
                    placeholder="กรุณาสร้างเลขเอกสาร"
                    className="min-w-0 flex-1 bg-muted/40"
                  />
                  {!editing && (
                    <Button
                      type="button"
                      variant="outline"
                      className="factory-itech-button-outline shrink-0"
                      disabled={saving}
                      onClick={() => {
                        if (reservation) {
                          setReservation(null);
                          setSaveError("");
                        } else setNumberOpen(true);
                      }}
                    >
                      {reservation ? "ล้างเลข" : "สร้างเลข"}
                    </Button>
                  )}
                </div>
              </div>
            </div>
            <div
              role="group"
              aria-label="เหตุผล"
              className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-3 border-t pt-4"
            >
              <span className="shrink-0 text-sm font-medium">เหตุผล:</span>
              <div className="flex shrink-0 items-center gap-2">
                <Checkbox
                  id="fg-stock"
                  checked={stock}
                  onCheckedChange={(value) => {
                    setStock(value === true);
                    if (value === true) setOrder(false);
                  }}
                />
                <Label htmlFor="fg-stock">เพื่อสต็อก</Label>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <Checkbox
                  id="fg-order"
                  checked={order}
                  onCheckedChange={(value) => {
                    setOrder(value === true);
                    if (value === true) setStock(false);
                  }}
                />
                <Label htmlFor="fg-order">มีออเดอร์</Label>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <Checkbox
                  id="fg-other"
                  checked={other}
                  onCheckedChange={(value) => {
                    setOther(value === true);
                    if (value !== true) setOtherReason("");
                  }}
                />
                <Label htmlFor="fg-other">อื่น ๆ คือ</Label>
              </div>
              <Input
                aria-label="ระบุเหตุผลเพิ่มเติม"
                className="min-w-40 flex-1"
                placeholder="ระบุเหตุผลเพิ่มเติม"
                disabled={!other}
                value={otherReason}
                onChange={(e) => setOtherReason(e.currentTarget.value)}
              />
            </div>
            {(stock || order) && bioCount > 0 && (
              <p className="mt-2 text-xs text-muted-foreground">
                แถวจากสต็อกสินค้า BIO {bioCount} รายการ:{" "}
                {stock
                  ? "เพิ่มเข้าสต็อกสินค้า BIO (รับเข้า)"
                  : "ตัดออกจากสต็อกสินค้า BIO (จ่ายลูกค้า)"}
              </p>
            )}
            {pendingCount > 0 && (
              <p className="mt-2 text-xs text-muted-foreground">
                แถวสินค้ารอบรรจุ {pendingCount} รายการ:{" "}
                {stock
                  ? "เพิ่มเข้าสินค้ารอบรรจุและสต็อกสินค้า (รับเข้า)"
                  : order
                    ? "ตัดออกจากสินค้ารอบรรจุและสต็อกสินค้า (จ่ายลูกค้า)"
                    : "ตัดออกจากสินค้ารอบรรจุ"}
              </p>
            )}
          </SectionCard>
          <SectionCard title="รายการสินค้าสำเร็จรูป">
            <div className="space-y-3">
              <Table className="min-w-225 table-fixed border-collapse">
                <colgroup>
                  <col className="w-14" />
                  <col className="w-36" />
                  <col />
                  <col className="w-24" />
                  <col className="w-32" />
                  <col className="w-44" />
                  <col className="w-14" />
                </colgroup>
                <TableHeader variant="history">
                  <TableRow>
                    <TableHead scope="col" className="border text-center">
                      ลำดับ
                    </TableHead>
                    {fields.map((field) => (
                      <TableHead
                        key={field.key}
                        scope="col"
                        className="border text-center"
                      >
                        {field.label}
                      </TableHead>
                    ))}
                    <TableHead scope="col" className="border text-center">
                      จัดการ
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {items.map((item, index) => (
                    <TableRow key={item.id}>
                      <TableCell className="border text-center tabular-nums">
                        {index + 1}
                      </TableCell>
                      {fields.map((field) => (
                        <TableCell key={field.key} className="border p-1.5">
                          {field.key === "code" || field.key === "name" ? (
                            <div className="relative">
                              <Input
                                readOnly
                                aria-label={`${field.label} แถว ${index + 1}`}
                                title={item[field.key]}
                                placeholder="คลิกเพื่อค้นหาสต็อก"
                                value={item[field.key]}
                                className={`cursor-pointer truncate bg-surface ${field.key === "name" && item.pendingItemId ? "pr-24" : "pr-9"}`}
                                onClick={() => setPickerOpen(true)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter" || e.key === " ") {
                                    e.preventDefault();
                                    setPickerOpen(true);
                                  }
                                }}
                              />
                              <Search
                                aria-hidden
                                className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                              />
                              {field.key === "name" && item.pendingItemId && (
                                <span className="absolute top-1/2 right-9 -translate-y-1/2 rounded bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">
                                  รอบรรจุ
                                </span>
                              )}
                            </div>
                          ) : field.key === "unit" ? (
                            <Select
                              disabled={loading || Boolean(loadError)}
                              value={item.unit}
                              onValueChange={(value) =>
                                updateItem(
                                  item.id,
                                  "unit",
                                  value === "__clear_unit__" ? "" : value,
                                )
                              }
                            >
                              <SelectTrigger
                                aria-label={`${field.label} แถว ${index + 1}`}
                                className="w-full min-w-0 bg-surface"
                              >
                                <SelectValue placeholder="เลือกหน่วย" />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="__clear_unit__">
                                  เลือกหน่วย
                                </SelectItem>
                                {units.map((unit) => (
                                  <SelectItem key={unit.id} value={unit.id}>
                                    {unit.name}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          ) : (
                            <Input
                              aria-label={`${field.label} แถว ${index + 1}`}
                              type={
                                field.key === "quantity" ? "number" : "text"
                              }
                              min={field.key === "quantity" ? 0 : undefined}
                              step={
                                field.key === "quantity" ? "0.001" : undefined
                              }
                              value={item[field.key]}
                              onChange={(e) =>
                                updateItem(
                                  item.id,
                                  field.key,
                                  e.currentTarget.value,
                                )
                              }
                            />
                          )}
                        </TableCell>
                      ))}
                      <TableCell className="border text-center">
                        <Button
                          type="button"
                          size="icon-sm"
                          variant="ghost"
                          className="text-danger"
                          aria-label={`ลบรายการแถว ${index + 1}`}
                          disabled={items.length === 1}
                          onClick={() =>
                            setItems((previous) =>
                              previous.filter((row) => row.id !== item.id),
                            )
                          }
                        >
                          <Trash2 />
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <Button
                type="button"
                variant="outline"
                className="factory-itech-button-outline"
                disabled={items.length >= 100}
                onClick={addItem}
              >
                <Plus /> เพิ่มรายการ
              </Button>
            </div>
          </SectionCard>
          <SectionCard title="รายชื่อผู้ลงนาม">
            <div className="grid gap-4 lg:grid-cols-2">
              <SignerCard
                title="ผู้รับผิดชอบการผลิต"
                value={responsible}
                onChange={setResponsible}
              />
              <SignerCard
                title="ผู้อนุมัติ"
                value={approver}
                onChange={setApprover}
              />
            </div>
          </SectionCard>
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-surface p-4">
            <div className="min-w-0 space-y-1">
              {saveError && (
                <p role="alert" className="text-sm text-danger">
                  {saveError}
                </p>
              )}
              {historyError && (
                <div
                  role="alert"
                  className="flex flex-wrap items-center gap-2 text-sm text-danger"
                >
                  {historyError}
                  <Button
                    type="button"
                    variant="outline"
                    onClick={retryHistory}
                  >
                    ลองใหม่
                  </Button>
                </div>
              )}
              {historyLoading && (
                <p role="status" className="text-xs text-muted-foreground">
                  กำลังโหลดประวัติเอกสาร...
                </p>
              )}
              <p className="text-xs text-muted-foreground">
                การลงชื่อในแบบฟอร์มยังไม่ใช่การอนุมัติจริง
              </p>
            </div>
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={reset}>
                ล้างข้อมูล
              </Button>
              <Button
                type="button"
                className="factory-itech-button-primary"
                disabled={
                  saving ||
                  loading ||
                  Boolean(loadError) ||
                  historyLoading ||
                  Boolean(historyError)
                }
                onClick={() => void save()}
              >
                {saving
                  ? "กำลังบันทึก..."
                  : editing
                    ? "บันทึกการแก้ไข"
                    : "บันทึก"}
              </Button>
            </div>
          </div>
        </fieldset>
      )}

      <AlertDialog
        open={deletingOrder !== null}
        onOpenChange={(open) => {
          if (!open) {
            setDeletingOrder(null);
          }
        }}
      >
        <AlertDialogContent appearance="destructive">
          <AlertDialogHeader>
            <AlertDialogTitle>
              ต้องการลบเอกสารนี้หรือไม่?
            </AlertDialogTitle>

            <AlertDialogDescription>
              คุณกำลังจะลบเอกสารเลขที่{" "}
              {deletingOrder?.documentNumber ?? ""}
            </AlertDialogDescription>
          </AlertDialogHeader>

          <div className="space-y-2 text-center text-sm text-muted-foreground">
            <p>เอกสารนี้จะถูกลบอย่างถาวร</p>

            {!!(
              deletingOrder?.stockPostings?.length ||
              deletingOrder?.productPostings?.length
            ) && (
              <p>
                ระบบจะคืนยอดที่เอกสารนี้เคยเพิ่มหรือตัดในสต็อกสินค้าและสต็อกสินค้า
                BIO ยกเว้นสินค้าที่ถูกนำเข้า Excel ใหม่หรือถูกลบหลังบันทึกเอกสาร
              </p>
            )}
            {deletingOrder?.items.some((item) => item.pendingItemId) && (
              <p>ระบบจะคืนยอดที่เคยเพิ่มหรือตัดในสินค้ารอบรรจุ</p>
            )}
          </div>

          <AlertDialogFooter>
            <AlertDialogCancel disabled={saving}>
              ยกเลิก
            </AlertDialogCancel>

            <AlertDialogAction
              variant="destructive"
              disabled={saving || !deletingOrder}
              onClick={() => {
                if (!deletingOrder || savingRef.current) return;

                void removeRecord(deletingOrder);
                setDeletingOrder(null);
              }}
            >
              ลบเอกสาร
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <FinishedGoodsOrderViewDialog
        order={viewing}
        onClose={() => setViewing(null)}
        onPrint={handlePrintPreview}
      />


      {printOrder && (
        <FinishedGoodsOrderPrintPreview
          key={printOrder.id}
          order={printOrder}
          open={true}
          onOpenChange={(open) => {
            if (!open) {
              setPrintOrder(null);
            }
          }}
        />
      )}
      <FinishedGoodsMaterialPickerModal
        open={pickerOpen && tab === "form"}
        onOpenChange={setPickerOpen}
        onConfirm={addMaterials}
      />
      <DocumentNumberGeneratorDialog
        type="finished_goods_orders"
        date={date}
        open={numberOpen}
        onOpenChange={setNumberOpen}
        onApply={(value) => {
          if (
            savingRef.current ||
            !canApplyNumberDate(date, value.documentDate) ||
            !hasUsableFinishedGoodsNumber(value, value.documentDate)
          )
            throw new Error("เลขที่จองไม่ตรงกับวันที่เอกสารหรือหมดอายุ");
          setDate(value.documentDate);
          setReservation(value);
          setSaveError("");
          setNumberOpen(false);
        }}
      />
      <ConfirmDialog
        live
        variant="destructive"
        open={clearing}
        onOpenChange={setClearing}
        title="ล้างข้อมูลที่กรอกไว้ทั้งหมด?"
        description="ข้อมูลที่กรอกหรือแก้ไขไว้ยังไม่ได้บันทึกและจะหายไป"
        confirmLabel="ล้างข้อมูล"
        onConfirm={clearForm}
      />
    </div>
  );
}

"use client";
import { DocumentEditBanner } from "@/src/components/factory/document-edit-banner";
import { ThaiDateInput } from "@/src/components/ui/thai-date-input";
import { useState } from "react";
import {
  Ban,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ClipboardList,
  Copy,
  Download,
  Edit3,
  Eye,
  Printer,
  RotateCcw,
  Search,
  Send,
  Trash2,
  Upload,
  XCircle,
} from "lucide-react";
import { Button } from "@/src/components/ui/button";
import { Input } from "@/src/components/ui/input";
import { Label } from "@/src/components/ui/label";
import { Checkbox } from "@/src/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/src/components/ui/dialog";
import { DocumentNumberGeneratorDialog } from "@/src/components/factory/document-number-generator";
import {
  canApplyNumberDate,
  numberMatchesDraft,
  type NumberReservation,
} from "@/src/lib/document-number/contract";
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/src/components/ui/dropdown-menu";
import { Tabs, TabsList, TabsTrigger } from "@/src/components/ui/tabs";
import {
  StatusBadge,
  FactoryDataTable,
  Pagination,
} from "@/src/components/factory/patterns";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from "@/src/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/src/components/ui/select";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/src/components/ui/popover";
import { PoForm, type PickerKind } from "./po-form";
import {
  PurchasingPickerDialog,
  purchasingDialogHeaderClass,
} from "../purchasing/purchasing-ui";
import { formatThaiDate } from "@/src/lib/date/thai-date";
import { PoPreview } from "./po-preview";
import { usePR } from "../purchase-requisitions/pr-provider";
import {
  remainingQuantity,
  type PRCatalogItem,
  type PRCatalogSource,
} from "../purchase-requisitions/pr-domain";
import { useMasterData } from "../master-data/master-provider";
import {
  allowedActions,
  blankItem,
  blankPo,
  money,
  poStatuses,
  poTotals,
  savePo,
  withMaterial,
  type MasterOption,
  type PoAction,
  type PoErrors,
  type PurchaseOrder,
} from "./po-domain";

const actionLabels: Record<PoAction, string> = {
  submit: "ส่งอนุมัติ",
  approve: "อนุมัติ",
  reject: "ไม่อนุมัติ",
  return_draft: "คืนร่าง",
  cancel: "ยกเลิก",
  close: "ปิดเอกสาร",
  delete: "ลบ",
};

const tabs = [
  { value: "all", label: "ทั้งหมด" },
  { value: "draft", label: "ร่าง" },
  { value: "pending_approval", label: "รออนุมัติ" },
  { value: "receivable", label: "รอรับสินค้า" },
  { value: "approved", label: "อนุมัติแล้ว" },
  { value: "received", label: "รับเข้าแล้ว" },
  { value: "rejected", label: "ไม่อนุมัติ" },
  { value: "cancelled", label: "ยกเลิก" },
];

function matchesStatus(doc: PurchaseOrder, status: string) {
  if (status === "all") return true;
  if (status === "receivable")
    return ["approved", "partial_received"].includes(doc.status);
  return status === "received"
    ? ["received", "partial_received"].includes(doc.status)
    : doc.status === status;
}

function findActiveUnit(
  rows: ReturnType<typeof useMasterData>["state"]["rows"],
  unitText?: string,
  unitRefId?: string,
) {
  const activeUnits = rows.filter((row) => row.kind === "units" && row.active);
  if (unitRefId) {
    const byId = activeUnits.find((row) => row.id === unitRefId);
    if (byId) return byId;
  }
  const normalized = unitText?.trim();
  if (!normalized) return undefined;
  return activeUnits.find(
    (row) =>
      row.name === normalized ||
      row.code === normalized ||
      row.aliases.includes(normalized),
  );
}

function localDay() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Bangkok",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

type Editor = {
  doc: PurchaseOrder;
  baseline: string;
  mode: "create" | "edit" | "view";
  reservation?: NumberReservation;
};

export function PurchaseOrdersWorkspace({
  initialPr = "",
}: {
  initialPr?: string;
}) {
  const { loading, loadError, retry } = usePR();
  const masters = useMasterData();
  if (loading || masters.loading)
    return <p role="status">กำลังโหลดใบสั่งซื้อและข้อมูลหลัก…</p>;
  if (loadError || masters.loadError)
    return (
      <div>
        <p role="alert">{loadError || masters.loadError}</p>
        <Button onClick={loadError ? retry : masters.retry}>ลองอีกครั้ง</Button>
      </div>
    );
  return <PurchaseOrdersContent initialPr={initialPr} />;
}

function PurchaseOrdersContent({ initialPr }: { initialPr: string }) {
  const { pos: records, references, catalog, canApprove, savePO, actPO } = usePR();
  const { state } = useMasterData();
  const suppliers: MasterOption[] = state.rows.filter(
    (row) => row.kind === "suppliers" && row.active,
  );
  const warehouses: MasterOption[] = state.rows.filter(
    (row) => row.kind === "warehouses" && row.active,
  );
  const units: MasterOption[] = state.rows.filter(
    (row) => row.kind === "units" && row.active,
  );
  const materials = state.rows
    .filter((row) => row.kind === "materials" && row.active)
    .flatMap((row) => {
      const unit = state.rows.find(
        (master) =>
          master.kind === "units" && master.active && master.id === row.typeId,
      );
      return unit
        ? [{ id: row.id, code: row.code, name: row.name, unit: unit.name }]
        : [];
    });
  const availablePR = references.filter((pr) =>
    pr.items.some((line) => remainingQuantity(line) > 0),
  );

  function fromPR(
    doc: PurchaseOrder,
    pr: (typeof references)[number],
  ): PurchaseOrder {
    const remaining = pr.items.filter((line) => remainingQuantity(line) > 0);
    const supplier = suppliers.find(
      (row) => row.code === remaining[0]?.supplierCode,
    );
    const warehouse = warehouses.find((row) => row.code === pr.warehouseCode);
    const items = remaining
      .filter((line) => line.supplierCode === (remaining[0]?.supplierCode ?? ""))
      .map((line) => {
        const prRefId = pr.masterRefs?.[`material:${line.id}`]?.id;
        const catalogItem =
          (prRefId
            ? catalog.find(
                (row) => row.id === prRefId && row.code === line.code,
              )
            : undefined) ?? catalog.find((row) => row.code === line.code);
        const legacyMaterial = !catalogItem
          ? materials.find(
              (row) =>
                (prRefId && row.id === prRefId && row.code === line.code) ||
                row.code === line.code,
            )
          : undefined;
        return {
          ...blankItem(crypto.randomUUID()),
          request_ref_item_id: line.id,
          raw_material_id: catalogItem?.id ?? legacyMaterial?.id ?? "",
          material_code_snapshot: line.code,
          material_name_snapshot: line.name,
          specification: line.specification,
          unit: line.unit,
          ordered_qty: String(remainingQuantity(line)),
          unit_price: line.price === null ? "" : String(line.price),
          expected_delivery_date: pr.neededDate,
        };
      });
    return {
      ...doc,
      request_ref_id: pr.id,
      request_ref_no: pr.number,
      supplier_id: supplier?.id ?? "",
      supplier_code_snapshot: supplier?.code ?? "",
      supplier_name_snapshot: supplier?.name ?? "",
      warehouse_code: pr.warehouseCode,
      warehouse_name: warehouse?.name ?? "",
      expected_delivery_date: pr.neededDate,
      items,
    };
  }

  const [search, setSearch] = useState(""),
    [status, setStatus] = useState("all"),
    [page, setPage] = useState(1),
    [pageSize, setPageSize] = useState(10);
  const [from, setFrom] = useState(""),
    [to, setTo] = useState("");
  const invalidRange = Boolean(from && to && from > to);
  const [selected, setSelected] = useState<string[]>([]),
    [message, setMessage] = useState("");
  const [editor, setEditor] = useState<Editor | null>(() => {
    const pr = availablePR.find((reference) => reference.id === initialPr);
    if (!pr) return null;
    const doc = fromPR(blankPo(localDay()), pr);
    return { doc, baseline: JSON.stringify(doc), mode: "create" };
  });
  const [errors, setErrors] = useState<PoErrors>({});
  const [busy, setBusy] = useState(false);
  const [picker, setPicker] = useState<{
    kind: PickerKind;
    rowId?: string;
  } | null>(null);
  const [preview, setPreview] = useState<string[]>([]),
    [numberOpen, setNumberOpen] = useState(false);
  const [confirmation, setConfirmation] = useState<{
    title: string;
    description: string;
    run: () => void | Promise<void>;
  } | null>(null);
  const filtered = records.filter(
    (r) =>
      !invalidRange &&
      matchesStatus(r, status) &&
      (!from || r.po_date >= from) &&
      (!to || r.po_date <= to) &&
      `${r.po_no} ${r.supplier_name_snapshot} ${r.warehouse_name} ${r.items.map((x) => x.material_name_snapshot).join(" ")}`
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
  );
  const safePage = Math.min(
      page,
      Math.max(1, Math.ceil(filtered.length / pageSize)),
    ),
    visible = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);
  const selection = records.filter((r) => selected.includes(r.id));
  const permittedActions = (poStatus: PurchaseOrder["status"]) =>
    allowedActions(poStatus).filter(
      (action) =>
        canApprove || !["approve", "reject", "return_draft"].includes(action),
    );
  const activeRow =
    editor && picker?.rowId
      ? editor.doc.items.find((r) => r.id === picker.rowId)
      : undefined;

  function open(doc: PurchaseOrder, mode: Editor["mode"]) {
    const clone = structuredClone(doc);
    setEditor({ doc: clone, baseline: JSON.stringify(clone), mode });
    setErrors({});
  }

  function closeEditor() {
    if (busy) return;
    if (
      editor &&
      editor.mode !== "view" &&
      JSON.stringify(editor.doc) !== editor.baseline
    )
      setConfirmation({
        title: "ละทิ้งข้อมูลที่ยังไม่บันทึก?",
        description: "เอกสารที่บันทึกไว้จะไม่เปลี่ยน",
        run: () => {
          setEditor(null);
          setErrors({});
        },
      });
    else setEditor(null);
  }

  async function save(submit: boolean) {
    if (!editor || editor.mode === "view" || busy) return;
    if (
      editor.mode === "create" &&
      !numberMatchesDraft(
        editor.reservation,
        editor.doc.po_no,
        editor.doc.po_date,
        editor.doc.warehouse_code,
      )
    ) {
      setErrors({
        po_no: "กรุณาจองเลขที่ PO ใหม่ให้ตรงกับวันที่และคลังสินค้าก่อนบันทึก",
      });
      return;
    }
    const result = savePo(
      records,
      editor.doc,
      crypto.randomUUID(),
      new Date().toISOString(),
      submit,
    );
    setErrors(result.errors);
    if (!result.saved) return;
    setBusy(true);
    try {
      await savePO(editor.doc, submit, editor.reservation?.id);
      setEditor(null);
      setMessage(submit ? "ส่งใบสั่งซื้อขออนุมัติแล้ว" : "บันทึกใบสั่งซื้อแล้ว");
    } catch (error) {
      setErrors({
        document:
          error instanceof Error ? error.message : "บันทึกใบสั่งซื้อไม่สำเร็จ",
      });
    } finally {
      setBusy(false);
    }
  }

  function requestAction(ids: string[], action: PoAction) {
    setConfirmation({
      title: `${actionLabels[action]}ใบสั่งซื้อ?`,
      description: `ตรวจสอบก่อนยืนยัน ${ids.length} เอกสาร`,
      run: async () => {
        try {
          await actPO(ids, action);
          setSelected([]);
          setMessage(`${actionLabels[action]}สำเร็จ`);
        } catch (e) {
          setMessage(
            e instanceof Error ? e.message : "เปลี่ยนสถานะใบสั่งซื้อไม่สำเร็จ",
          );
        }
      },
    });
  }

  function copy(doc: PurchaseOrder) {
    open(
      {
        ...structuredClone(doc),
        id: "",
        po_no: "",
        po_date: localDay(),
        status: "draft",
        created_at: "",
        updated_at: "",
        request_ref_id: "",
        request_ref_no: "",
        items: doc.items.map((r) => ({
          ...r,
          id: crypto.randomUUID(),
          received_qty: "0",
          request_ref_item_id: "",
        })),
      },
      "create",
    );
  }

  function applyMaster(option: MasterOption) {
    if (!editor || !picker) return;
    const doc = editor.doc;
    const next =
      picker.kind === "supplier"
        ? {
            ...doc,
            supplier_id: option.id,
            supplier_code_snapshot: option.code,
            supplier_name_snapshot: option.name,
          }
        : picker.kind === "warehouse"
          ? { ...doc, warehouse_code: option.code, warehouse_name: option.name }
          : picker.kind === "unit"
            ? {
                ...doc,
                items: doc.items.map((r) =>
                  r.id === picker.rowId ? { ...r, unit: option.name } : r,
                ),
              }
            : {
                ...doc,
                items: doc.items.map((r) =>
                  r.id === picker.rowId ? withMaterial(r, option) : r,
                ),
              };
    setEditor({ ...editor, doc: next });
    setPicker(null);
  }

  function applyCatalogItem(entry: PRCatalogItem) {
    if (!editor || !picker || picker.kind !== "material" || !picker.rowId)
      return;
    const matchedUnit =
      entry.source === "stock_products"
        ? findActiveUnit(state.rows, entry.unit, entry.unitRefId)
        : undefined;
    const option: MasterOption = {
      id: entry.id,
      code: entry.code,
      name: entry.name,
      unit: matchedUnit?.name ?? "",
    };
    setEditor({
      ...editor,
      doc: {
        ...editor.doc,
        items: editor.doc.items.map((r) =>
          r.id === picker.rowId ? withMaterial(r, option) : r,
        ),
      },
    });
    setPicker(null);
  }

  function clearCatalogItem() {
    if (!editor || !picker || picker.kind !== "material" || !picker.rowId)
      return;
    setEditor({
      ...editor,
      doc: {
        ...editor.doc,
        items: editor.doc.items.map((r) =>
          r.id === picker.rowId
            ? {
                ...r,
                raw_material_id: "",
                material_code_snapshot: "",
                material_name_snapshot: "",
                specification: "",
                unit: "",
              }
            : r,
        ),
      },
    });
    setPicker(null);
  }

  function applyNumber(value: NumberReservation) {
    if (
      !editor ||
      editor.mode !== "create" ||
      !canApplyNumberDate(editor.doc.po_date, value.documentDate)
    )
      throw new Error("วันที่เอกสารไม่ตรงกับเลขที่จอง");
    if (
      editor.doc.request_ref_id &&
      value.warehouseCode &&
      value.warehouseCode !== editor.doc.warehouse_code
    )
      throw new Error("คลังสินค้าต้องตรงกับใบขอซื้อที่อ้างอิง");
    const warehouse = value.warehouseCode
      ? warehouses.find((row) => row.code === value.warehouseCode)
      : undefined;
    if (value.warehouseCode && !warehouse)
      throw new Error("ไม่พบคลังที่เปิดใช้งาน กรุณาโหลดข้อมูลใหม่");
    setEditor({
      ...editor,
      reservation: value,
      doc: {
        ...editor.doc,
        po_no: value.documentNo,
        po_date: value.documentDate,
        ...(warehouse
          ? { warehouse_code: warehouse.code, warehouse_name: warehouse.name }
          : {}),
      },
    });
    setErrors({});
  }

  const selectedMasterId =
    picker?.kind === "supplier"
      ? editor?.doc.supplier_id || undefined
      : picker?.kind === "warehouse"
        ? warehouses.find((row) => row.code === editor?.doc.warehouse_code)?.id
        : picker?.kind === "unit" && activeRow?.unit
          ? findActiveUnit(state.rows, activeRow.unit)?.id
          : undefined;

  return (
    <div className="factory-itech-theme min-w-0 space-y-5">
      <Card className="gap-0 overflow-hidden rounded-2xl border bg-surface py-0 shadow-sm">
        <CardHeader className="gap-2 border-b px-5 py-4">
          <CardTitle className="flex items-center gap-3 text-lg font-semibold">
            <span className="rounded-full bg-muted p-2">
              <ClipboardList className="size-4" aria-hidden="true" />
            </span>
            ติดตามใบสั่งซื้อ
          </CardTitle>
          <CardDescription>จัดทำและติดตามใบสั่งซื้อของโรงงาน</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4 p-5">
          <form
            aria-label="ตัวกรอง PO"
            className="flex flex-wrap items-center gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              setPage(1);
            }}
          >
            <div className="flex min-w-[min(100%,260px)] flex-1 items-stretch overflow-hidden rounded-xl border bg-surface focus-within:ring-2 focus-within:ring-ring">
              <Label htmlFor="po-search" className="sr-only">
                ค้นหา PO
              </Label>
              <Input
                id="po-search"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="เลขที่ PO / ผู้ขาย / คลัง / สินค้า [Enter]"
                className="h-11 min-w-0 flex-1 rounded-none border-0 bg-transparent shadow-none focus-visible:ring-0"
              />
              <Button
                type="submit"
                className="factory-itech-button-primary h-11 w-12 shrink-0 rounded-none"
                aria-label="ค้นหา"
                title="ค้นหา"
              >
                <Search aria-hidden="true" />
              </Button>
            </div>
            <div className="flex h-11 items-center gap-2 rounded-xl border bg-surface px-3 text-sm">
              <Label
                htmlFor="po-page-size"
                className="text-xs text-muted-foreground"
              >
                แสดง
              </Label>
              <Select
                value={String(pageSize)}
                onValueChange={(value) => {
                  setPageSize(Number(value));
                  setPage(1);
                }}
              >
                <SelectTrigger
                  id="po-page-size"
                  className="h-9 w-20 border-0 shadow-none"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {[5, 10, 20, 25, 50, 100].map((n) => (
                    <SelectItem key={n} value={String(n)}>
                      {n}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <span className="text-xs text-muted-foreground">รายการ</span>
            </div>
            <Button
              type="button"
              variant="outline"
              className="h-11 rounded-xl"
              onClick={() => {
                setSearch("");
                setFrom("");
                setTo("");
                setStatus("all");
                setPage(1);
                setSelected([]);
              }}
            >
              <RotateCcw aria-hidden="true" />
              รีเซ็ต
            </Button>
          </form>
          <Tabs
            value={status}
            onValueChange={(value) => {
              setStatus(value);
              setPage(1);
            }}
          >
            <TabsList
              aria-label="สถานะใบสั่งซื้อ"
              className="factory-purchasing-tabs h-auto w-full flex-wrap justify-start gap-2 border-0 bg-transparent p-0"
            >
              {tabs.map((t) => (
                <TabsTrigger
                  key={t.value}
                  value={t.value}
                  className="group h-10 flex-none gap-2 rounded-full border bg-muted/60 px-4 text-sm text-muted-foreground shadow-none data-[state=active]:border-primary data-[state=active]:bg-primary data-[state=active]:text-primary-foreground"
                >
                  {t.label}
                  <span className="rounded-full bg-surface px-2 py-0.5 text-xs tabular-nums group-data-[state=active]:bg-white/20 group-data-[state=active]:text-primary-foreground">
                    {records.filter((r) => matchesStatus(r, t.value)).length}
                  </span>
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        </CardContent>
      </Card>
      <Card className="gap-0 rounded-2xl border bg-surface py-0 shadow-sm">
        <CardContent className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
          <p className="text-sm text-muted-foreground">
            แสดง {filtered.length} รายการ
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              className="rounded-xl"
              disabled
              title="ยังไม่รองรับการนำเข้า Excel"
            >
              <Upload aria-hidden="true" />
              นำเข้า Excel
            </Button>
            <Button
              type="button"
              className="rounded-xl"
              disabled
              title="ยังไม่รองรับการดาวน์โหลด Excel"
            >
              <Download aria-hidden="true" />
              นำออก Excel
            </Button>
            <Button
              type="button"
              className="rounded-xl"
              onClick={() =>
                open(
                  {
                    ...blankPo(localDay()),
                    items: [blankItem(crypto.randomUUID())],
                  },
                  "create",
                )
              }
            >
              สร้างเอกสาร
            </Button>
          </div>
        </CardContent>
      </Card>
      {message && (
        <p role="status" className="rounded-lg border bg-muted/30 p-3 text-sm">
          {message}
        </p>
      )}
      {invalidRange && (
        <p role="alert" className="text-sm text-danger">
          วันที่สิ้นสุดต้องไม่น้อยกว่าวันเริ่มต้น
        </p>
      )}
      <div className="min-w-0 [&_.factory-table]:rounded-[28px] [&_.factory-table]:shadow-sm **:data-[slot=table-container]:max-h-[min(65vh,660px)] **:data-[slot=table-container]:overflow-auto **:data-[slot=table-header]:sticky **:data-[slot=table-header]:top-0 **:data-[slot=table-header]:z-10 **:data-[slot=table-cell]:py-5">
        <FactoryDataTable
          variant="history"
          rows={visible}
          rowKey={(r) => r.id}
          minWidth={1600}
          columns={[
            {
              key: "select",
              label: "เลือกเอกสาร",
              width: 56,
              minWidth: 56,
              maxWidth: 80,
              header: (
                <Checkbox
                  id="po-select-page"
                  className="rounded-[2px]!"
                  aria-label="เลือกเอกสารในหน้านี้ทั้งหมด"
                  disabled={!visible.length}
                  checked={
                    visible.length > 0 &&
                    visible.every((r) => selected.includes(r.id))
                      ? true
                      : visible.some((r) => selected.includes(r.id))
                        ? "indeterminate"
                        : false
                  }
                  onCheckedChange={(checked) =>
                    setSelected(
                      checked === true
                        ? [...new Set([...selected, ...visible.map((r) => r.id)])]
                        : selected.filter(
                            (id) => !visible.some((r) => r.id === id),
                          ),
                    )
                  }
                />
              ),
              render: (r) => (
                <Checkbox
                  className="rounded-[2px]!"
                  aria-label={`เลือก ${r.po_no}`}
                  checked={selected.includes(r.id)}
                  onCheckedChange={(checked) =>
                    setSelected(
                      checked === true
                        ? [...selected.filter((id) => id !== r.id), r.id]
                        : selected.filter((id) => id !== r.id),
                    )
                  }
                />
              ),
            },
            {
              key: "number",
              label: "เลขที่ PO",
              width: 180,
              render: (r) => (
                <div className="space-y-1">
                  <Button
                    variant="link"
                    className="h-auto px-0 text-base font-bold"
                    onClick={() => open(r, "view")}
                  >
                    {r.po_no}
                  </Button>
                  <p className="text-xs text-muted-foreground">
                    เอกสารใบสั่งซื้อ
                  </p>
                </div>
              ),
            },
            {
              key: "date",
              label: "วันที่เอกสาร",
              width: 180,
              render: (r, index) => (
                <div className="space-y-1">
                  <p>{formatThaiDate(r.po_date) || "—"}</p>
                  <p className="text-xs text-muted-foreground">
                    ลำดับ {(safePage - 1) * pageSize + index + 1}
                  </p>
                </div>
              ),
            },
            {
              key: "supplier",
              label: "ผู้ขาย",
              width: 180,
              textOverflow: "wrap",
              render: (r) => (
                <p className="max-w-52 whitespace-normal wrap-break-word">
                  {r.supplier_name_snapshot}
                </p>
              ),
            },
            {
              key: "warehouse",
              label: "คลัง / Site",
              width: 180,
              textOverflow: "wrap",
              render: (r) => r.warehouse_name,
            },
            {
              key: "items",
              label: "รายการสินค้า",
              width: 260,
              render: (r) => (
                <p className="max-w-52 whitespace-normal wrap-break-word">
                  {r.items.map((i) => i.material_name_snapshot).join(" / ")}
                </p>
              ),
            },
            {
              key: "total",
              label: "ยอดรวม",
              numeric: true,
              render: (r) => `${money(poTotals(r).total)} ${r.currency_code}`,
            },
            {
              key: "status",
              label: "สถานะ",
              render: (r) => (
                <StatusBadge
                  tone={
                    r.status === "approved" || r.status === "received"
                      ? "success"
                      : r.status === "pending_approval"
                        ? "warning"
                        : "neutral"
                  }
                >
                  {poStatuses[r.status]}
                </StatusBadge>
              ),
            },
            {
              key: "delivery",
              label: "กำหนดส่ง",
              render: (r) => formatThaiDate(r.expected_delivery_date) || "—",
            },
            {
              key: "manage",
              label: "จัดการ",
              width: 112,
              minWidth: 112,
              render: (r) => {
                const actions = permittedActions(r.status);
                const workflowActions = actions.filter((a) => a !== "delete");
                const canDelete = actions.includes("delete");
                return (
                  <DropdownMenu modal={false}>
                    <DropdownMenuTrigger asChild>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        aria-label={`จัดการ ${r.po_no}`}
                        className="h-9 gap-1.5 rounded-[10px] border-border bg-surface px-2.5 text-xs font-semibold text-primary transition-all duration-150 hover:bg-primary/5 data-[state=open]:border-[#a3bd58] data-[state=open]:bg-primary/5"
                      >
                        จัดการ
                        <ChevronDown className="size-3.5" aria-hidden="true" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent
                      align="end"
                      sideOffset={6}
                      collisionPadding={8}
                      className="z-100 min-w-48 max-w-[calc(100vw-16px)] max-h-[60vh] overflow-y-auto rounded-xl border-border bg-surface p-1.5 shadow-[0_12px_30px_rgba(23,32,51,0.14)]
                        **:data-[slot=dropdown-menu-item]:gap-2.5
                        **:data-[slot=dropdown-menu-item]:rounded-lg
                        **:data-[slot=dropdown-menu-item]:px-3
                        **:data-[slot=dropdown-menu-item]:py-2.5
                        **:data-[slot=dropdown-menu-item]:text-sm
                        **:data-[slot=dropdown-menu-item]:cursor-pointer"
                    >
                      <DropdownMenuItem onSelect={() => open(r, "view")}>
                        <Eye className="size-4" aria-hidden="true" />
                        ดูรายละเอียด
                      </DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => copy(r)}>
                        <Copy className="size-4" aria-hidden="true" />
                        คัดลอกเอกสาร
                      </DropdownMenuItem>
                      {["draft", "rejected"].includes(r.status) && (
                        <DropdownMenuItem onSelect={() => open(r, "edit")}>
                          <Edit3 className="size-4" aria-hidden="true" />
                          แก้ไข
                        </DropdownMenuItem>
                      )}
                      <DropdownMenuItem onSelect={() => setPreview([r.id])}>
                        <Printer className="size-4" aria-hidden="true" />
                        พิมพ์
                      </DropdownMenuItem>
                      {workflowActions.map((action) => (
                        <DropdownMenuItem
                          key={action}
                          onSelect={() => requestAction([r.id], action)}
                        >
                          {action === "submit" && (
                            <Send className="size-4" aria-hidden="true" />
                          )}
                          {action === "approve" && (
                            <CheckCircle2
                              className="size-4"
                              aria-hidden="true"
                            />
                          )}
                          {action === "reject" && (
                            <XCircle className="size-4" aria-hidden="true" />
                          )}
                          {action === "return_draft" && (
                            <RotateCcw className="size-4" aria-hidden="true" />
                          )}
                          {action === "cancel" && (
                            <Ban className="size-4" aria-hidden="true" />
                          )}
                          {action === "close" && (
                            <CheckCircle2
                              className="size-4"
                              aria-hidden="true"
                            />
                          )}
                          {actionLabels[action]}
                        </DropdownMenuItem>
                      ))}
                      {canDelete && (
                        <DropdownMenuItem
                          variant="destructive"
                          onSelect={() => requestAction([r.id], "delete")}
                        >
                          <Trash2 className="size-4" aria-hidden="true" />
                          {actionLabels.delete}
                        </DropdownMenuItem>
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                );
              },
            },
          ]}
          pagination={
            <Pagination
              variant="history"
              page={safePage}
              pageSize={pageSize}
              total={filtered.length}
              onChange={setPage}
            />
          }
        />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-muted-foreground">
          เลือกแล้ว {selection.length} รายการ
        </p>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Popover>
            <PopoverTrigger asChild>
              <Button type="button" variant="outline">
                <CalendarDays aria-hidden="true" />
                ช่วงวันที่{from || to ? " · ตั้งค่าแล้ว" : ""}
              </Button>
            </PopoverTrigger>
            <PopoverContent
              align="end"
              className="max-w-[calc(100vw-2rem)] space-y-3"
            >
              <div className="grid gap-2">
                <Label htmlFor="po-from">วันที่เริ่มต้น</Label>
                <ThaiDateInput
                  id="po-from"
                  type="date"
                  value={from}
                  max={to || undefined}
                  onValueChange={(nanDateValue) => {
                    setFrom(nanDateValue);
                    setPage(1);
                    setSelected([]);
                  }}
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="po-to">วันที่สิ้นสุด</Label>
                <ThaiDateInput
                  id="po-to"
                  type="date"
                  value={to}
                  min={from || undefined}
                  onValueChange={(nanDateValue) => {
                    setTo(nanDateValue);
                    setPage(1);
                    setSelected([]);
                  }}
                />
              </div>
              <p className="text-xs text-muted-foreground">
                กรองตามช่วงวันที่ทันที
              </p>
            </PopoverContent>
          </Popover>
          <Button
            variant="outline"
            disabled={!selection.length}
            onClick={() => setPreview(selected)}
          >
            <Printer aria-hidden="true" />
            พรีวิวที่เลือก
          </Button>
        </div>
      </div>
      {!!selection.length && (
        <div className="mb-4 flex flex-wrap gap-2">
          {(Object.keys(actionLabels) as PoAction[])
            .filter((action) =>
              selection.every((r) => permittedActions(r.status).includes(action)),
            )
            .map((action) => (
              <Button
                key={action}
                size="sm"
                variant="outline"
                onClick={() => requestAction(selected, action)}
              >
                {actionLabels[action]}ที่เลือก
              </Button>
            ))}
        </div>
      )}
      <Dialog
        open={!!editor}
        onOpenChange={(open) => {
          if (!open) closeEditor();
        }}
      >
        <DialogContent className="factory-itech-theme flex max-h-[94dvh] min-h-0 w-[min(96vw,1500px)] max-w-none flex-col overflow-hidden rounded-2xl sm:max-w-none *:data-[slot=dialog-close]:top-9 *:data-[slot=dialog-close]:right-9 *:data-[slot=dialog-close]:text-primary-foreground">
          <DialogHeader className={purchasingDialogHeaderClass}>
            <DialogTitle>
              {editor?.mode === "view"
                ? "รายละเอียดใบสั่งซื้อ"
                : editor?.mode === "edit"
                  ? "แก้ไขใบสั่งซื้อ"
                  : "สร้างใบสั่งซื้อ"}
            </DialogTitle>
            <DialogDescription>
              บันทึกใบสั่งซื้อและข้อมูลอ้างอิงของโรงงาน
            </DialogDescription>
          </DialogHeader>
          <div className="min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto pr-1">
            {editor?.mode === "edit" && (
              <div className="mb-4">
                <DocumentEditBanner
                  documentNumber={editor.doc.po_no}
                  disabled={busy}
                  onCancel={closeEditor}
                />
              </div>
            )}
            {editor && (
              <PoForm
                doc={editor.doc}
                errors={errors}
                readOnly={editor.mode === "view"}
                onChange={(doc) => setEditor({ ...editor, doc })}
                onSave={(submit) => void save(submit)}
                onCancel={closeEditor}
                onPick={(kind, rowId) => setPicker({ kind, rowId })}
                onNumber={() => setNumberOpen(true)}
              />
            )}
          </div>
        </DialogContent>
      </Dialog>
      {picker &&
        (picker.kind === "supplier" ||
          picker.kind === "warehouse" ||
          picker.kind === "unit") && (
          <PoMasterPicker
            kind={picker.kind}
            options={
              picker.kind === "supplier"
                ? suppliers
                : picker.kind === "warehouse"
                  ? warehouses
                  : units
            }
            selectedId={selectedMasterId}
            onClose={() => setPicker(null)}
            onSelect={applyMaster}
          />
        )}
      {picker?.kind === "material" && (
        <PoCatalogPicker
          key={picker.rowId ?? "material"}
          catalog={catalog}
          selectedId={activeRow?.raw_material_id || undefined}
          onClose={() => setPicker(null)}
          onSelect={applyCatalogItem}
          onClear={clearCatalogItem}
        />
      )}
      {picker?.kind === "pr" && (
        <PurchasingPickerDialog
          title="เลือกใบขอซื้อ (PR)"
          description="แสดงใบขอซื้อที่อนุมัติและยังมียอดคงเหลือ เลือกแล้วจะแทนที่ผู้ขาย คลัง และรายการในฟอร์ม"
          rows={availablePR.map((pr) => ({
            id: pr.id,
            code: pr.number,
            name:
              warehouses.find((row) => row.code === pr.warehouseCode)?.name ??
              pr.warehouseCode,
            detail: `กำหนดส่ง ${formatThaiDate(pr.neededDate)}`,
          }))}
          onClose={() => setPicker(null)}
          onSelect={(row) => {
            const pr = availablePR.find((reference) => reference.id === row.id);
            if (!pr) return;
            setConfirmation({
              title: `ใช้ข้อมูล ${pr.number}?`,
              description: "แทนที่รายการในฟอร์มด้วยยอดสั่งซื้อคงเหลือของ PR",
              run: () => {
                if (editor) setEditor({ ...editor, doc: fromPR(editor.doc, pr) });
                setPicker(null);
              },
            });
          }}
        />
      )}
      <DocumentNumberGeneratorDialog
        open={numberOpen && editor?.mode === "create"}
        onOpenChange={setNumberOpen}
        type="purchase_orders"
        date={editor?.doc.po_date ?? ""}
        initialWarehouseCode={editor?.doc.warehouse_code ?? ""}
        lockedWarehouseCode={
          editor?.doc.request_ref_id ? editor.doc.warehouse_code : undefined
        }
        onApply={applyNumber}
      />
      <PoPreview
        docs={records.filter((r) => preview.includes(r.id))}
        onClose={() => setPreview([])}
      />
      <AlertDialog
        open={!!confirmation}
        onOpenChange={(open) => {
          if (!open) setConfirmation(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirmation?.title}</AlertDialogTitle>
            <AlertDialogDescription>
              {confirmation?.description}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>ยกเลิก</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                confirmation?.run();
                setConfirmation(null);
              }}
            >
              ยืนยัน
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function PoMasterPicker({
  kind,
  options,
  selectedId,
  onSelect,
  onClose,
}: {
  kind: "supplier" | "warehouse" | "unit";
  options: MasterOption[];
  selectedId?: string;
  onSelect: (item: MasterOption) => void;
  onClose: () => void;
}) {
  const label = {
    supplier: "ผู้ขาย",
    warehouse: "คลัง / Site",
    unit: "หน่วยนับ",
  }[kind];
  return (
    <PurchasingPickerDialog
      title={`เลือก${label}`}
      description="ใช้รายการที่เปิดใช้งานจากการตั้งค่าระบบ"
      rows={options}
      selectedId={selectedId}
      onSelect={onSelect}
      onClose={onClose}
    />
  );
}

function PoCatalogPicker({
  catalog,
  selectedId,
  onSelect,
  onClear,
  onClose,
}: {
  catalog: PRCatalogItem[];
  selectedId?: string;
  onSelect: (entry: PRCatalogItem) => void;
  onClear: () => void;
  onClose: () => void;
}) {
  const [sourceFilter, setSourceFilter] = useState<"all" | PRCatalogSource>(
    "all",
  );
  const rmCount = catalog.filter(
    (entry) => entry.source === "stock_raw_material_codes",
  ).length;
  const productCount = catalog.filter(
    (entry) => entry.source === "stock_products",
  ).length;
  const rows = catalog
    .filter((entry) => sourceFilter === "all" || entry.source === sourceFilter)
    .map((entry) => ({
      id: entry.id,
      code: entry.code,
      name: entry.name,
      detail:
        entry.source === "stock_raw_material_codes"
          ? `วัตถุดิบ RM · ${entry.categoryOrGroup}`
          : `สต็อกสินค้า · ${entry.categoryOrGroup}${entry.unit ? ` · ${entry.unit}` : ""}`,
      entry,
    }));

  return (
    <PurchasingPickerDialog
      title="เลือกสินค้า / วัตถุดิบ"
      description="ดึงข้อมูลที่เปิดใช้งานจากทะเบียนรหัสวัตถุดิบ RM และสต็อกสินค้า"
      rows={rows}
      selectedId={selectedId}
      onClose={onClose}
      onClear={onClear}
      onSelect={(row) => onSelect(row.entry)}
      extraControls={
        <div
          className="flex shrink-0 flex-wrap items-center gap-2"
          role="group"
          aria-label="แหล่งข้อมูลสินค้า"
        >
          {(
            [
              { value: "all", label: "ทั้งหมด", count: catalog.length },
              {
                value: "stock_raw_material_codes",
                label: "วัตถุดิบ RM",
                count: rmCount,
              },
              {
                value: "stock_products",
                label: "สต็อกสินค้า",
                count: productCount,
              },
            ] as const
          ).map((tab) => (
            <Button
              key={tab.value}
              type="button"
              size="sm"
              variant={sourceFilter === tab.value ? "default" : "outline"}
              className="rounded-full"
              onClick={() => setSourceFilter(tab.value)}
            >
              {tab.label}
              <span
                className={`ml-1.5 rounded-full px-1.5 text-xs tabular-nums ${
                  sourceFilter === tab.value
                    ? "bg-white/20 text-primary-foreground"
                    : "bg-muted text-muted-foreground"
                }`}
              >
                {tab.count.toLocaleString("th-TH")}
              </span>
            </Button>
          ))}
        </div>
      }
    />
  );
}
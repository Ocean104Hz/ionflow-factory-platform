"use client";
import { ThaiDateInput } from "@/src/components/ui/thai-date-input";
import { useRef, useState } from "react";
import {
  Copy,
  CalendarDays,
  ClipboardList,
  Download,
  RotateCcw,
  Search,
  Upload,
  Eye,
  Edit3,
  Printer,
  Trash2,
  ChevronDown,
  Send,
  CheckCircle2,
  XCircle,
  Ban,
  FilePlus2,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/src/components/ui/dropdown-menu";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from "@/src/components/ui/card";
import { Button } from "@/src/components/ui/button";
import { Input } from "@/src/components/ui/input";
import { Label } from "@/src/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/src/components/ui/select";
import { Checkbox } from "@/src/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/src/components/ui/dialog";
import { PREditor } from "./pr-editor";
import { PRDetail } from "./pr-detail";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/src/components/ui/popover";
import {
  FactoryDataTable,
  Pagination,
  StatusBadge,
  type Column,
} from "@/src/components/factory/patterns";
import { usePR } from "./pr-provider";
import {
  actionLabel,
  actionRules,
  filterPRs,
  quantitySummary,
  statusTone,
  type PR,
  type PRAction,
} from "./pr-domain";
import {
  PRCommand,
  PRCreatePO,
  PRPreview,
  prDate,
} from "./pr-components";
import { PRPrintPreview } from "./pr-print-preview";
import { purchasingDialogHeaderClass } from "../purchasing/purchasing-ui";
import { Tabs, TabsList, TabsTrigger } from "@/src/components/ui/tabs";

type DisplayPRStatus =
  | "draft"
  | "pending_approval"
  | "approved"
  | "rejected"
  | "cancelled";

function normalizeDisplayStatus(status: PR["status"]): DisplayPRStatus {
  if (
    status === "partial_po_created" ||
    status === "fully_po_created" ||
    status === "closed"
  ) {
    return "approved";
  }
  return status;
}

const displayStatusLabel: Record<DisplayPRStatus, string> = {
  draft: "ร่าง",
  pending_approval: "รออนุมัติ",
  approved: "อนุมัติแล้ว",
  rejected: "ไม่อนุมัติ",
  cancelled: "ยกเลิก",
};

const statusTabs: Array<{ value: "all" | DisplayPRStatus; label: string }> = [
  { value: "all", label: "ทั้งหมด" },
  { value: "draft", label: "ร่าง" },
  { value: "pending_approval", label: "รออนุมัติ" },
  { value: "approved", label: "อนุมัติแล้ว" },
  { value: "rejected", label: "ไม่อนุมัติ" },
  { value: "cancelled", label: "ยกเลิก" },
];

const emptyFilters = { search: "", status: "all", from: "", to: "" };
type RowOverlay =
  | { type: "workflow"; id: string; action: PRAction }
  | { type: "delete" | "create-po" | "print"; id: string };

export function PRList() {
  const {
    records,
    batch,
    act,
    copy,
    remove,
    loading,
    loadError,
    retry,
    canApprove,
    user,
  } = usePR();
  const [draft, setDraft] = useState(emptyFilters);
  const [filters, setFilters] = useState(emptyFilters);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState("10");
  const [selected, setSelected] = useState<string[]>([]);
  const [message, setMessage] = useState("");
  const [rowOverlay, setRowOverlay] = useState<RowOverlay | null>(null);
  const [document, setDocument] = useState<
    { mode: "new" } | { mode: "view" | "edit"; id: string } | null
  >(null);
  const actionButtons = useRef(new Map<string, HTMLButtonElement>());
  const returnFocusId = useRef<string | null>(null);
  const filtered = filterPRs(records, { ...filters, status: "all" }).filter(
    (pr) =>
      filters.status === "all" ||
      normalizeDisplayStatus(pr.status) === filters.status,
  );
  const pages = Math.max(1, Math.ceil(filtered.length / Number(pageSize)));
  const currentPage = Math.min(page, pages);
  const visible = filtered.slice(
    (currentPage - 1) * Number(pageSize),
    currentPage * Number(pageSize),
  );
  const selectedRows = filtered.filter((pr) => selected.includes(pr.id));
  const selectedOnPage = visible.filter((pr) =>
    selected.includes(pr.id),
  ).length;
  const invalidRange = Boolean(draft.from && draft.to && draft.from > draft.to);
  const dialogPR =
    document && document.mode !== "new"
      ? records.find((row) => row.id === document.id)
      : undefined;
  const update = (key: keyof typeof draft, value: string) =>
    setDraft((current) => ({ ...current, [key]: value }));
  const toggle = (id: string) =>
    setSelected((ids) =>
      ids.includes(id) ? ids.filter((item) => item !== id) : [...ids, id],
    );
  async function runBatch(
    action: "submit" | "approve" | "reject" | "cancel",
    reason: string,
  ) {
    await batch(
      selectedRows.map((pr) => pr.id),
      action,
      reason,
    );
    setSelected([]);
    setMessage(`ดำเนินการ ${selectedRows.length} ใบสำเร็จ`);
  }
  function afterMenu(id: string, action: () => void) {
    returnFocusId.current = id;
    // Let Radix close the menu before opening another modal and moving focus.
    window.setTimeout(action, 0);
  }
  function restoreMenuFocus() {
    const id = returnFocusId.current;
    returnFocusId.current = null;
    if (id)
      window.requestAnimationFrame(() => actionButtons.current.get(id)?.focus());
  }
  function closeRowOverlay(open: boolean) {
    if (!open) {
      setRowOverlay(null);
      restoreMenuFocus();
    }
  }
  const columns: Column<PR>[] = [
    {
      key: "select",
      label: "เลือกเอกสาร",
      width: 56,
      minWidth: 56,
      maxWidth: 80,
      header: (
        <Checkbox
          className="rounded-[2px]!"
          aria-label="เลือกเอกสารทั้งหมดในหน้านี้"
          disabled={!visible.length}
          checked={
            selectedOnPage === 0
              ? false
              : selectedOnPage === visible.length
                ? true
                : "indeterminate"
          }
          onCheckedChange={(checked) =>
            setSelected((ids) =>
              checked === true
                ? [...new Set([...ids, ...visible.map((pr) => pr.id)])]
                : ids.filter((id) => !visible.some((pr) => pr.id === id)),
            )
          }
        />
      ),
      render: (pr) => (
        <Checkbox
          className="rounded-[2px]!"
          aria-label={`เลือก ${pr.number}`}
          checked={selected.includes(pr.id)}
          onCheckedChange={() => toggle(pr.id)}
        />
      ),
    },
    {
      key: "date",
      label: "วันที่เอกสาร",
      width: 180,
      render: (pr, index) => (
        <div className="space-y-1">
          <div>{prDate(pr.date)}</div>
          <p className="text-xs text-muted-foreground">
            ลำดับ {(currentPage - 1) * Number(pageSize) + index + 1}
          </p>
        </div>
      ),
    },
    {
      key: "number",
      label: "เลขที่ PR",
      width: 180,
      render: (pr) => (
        <div className="space-y-1">
          <Button
            variant="link"
            className="h-auto px-0 text-base font-bold"
            onClick={() => setDocument({ mode: "view", id: pr.id })}
          >
            {pr.number}
          </Button>
          <p className="text-xs text-muted-foreground">เอกสารใบขอซื้อ</p>
        </div>
      ),
    },
    {
      key: "requester",
      label: "ผู้ขอซื้อ",
      width: 180,
      textOverflow: "wrap",
      render: (pr) => (
        <div className="space-y-1">
          <p>{pr.requester || "—"}</p>
          <p className="text-xs text-muted-foreground">{pr.department}</p>
        </div>
      ),
    },
    {
      key: "warehouse",
      label: "คลัง / Site",
      width: 180,
      textOverflow: "wrap",
      render: (pr) => pr.warehouseName || "—",
    },
    {
      key: "items",
      label: "รายการสินค้า",
      width: 260,
      render: (pr) => (
        <span
          className="block truncate"
          title={pr.items.map((item) => item.name).join(", ")}
        >
          {pr.items.map((item) => item.name || "ยังไม่ระบุ").join(", ") || "—"}
        </span>
      ),
    },
    { key: "qty", label: "จำนวนแยกหน่วย", render: quantitySummary },
    {
      key: "status",
      label: "สถานะ",
      render: (pr) => {
        const displayStatus = normalizeDisplayStatus(pr.status);
        return (
          <StatusBadge tone={statusTone[displayStatus]}>
            {displayStatusLabel[displayStatus]}
          </StatusBadge>
        );
      },
    },
    { key: "needed", label: "กำหนดใช้", render: (pr) => prDate(pr.neededDate) },
    {
      key: "action",
      label: "จัดการ",
      width: 112,
      minWidth: 112,
      render: (pr) => (
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <Button
              ref={(button) => {
                if (button) actionButtons.current.set(pr.id, button);
                else actionButtons.current.delete(pr.id);
              }}
              type="button"
              variant="outline"
              size="sm"
              aria-label={`จัดการ ${pr.number}`}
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
            <DropdownMenuItem
              onSelect={() =>
                afterMenu(pr.id, () =>
                  setDocument({ mode: "view", id: pr.id }),
                )
              }
            >
              <Eye className="size-4" aria-hidden="true" />
              ดูรายละเอียด
            </DropdownMenuItem>

            <DropdownMenuItem
              onSelect={() =>
                afterMenu(pr.id, async () => {
                  try {
                    setDocument({ mode: "edit", id: await copy(pr.id) });
                  } catch (issue) {
                    setMessage(
                      issue instanceof Error ? issue.message : "คัดลอกไม่ได้",
                    );
                    restoreMenuFocus();
                  }
                })
              }
            >
              <Copy className="size-4" aria-hidden="true" />
              คัดลอกเอกสาร
            </DropdownMenuItem>

            {["draft", "rejected"].includes(pr.status) && (
              <DropdownMenuItem
                onSelect={() =>
                  afterMenu(pr.id, () =>
                    setDocument({ mode: "edit", id: pr.id }),
                  )
                }
              >
                <Edit3 className="size-4" aria-hidden="true" />
                แก้ไข
              </DropdownMenuItem>
            )}

            <DropdownMenuItem
              onSelect={() =>
                afterMenu(pr.id, () =>
                  setRowOverlay({ type: "print", id: pr.id }),
                )
              }
            >
              <Printer className="size-4" aria-hidden="true" />
              พิมพ์
            </DropdownMenuItem>

            {(Object.keys(actionRules) as PRAction[])
              .filter(
                (action) =>
                  (canApprove || !["approve", "reject"].includes(action)) &&
                  actionRules[action].from.includes(pr.status),
              )
              .map((action) => (
                <DropdownMenuItem
                  key={action}
                  onSelect={() =>
                    afterMenu(pr.id, () =>
                      setRowOverlay({ type: "workflow", id: pr.id, action }),
                    )
                  }
                >
                  {action === "submit" && (
                    <Send className="size-4" aria-hidden="true" />
                  )}
                  {action === "approve" && (
                    <CheckCircle2 className="size-4" aria-hidden="true" />
                  )}
                  {action === "reject" && (
                    <XCircle className="size-4" aria-hidden="true" />
                  )}
                  {action === "cancel" && (
                    <Ban className="size-4" aria-hidden="true" />
                  )}
                  {action === "close" && (
                    <CheckCircle2 className="size-4" aria-hidden="true" />
                  )}
                  {action === "cancel" ? "ยกเลิก" : actionLabel[action]}
                </DropdownMenuItem>
              ))}

            {user.modules.includes("purchase_orders") &&
              ["approved", "partial_po_created"].includes(pr.status) && (
                <DropdownMenuItem
                  onSelect={() =>
                    afterMenu(pr.id, () =>
                      setRowOverlay({ type: "create-po", id: pr.id }),
                    )
                  }
                >
                  <FilePlus2 className="size-4" aria-hidden="true" />
                  สร้าง PO
                </DropdownMenuItem>
              )}

            {pr.status === "draft" && (
              <DropdownMenuItem
                variant="destructive"
                onSelect={() =>
                  afterMenu(pr.id, () =>
                    setRowOverlay({ type: "delete", id: pr.id }),
                  )
                }
              >
                <Trash2 className="size-4" aria-hidden="true" />
                ลบ
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      ),
    },
  ];
  if (loading) return <p role="status">กำลังโหลดใบขอซื้อ…</p>;
  if (loadError)
    return (
      <div>
        <p role="alert">{loadError}</p>
        <Button onClick={retry}>ลองอีกครั้ง</Button>
      </div>
    );
  return (
    <div className="factory-itech-theme min-w-0 space-y-5">
      <Card className="gap-0 overflow-hidden rounded-2xl border bg-surface py-0 shadow-sm">
        <CardHeader className="gap-2 border-b px-5 py-4">
          <CardTitle className="flex items-center gap-3 text-lg font-semibold">
            <span className="rounded-full bg-muted p-2">
              <ClipboardList className="size-4" aria-hidden="true" />
            </span>
            ติดตามใบขอซื้อ
          </CardTitle>
          <CardDescription>
            ติดตามสถานะเอกสาร PR และเตรียมข้อมูลสำหรับการสร้างใบสั่งซื้อ
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4 p-5">
          <form
            aria-label="ตัวกรอง PR"
            className="flex flex-wrap items-center gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              if (!invalidRange) {
                setFilters({ ...draft });
                setPage(1);
                setSelected([]);
              }
            }}
          >
            <div className="flex min-w-[min(100%,260px)] flex-1 items-stretch overflow-hidden rounded-xl border bg-surface focus-within:ring-2 focus-within:ring-ring">
              <Label htmlFor="pr-search" className="sr-only">
                ค้นหา PR
              </Label>
              <Input
                id="pr-search"
                placeholder="เลขที่ PR / ผู้ขอซื้อ / คลัง [Enter]"
                value={draft.search}
                onChange={(event) => update("search", event.target.value)}
                className="h-11 min-w-0 flex-1 rounded-none border-0 bg-transparent shadow-none focus-visible:ring-0"
              />
              <Button
                type="submit"
                className="factory-itech-button-primary h-11 w-12 shrink-0 rounded-none"
                disabled={invalidRange}
                aria-label="ค้นหา"
                title="ค้นหา"
              >
                <Search aria-hidden="true" />
              </Button>
            </div>
            <div className="flex h-11 items-center gap-2 rounded-xl border bg-surface px-3 text-sm">
              <Label
                htmlFor="pr-page-size"
                className="text-xs text-muted-foreground"
              >
                แสดง
              </Label>
              <Select
                value={pageSize}
                onValueChange={(value) => {
                  setPageSize(value);
                  setPage(1);
                }}
              >
                <SelectTrigger
                  id="pr-page-size"
                  className="h-9 w-20 border-0 shadow-none"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {["5", "10", "20", "25", "50", "100"].map((value) => (
                    <SelectItem key={value} value={value}>
                      {value}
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
                setDraft(emptyFilters);
                setFilters(emptyFilters);
                setPage(1);
                setSelected([]);
              }}
            >
              <RotateCcw aria-hidden="true" />
              รีเซ็ต
            </Button>
          </form>
          {invalidRange && (
            <p role="alert" className="text-sm text-danger">
              วันที่สิ้นสุดต้องไม่น้อยกว่าวันเริ่มต้น
            </p>
          )}
          <Tabs
            value={filters.status}
            onValueChange={(value) => {
              setDraft((current) => ({ ...current, status: value }));
              setFilters((current) => ({ ...current, status: value }));
              setPage(1);
              setSelected([]);
            }}
          >
            <TabsList
              aria-label="สถานะใบขอซื้อ"
              className="factory-purchasing-tabs h-auto w-full flex-wrap justify-start gap-2 border-0 bg-transparent p-0"
            >
              {statusTabs.map((tab) => (
                <TabsTrigger
                  key={tab.value}
                  value={tab.value}
                  className="group h-10 flex-none gap-2 rounded-full border bg-muted/60 px-4 text-sm text-muted-foreground shadow-none data-[state=active]:border-primary data-[state=active]:bg-primary data-[state=active]:text-primary-foreground"
                >
                  {tab.label}
                  <span className="rounded-full bg-background/80 px-2 py-0.5 text-xs tabular-nums group-data-[state=active]:bg-white/20 group-data-[state=active]:text-primary-foreground">
                    {
                      records.filter(
                        (row) =>
                          tab.value === "all" ||
                          normalizeDisplayStatus(row.status) === tab.value,
                      ).length
                    }
                  </span>
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        </CardContent>
      </Card>
      <Card className="gap-0 rounded-2xl border py-0 shadow-sm">
        <CardContent className="space-y-3 px-5 py-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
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
                onClick={() => setDocument({ mode: "new" })}
              >
                สร้างเอกสาร
              </Button>
            </div>
          </div>
          {selectedRows.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 border-t pt-3">
              <p className="text-xs text-muted-foreground">
                {selectedRows.length
                  ? `เลือก ${selectedRows.length} ใบแล้ว`
                  : "ติ๊กช่องหน้าเอกสารเพื่อพิมพ์หรือดำเนินการหลายใบ"}{" "}
                · พบ {filtered.length} ใบ
              </p>
              {selectedRows.length > 0 && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setSelected([])}
                >
                  ล้างการเลือก
                </Button>
              )}
              {selectedRows.length > 0 &&
                (
                  [
                    ["submit", "ส่งอนุมัติ"],
                    ["approve", "อนุมัติ"],
                    ["reject", "ไม่อนุมัติ"],
                    ["cancel", "ยกเลิก"],
                  ] as const
                )
                  .filter(
                    ([action]) =>
                      canApprove || !["approve", "reject"].includes(action),
                  )
                  .map(([action, label]) => (
                    <PRCommand
                      key={action}
                      title={`${label}หลายใบ`}
                      description={`ตรวจทุกใบก่อนเปลี่ยนข้อมูล หากมีใบใดทำไม่ได้จะไม่เปลี่ยนทั้งชุด · เลือก ${selectedRows.length} ใบ`}
                      requiresReason={
                        action === "reject" || action === "cancel"
                      }
                      trigger={
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={!selectedRows.length}
                        >
                          {label}ที่เลือก
                        </Button>
                      }
                      onConfirm={(reason) => runBatch(action, reason)}
                    />
                  ))}
            </div>
          )}
          <p
            role="status"
            className={message ? "text-sm text-muted-foreground" : "sr-only"}
          >
            {message}
          </p>
        </CardContent>
      </Card>
      <div className="min-w-0 [&_.factory-table]:rounded-[28px] [&_.factory-table]:shadow-sm **:data-[slot=table-container]:max-h-[min(65vh,660px)] **:data-[slot=table-container]:overflow-auto **:data-[slot=table-header]:sticky **:data-[slot=table-header]:top-0 **:data-[slot=table-header]:z-10 **:data-[slot=table-cell]:py-5">
        <FactoryDataTable
          variant="history"
          columns={columns}
          rows={visible}
          rowKey={(pr) => pr.id}
          minWidth={1600}
          pagination={
            <Pagination
              variant="history"
              page={currentPage}
              pageSize={Number(pageSize)}
              total={filtered.length}
              onChange={setPage}
            />
          }
        />
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Popover>
          <PopoverTrigger asChild>
            <Button type="button" variant="outline">
              <CalendarDays aria-hidden="true" />
              ช่วงวันที่
              {draft.from || draft.to ? " · ตั้งค่าแล้ว" : ""}
            </Button>
          </PopoverTrigger>
          <PopoverContent
            align="end"
            className="max-w-[calc(100vw-2rem)] space-y-3"
          >
            <div className="grid gap-2">
              <Label htmlFor="pr-from">วันที่เริ่มต้น</Label>
              <ThaiDateInput
                id="pr-from"
                type="date"
                value={draft.from}
                max={draft.to || undefined}
                onValueChange={(nanDateValue) => update("from", nanDateValue)}
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="pr-to">วันที่สิ้นสุด</Label>
              <ThaiDateInput
                id="pr-to"
                type="date"
                value={draft.to}
                min={draft.from || undefined}
                onValueChange={(nanDateValue) => update("to", nanDateValue)}
              />
            </div>
            {invalidRange && (
              <p role="alert" className="text-sm text-danger">
                วันที่สิ้นสุดต้องไม่น้อยกว่าวันเริ่มต้น
              </p>
            )}
            <Button
              type="button"
              className="w-full"
              disabled={invalidRange}
              onClick={() => {
                setFilters({ ...draft });
                setPage(1);
                setSelected([]);
              }}
            >
              ใช้ตัวกรอง
            </Button>
          </PopoverContent>
        </Popover>
        <PRPreview
          records={selectedRows.length ? selectedRows : filtered}
          mode="print"
        />
        <PRPreview
          records={selectedRows.length ? selectedRows : filtered}
          mode="excel"
        />
      </div>
      {rowOverlay?.type === "workflow" &&
        (() => {
          const pr = records.find((row) => row.id === rowOverlay.id);
          const action = rowOverlay.action;
          return pr ? (
            <PRCommand
              key={`workflow-${pr.id}-${action}`}
              open
              onOpenChange={closeRowOverlay}
              title={`${actionLabel[action]} PR`}
              description={
                action === "cancel" && pr.purchaseOrders.length
                  ? "ยกเลิกยอดค้างซื้อของ PR โดยเก็บใบสั่งซื้อเดิมไว้"
                  : action === "approve" || action === "reject"
                    ? `ผู้อนุมัติที่กำหนด: ${pr.approver}`
                    : "ตรวจสอบข้อมูลก่อนยืนยัน"
              }
              requiresReason={action === "reject" || action === "cancel"}
              onConfirm={(reason) => act(pr.id, action, reason)}
            />
          ) : null;
        })()}
      {rowOverlay?.type === "delete" && (
        <PRCommand
          key={`delete-${rowOverlay.id}`}
          open
          onOpenChange={closeRowOverlay}
          title="ลบฉบับร่าง PR"
          description="นำฉบับร่างออกจากรายการและเก็บประวัติการลบ"
          onConfirm={() => remove(rowOverlay.id)}
        />
      )}
      {rowOverlay?.type === "create-po" &&
        (() => {
          const pr = records.find((row) => row.id === rowOverlay.id);
          return pr ? (
            <PRCreatePO
              key={`create-po-${pr.id}-${pr.revision}`}
              pr={pr}
              open
              onOpenChange={closeRowOverlay}
              trigger={null}
            />
          ) : null;
        })()}
      {rowOverlay?.type === "print" &&
        (() => {
          const pr = records.find((row) => row.id === rowOverlay.id);
          return pr ? (
            <PRPrintPreview
              key={`print-${pr.id}-${pr.revision}`}
              records={[pr]}
              open
              onOpenChange={closeRowOverlay}
              trigger={null}
            />
          ) : null;
        })()}
      <Dialog
        open={document !== null}
        onOpenChange={(open) => {
          if (!open) {
            setDocument(null);
            restoreMenuFocus();
          }
        }}
      >
        <DialogContent className="factory-itech-theme flex max-h-[94dvh] min-h-0 w-[min(96vw,1500px)] max-w-none flex-col overflow-hidden rounded-2xl sm:max-w-none *:data-[slot=dialog-close]:top-9 *:data-[slot=dialog-close]:right-9 *:data-[slot=dialog-close]:text-primary-foreground">
          <DialogHeader className={purchasingDialogHeaderClass}>
            <DialogTitle>
              {document?.mode === "new"
                ? "สร้างใบขอซื้อ"
                : document?.mode === "edit"
                  ? `แก้ไข ${dialogPR?.number ?? "ใบขอซื้อ"}`
                  : "รายละเอียดใบขอซื้อ"}
            </DialogTitle>
            <DialogDescription>
              {document?.mode === "new"
                ? "กรอกข้อมูลใบขอซื้อใหม่"
                : document?.mode === "edit"
                  ? `แก้ไขข้อมูลเอกสาร · Rev. ${dialogPR?.revision ?? "—"}`
                  : "ดูข้อมูลและประวัติเอกสาร"}
            </DialogDescription>
            {document?.mode === "edit" &&
              dialogPR &&
              (() => {
                const displayStatus = normalizeDisplayStatus(dialogPR.status);
                return (
                  <div className="pt-1">
                    <StatusBadge tone={statusTone[displayStatus]}>
                      {displayStatusLabel[displayStatus]}
                    </StatusBadge>
                  </div>
                );
              })()}
          </DialogHeader>
          {document?.mode === "new" ? (
            <PREditor
              key="new"
              onSaved={(id) => setDocument({ mode: "view", id })}
              onCancel={() => setDocument(null)}
            />
          ) : document?.mode === "edit" ? (
            (() => {
              const pr = records.find((row) => row.id === document.id);
              return pr ? (
                <PREditor
                  key={`edit-${pr.id}`}
                  original={pr}
                  onSaved={(id) => setDocument({ mode: "view", id })}
                  onCancel={() => setDocument({ mode: "view", id: pr.id })}
                />
              ) : (
                <p role="alert">ไม่พบ PR</p>
              );
            })()
          ) : document?.mode === "view" ? (
            <div className="min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto pr-1">
              <PRDetail
                key={`view-${document.id}`}
                id={document.id}
                variant="dialog"
                onEdit={(id) => setDocument({ mode: "edit", id })}
                onClose={() => setDocument(null)}
              />
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
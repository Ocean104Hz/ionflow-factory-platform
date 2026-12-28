"use client";
import { businessFetch } from "@/src/lib/factory-path";

import { useEffect, useRef, useState } from "react";
import { FileSpreadsheet, Loader2, Plus, RefreshCw, Trash2 } from "lucide-react";

import { PageHeader } from "@/src/components/factory/patterns";
import { Button } from "@/src/components/ui/button";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/src/components/ui/alert-dialog";

import { StockRawMaterialCodesFilters } from "./stock_raw_material_codes_filters";
import { StockRawMaterialCodesTable } from "./stock_raw_material_codes_table";
import { StockRawMaterialCodesForm } from "./stock_raw_material_codes_form";
import { StockRawMaterialCodesImportDialog } from "./import/stock_raw_material_codes_import_dialog";

import {
  isStockRawMaterialCode,
  type StockRawMaterialCode,
} from "./stock_raw_material_codes_domain";

/* ---------------- Constants ---------------- */

const STOCK_API = "/api/stock/raw-material-codes";
const CSRF_COOKIE = "ionflow_factory_csrf";

const PAGE_SIZE = 25;

const COPY = {
  title: "ทะเบียนรหัสวัตถุดิบ RM",
  description: "จัดการข้อมูลทะเบียนรหัสวัตถุดิบกลางสำหรับระบบ Stock",

  total: "วัตถุดิบทั้งหมด",
  active: "เปิดใช้งาน",
  inactive: "ปิดใช้งาน",

  allCategories: "ทุกกลุ่ม",

  refresh: "โหลดข้อมูลใหม่",
  create: "เพิ่มวัตถุดิบ",
  importExcel: "นำเข้า Excel",

  empty: "ยังไม่มีข้อมูลทะเบียนรหัสวัตถุดิบ",
  notFound: "ไม่พบรายการที่ตรงกับการค้นหา",

  loadFailed: "ไม่สามารถโหลดทะเบียนรหัสวัตถุดิบได้",
  invalidResponse: "รูปแบบข้อมูลจาก API ไม่ถูกต้อง",
  deleteFailed: "ไม่สามารถลบข้อมูลวัตถุดิบได้",
  deleteUncertain:
    "ไม่สามารถยืนยันผลการลบได้ กรุณาโหลดข้อมูลล่าสุดก่อนดำเนินการอีกครั้ง",
  csrfMissing: "กรุณาเข้าสู่ระบบใหม่ ไม่พบ CSRF Token",

  previous: "ก่อนหน้า",
  next: "ถัดไป",
} as const;

/* ---------------- Types ---------------- */

type LoadResult =
  | {
      requestId: number;
      kind: "success";
      materials: StockRawMaterialCode[];
    }
  | {
      requestId: number;
      kind: "error";
      message: string;
    };

type DialogState =
  | { mode: "CREATE" }
  | { mode: "EDIT"; material: StockRawMaterialCode }
  | { mode: "DELETE"; material: StockRawMaterialCode }
  | { mode: "IMPORT" }
  | null;

/* ---------------- API helpers ---------------- */

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function readMaterials(
  signal: AbortSignal,
): Promise<StockRawMaterialCode[]> {
  const response = await businessFetch(`${STOCK_API}?action=list`, {
    method: "GET",
    credentials: "same-origin",
    cache: "no-store",
    signal,
  });

  const payload: unknown = await response.json().catch(() => null);

  if (!response.ok || !isRecord(payload) || payload.ok !== true) {
    const message =
      isRecord(payload) && typeof payload.message === "string"
        ? payload.message
        : COPY.loadFailed;

    throw new Error(message);
  }

  const materials = payload.materials;

  if (
    !Array.isArray(materials) ||
    !materials.every(isStockRawMaterialCode) ||
    payload.total !== materials.length
  ) {
    throw new Error(COPY.invalidResponse);
  }

  const codes = new Set(materials.map((material) => material.code));

  if (codes.size !== materials.length) {
    throw new Error(COPY.invalidResponse);
  }

  return materials;
}

function getCsrfToken(): string {
  try {
    const cookie = document.cookie
      .split(";")
      .map((entry) => entry.trim())
      .find((entry) => entry.startsWith(`${CSRF_COOKIE}=`));

    const token = cookie
      ? decodeURIComponent(cookie.slice(CSRF_COOKIE.length + 1))
      : "";

    if (/^[A-Za-z0-9_-]{43}$/.test(token)) {
      return token;
    }
  } catch {
    // Never send a write request without a valid CSRF token.
  }

  throw new Error(COPY.csrfMissing);
}

async function requestDelete(material: StockRawMaterialCode): Promise<void> {
  const csrfToken = getCsrfToken();

  let response: Response;

  try {
    response = await businessFetch(STOCK_API, {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      headers: {
        "Content-Type": "application/json",
        "x-csrf-token": csrfToken,
      },
      body: JSON.stringify({
        action: "delete",
        code: material.code,
        expected_updated_at: material.updated_at,
      }),
    });
  } catch {
    // A lost response does not prove that a delete was rolled back.
    throw new Error(COPY.deleteUncertain);
  }

  const payload: unknown = await response.json().catch(() => null);

  if (!response.ok) {
    const message =
      isRecord(payload) &&
      typeof payload.message === "string" &&
      payload.message.trim() !== ""
        ? payload.message
        : COPY.deleteFailed;

    if (response.status >= 500) {
      throw new Error(`${message} ${COPY.deleteUncertain}`);
    }

    throw new Error(message);
  }

  if (
    !isRecord(payload) ||
    payload.ok !== true ||
    payload.action !== "delete" ||
    payload.code !== material.code
  ) {
    throw new Error(COPY.deleteUncertain);
  }
}

/* ---------------- Display helpers ---------------- */

function formatCount(value: number): string {
  return new Intl.NumberFormat("th-TH").format(value);
}

function categoryFilterValue(code: string): string {
  return `category:${code}`;
}

function buildCategoryOptions(materials: readonly StockRawMaterialCode[]): {
  value: string;
  label: string;
}[] {
  const categories = new Map<string, string>();

  for (const material of materials) {
    if (!categories.has(material.category_code)) {
      categories.set(material.category_code, material.category_name);
    }
  }

  return [
    {
      value: "ALL",
      label: COPY.allCategories,
    },

    ...Array.from(categories.entries())
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([code, name]) => ({
        value: categoryFilterValue(code),
        label: `${code} - ${name}`,
      })),
  ];
}



function StockRawMaterialCodeDeleteDialog({
  material,
  onDeleted,
  onCancel,
}: {
  material: StockRawMaterialCode;
  onDeleted: (material: StockRawMaterialCode) => void;
  onCancel: (reloadRequired?: boolean) => void;
}) {
  const pendingRef = useRef(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  function handleCancel() {
    if (pendingRef.current) {
      return;
    }

    onCancel(error !== "");
  }

  async function handleDelete() {
    if (pendingRef.current || error !== "") {
      return;
    }

    pendingRef.current = true;
    setPending(true);

    try {
      await requestDelete(material);
    } catch (error) {
      setError(error instanceof Error ? error.message : COPY.deleteUncertain);
      return;
    } finally {
      pendingRef.current = false;
      setPending(false);
    }

    onDeleted(material);
  }

  return (
    <AlertDialog
      open
      onOpenChange={(open) => {
        if (!open) {
          handleCancel();
        }
      }}
    >
      <AlertDialogContent
        className="factory-itech-theme factory-stock-material-theme"
        onEscapeKeyDown={(event) => {
          if (pendingRef.current) {
            event.preventDefault();
          }
        }}
      >
        <AlertDialogHeader>
          <AlertDialogTitle className="flex items-center gap-2">
            <Trash2 aria-hidden="true" className="size-5 text-destructive" />
            ยืนยันการลบวัตถุดิบ
          </AlertDialogTitle>
          <AlertDialogDescription>
            รายการนี้จะถูกลบออกจากทะเบียนวัตถุดิบถาวร
            และไม่สามารถย้อนกลับการลบผ่านหน้านี้ได้
          </AlertDialogDescription>
        </AlertDialogHeader>

        <div className="space-y-1 rounded-lg border border-border bg-muted/30 p-4">
          <p className="text-xs text-muted-foreground">รหัสวัตถุดิบ</p>
          <p className="font-semibold wrap-break-word">{material.code}</p>
          <p className="text-sm wrap-break-word">{material.name}</p>
          <p className="text-xs text-muted-foreground wrap-break-word">
            {material.category_code} - {material.category_name}
          </p>
        </div>

        {error && (
          <div
            role="alert"
            className="space-y-1 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"
          >
            <p>{error}</p>
            <p className="text-xs">
              กรุณาปิดหน้าต่างและโหลดข้อมูลล่าสุดก่อนดำเนินการอีกครั้ง
            </p>
          </div>
        )}

        <AlertDialogFooter>
          <AlertDialogCancel type="button" disabled={pending}>
            {error ? "ปิดและโหลดข้อมูลใหม่" : "ยกเลิก"}
          </AlertDialogCancel>
          <Button
            type="button"
            variant="destructive"
            disabled={pending || error !== ""}
            onClick={() => void handleDelete()}
          >
            {pending ? (
              <Loader2 aria-hidden="true" className="size-4 animate-spin" />
            ) : (
              <Trash2 aria-hidden="true" className="size-4" />
            )}
            {pending ? "กำลังลบข้อมูล..." : "ยืนยันการลบ"}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/* ---------------- Workspace ---------------- */

export function StockRawMaterialCodesWorkspace() {
  const [requestId, setRequestId] = useState(0);

  const [result, setResult] = useState<LoadResult | null>(null);

  const [search, setSearch] = useState("");

  const [category, setCategory] = useState("ALL");

  const [status, setStatus] = useState("ALL");

  const [page, setPage] = useState(1);

  const [dialog, setDialog] = useState<DialogState>(null);

  const [notice, setNotice] = useState("");

  /* ---------------- Load data ---------------- */

  useEffect(() => {
    const controller = new AbortController();

    async function load() {
      try {
        const materials = await readMaterials(controller.signal);

        if (controller.signal.aborted) {
          return;
        }

        setResult({
          requestId,
          kind: "success",
          materials,
        });
      } catch (error) {
        if (controller.signal.aborted) {
          return;
        }

        setResult({
          requestId,
          kind: "error",
          message: error instanceof Error ? error.message : COPY.loadFailed,
        });
      }
    }

    void load();

    return () => {
      controller.abort();
    };
  }, [requestId]);

  const current = result?.requestId === requestId ? result : null;

  const loading = current === null;

  const ready = current?.kind === "success";

  const error = current?.kind === "error" ? current.message : "";

  const materials = current?.kind === "success" ? current.materials : [];

  /* ---------------- Summary ---------------- */

  const totalCount = materials.length;

  const activeCount = materials.filter((material) => material.is_active).length;

  const inactiveCount = totalCount - activeCount;

  const summaryCards = [
    {
      label: COPY.total,
      value: totalCount,
      className: "text-foreground",
    },
    {
      label: COPY.active,
      value: activeCount,
      className: "text-success",
    },
    {
      label: COPY.inactive,
      value: inactiveCount,
      className: "text-muted-foreground",
    },
  ];

  /* ---------------- Filters ---------------- */

  const categoryOptions = buildCategoryOptions(materials);

  const effectiveCategory = categoryOptions.some(
    (option) => option.value === category,
  )
    ? category
    : "ALL";

  const query = search.trim().toLowerCase();

  const filteredMaterials = materials.filter((material) => {
    const matchesSearch =
      query === "" ||
      [
        material.code,
        material.name,
        material.category_code,
        material.category_name,
      ].some((value) => value.toLowerCase().includes(query));

    const matchesCategory =
      effectiveCategory === "ALL" ||
      categoryFilterValue(material.category_code) === effectiveCategory;

    const matchesStatus =
      status === "ALL" ||
      (status === "ACTIVE" && material.is_active) ||
      (status === "INACTIVE" && !material.is_active);

    return matchesSearch && matchesCategory && matchesStatus;
  });

  /* ---------------- Pagination ---------------- */

  const totalPages = Math.max(
    1,
    Math.ceil(filteredMaterials.length / PAGE_SIZE),
  );

  const currentPage = Math.min(page, totalPages);

  const startIndex = (currentPage - 1) * PAGE_SIZE;

  const visibleMaterials = filteredMaterials.slice(
    startIndex,
    startIndex + PAGE_SIZE,
  );

  const firstVisible = visibleMaterials.length === 0 ? 0 : startIndex + 1;

  const lastVisible = startIndex + visibleMaterials.length;

  /* ---------------- Actions ---------------- */

  function refresh() {
    setPage(1);

    setRequestId((previous) => previous + 1);
  }

  function resetFilters() {
    setSearch("");
    setCategory("ALL");
    setStatus("ALL");
    setPage(1);
  }

  function openCreateForm() {
    if (!ready || dialog !== null) return;
    setNotice("");
    setDialog({ mode: "CREATE" });
  }

  function openEditForm(material: StockRawMaterialCode) {
    if (!ready || dialog !== null) return;
    setNotice("");
    setDialog({ mode: "EDIT", material });
  }

  function openDeleteDialog(material: StockRawMaterialCode) {
    if (!ready || dialog !== null) return;
    setNotice("");
    setDialog({ mode: "DELETE", material });
  }

  function openImportDialog() {
    if (!ready || dialog !== null) return;
    setNotice("");
    setDialog({ mode: "IMPORT" });
  }

  function closeDialog(reloadRequired = false) {
    setDialog(null);
    if (reloadRequired) {
      refresh();
    }
  }

  function handleMaterialSaved(material: StockRawMaterialCode) {
    const action = dialog?.mode === "CREATE" ? "เพิ่ม" : "แก้ไข";
    setNotice(`${action}ข้อมูลวัตถุดิบ ${material.code} สำเร็จ`);
    setDialog(null);
    refresh();
  }

  function handleMaterialDeleted(material: StockRawMaterialCode) {
    setNotice(`ลบข้อมูลวัตถุดิบ ${material.code} สำเร็จ`);
    setDialog(null);
    refresh();
  }

  /* ---------------- Render ---------------- */

  return (
    <div className="min-w-0 space-y-6 factory-itech-theme factory-stock-material-theme">
      <PageHeader
        title={COPY.title}
        description={COPY.description}
        actions={
          <>
            <Button
              type="button"
              variant="outline"
              disabled={loading || dialog !== null}
              onClick={() => {
                setNotice("");
                refresh();
              }}
            >
              <RefreshCw
                aria-hidden="true"
                className={loading ? "size-4 animate-spin" : "size-4"}
              />
              {COPY.refresh}
            </Button>

            <Button
              type="button"
              variant="outline"
              disabled={!ready || dialog !== null}
              onClick={openImportDialog}
            >
              <FileSpreadsheet aria-hidden="true" className="size-4" />
              {COPY.importExcel}
            </Button>

            <Button
              type="button"
              disabled={!ready || dialog !== null}
              onClick={openCreateForm}
            >
              <Plus aria-hidden="true" className="size-4" />
              {COPY.create}
            </Button>
          </>
        }
      />

      {notice && (
        <div
          role="status"
          className="rounded-lg border border-success/30 bg-success/5 p-4 text-sm text-success"
        >
          {notice}
        </div>
      )}

      {/* Summary */}

      <div className="grid gap-3 sm:grid-cols-3">
        {summaryCards.map((card) => (
          <div
            key={card.label}
            className="rounded-xl border border-border bg-card p-4"
          >
            <p className="text-sm text-muted-foreground">{card.label}</p>

            <p
              className={`mt-2 text-3xl font-semibold tabular-nums ${card.className}`}
            >
              {ready ? formatCount(card.value) : "-"}
            </p>

            <p className="mt-1 text-xs text-muted-foreground">รายการ</p>
          </div>
        ))}
      </div>

      {/* Error */}

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive"
        >
          {error}
        </div>
      )}

      {/* Material register */}

      <section
        aria-busy={loading}
        className="min-w-0 overflow-hidden rounded-xl border border-border bg-card factory-table"
        data-variant="history"
      >
        <div className="space-y-1 p-4 sm:p-5">
          <h2 className="font-semibold">รายการรหัสวัตถุดิบ</h2>

          <p className="text-sm text-muted-foreground">
            ข้อมูลอ้างอิงกลางสำหรับค้นหารหัส ชื่อ และกลุ่มวัตถุดิบ
          </p>
        </div>

        {/* Filters */}

        <StockRawMaterialCodesFilters
          search={search}
          category={effectiveCategory}
          status={status}
          categoryOptions={categoryOptions}
          disabled={!ready || dialog !== null}
          onSearchChange={(value) => {
            setSearch(value);
            setPage(1);
          }}
          onCategoryChange={(value) => {
            setCategory(value);
            setPage(1);
          }}
          onStatusChange={(value) => {
            setStatus(value);
            setPage(1);
          }}
          onReset={resetFilters}
        />

        {/* Table */}

        <StockRawMaterialCodesTable
          rows={visibleMaterials}
          startIndex={startIndex}
          loading={loading}
          disabled={!ready || dialog !== null}
          emptyMessage={
            error
              ? COPY.loadFailed
              : totalCount === 0
                ? COPY.empty
                : COPY.notFound
          }
          onEdit={openEditForm}
          onDelete={openDeleteDialog}
        />

        {/* Pagination */}

        <div className="flex flex-col gap-3 border-t border-border p-4 sm:flex-row sm:items-center sm:justify-between">
          <p
            aria-live="polite"
            className="text-xs text-muted-foreground tabular-nums"
          >
            {ready
              ? `แสดง ${formatCount(firstVisible)} - ${formatCount(lastVisible)} จาก ${formatCount(filteredMaterials.length)} รายการ`
              : "-"}
          </p>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!ready || dialog !== null || currentPage <= 1}
              onClick={() => setPage(currentPage - 1)}
            >
              {COPY.previous}
            </Button>

            <span className="px-2 text-sm text-muted-foreground tabular-nums">
              หน้า {currentPage} / {totalPages}
            </span>

            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!ready || dialog !== null || currentPage >= totalPages}
              onClick={() => setPage(currentPage + 1)}
            >
              {COPY.next}
            </Button>
          </div>
        </div>
      </section>

      {/* Create / edit form */}

      {dialog && (dialog.mode === "CREATE" || dialog.mode === "EDIT") && (
        <StockRawMaterialCodesForm
          key={
            dialog.mode === "CREATE" ? "create-material" : dialog.material.code
          }
          material={dialog.mode === "EDIT" ? dialog.material : null}
          onSaved={handleMaterialSaved}
          onCancel={closeDialog}
        />
      )}

      {/* Hard delete confirmation */}

      {dialog?.mode === "DELETE" && (
        <StockRawMaterialCodeDeleteDialog
          key={dialog.material.code}
          material={dialog.material}
          onDeleted={handleMaterialDeleted}
          onCancel={closeDialog}
        />
      )}

      {/* Excel import dialog */}

      {dialog?.mode === "IMPORT" && (
        <StockRawMaterialCodesImportDialog
          onCancel={closeDialog}
          onImported={(result) => {
            setDialog(null);
            setNotice(
              `นำเข้าสำเร็จ ${formatCount(result.total)} รายการ · เพิ่มใหม่ ${formatCount(result.inserted)} · อัปเดต ${formatCount(result.updated)} · ไม่เปลี่ยนแปลง ${formatCount(result.unchanged)}`,
            );
            refresh();
          }}
        />
      )}
    </div>
  );
}

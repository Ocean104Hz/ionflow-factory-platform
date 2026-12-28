"use client";

import { businessFetch } from "@/src/lib/factory-path";
import { useEffect, useMemo, useState } from "react";
import { RefreshCw, Search } from "lucide-react";
import { Button } from "@/src/components/ui/button";
import { Checkbox } from "@/src/components/ui/checkbox";
import { Input } from "@/src/components/ui/input";
import { Label } from "@/src/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/src/components/ui/dialog";
import type { PackingStockProductOption } from "./packing-summary-domain";

const THAI_MONTHS = [
  "มกราคม",
  "กุมภาพันธ์",
  "มีนาคม",
  "เมษายน",
  "พฤษภาคม",
  "มิถุนายน",
  "กรกฎาคม",
  "สิงหาคม",
  "กันยายน",
  "ตุลาคม",
  "พฤศจิกายน",
  "ธันวาคม",
] as const;

const THAI_SHORT_MONTHS = [
  "ม.ค.",
  "ก.พ.",
  "มี.ค.",
  "เม.ย.",
  "พ.ค.",
  "มิ.ย.",
  "ก.ค.",
  "ส.ค.",
  "ก.ย.",
  "ต.ค.",
  "พ.ย.",
  "ธ.ค.",
] as const;

function formatPeriodShort(period: { year_be: number; month: number }): string {
  const monthLabel = THAI_SHORT_MONTHS[period.month - 1] ?? "";
  return `${monthLabel} ${period.year_be}`.trim();
}

function formatPeriodFull(period: { year_be: number; month: number }): string {
  const monthLabel = THAI_MONTHS[period.month - 1] ?? "";
  return `${monthLabel} ${period.year_be}`.trim();
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const keyOf = (product: PackingStockProductOption) =>
  `${product.periodDate}:${product.itemId}`;

type Props = {
  /** คงไว้แบบ optional เพื่อให้ไฟล์ที่เรียกส่งค่าเดิมได้โดยไม่ติด type error */
  documentDate?: string;
  selectedItemId?: string | null;
  selectedProductName?: string;
  /** Products in the order they were ticked. */
  onConfirm: (products: PackingStockProductOption[]) => void;
  onClose: () => void;
};

export function PackingSummaryStockProductModal({
  selectedItemId,
  selectedProductName = "",
  onConfirm,
  onClose,
}: Props) {
  const [search, setSearch] = useState("");
  const [reloadCount, setReloadCount] = useState(0);
  const [selectedKeys, setSelectedKeys] = useState<readonly string[]>([]);

  const requestKey = String(reloadCount);
  const [result, setResult] = useState<{
    key: string;
    rows: PackingStockProductOption[];
    error: string;
  }>({ key: "", rows: [], error: "" });

  const loading = result.key !== requestKey;
  const rows = useMemo(
    () => (result.key === requestKey ? result.rows : []),
    [requestKey, result.key, result.rows],
  );
  const loadError = result.key === requestKey ? result.error : "";

  useEffect(() => {
    const controller = new AbortController();

    async function load() {
      try {
        const response = await businessFetch(
          "/api/packaging-documents?kind=packing_summary_stock_products",
          { cache: "no-store", signal: controller.signal },
        );

        const contentType = response.headers.get("content-type") ?? "";
        if (!contentType.includes("application/json")) {
          throw new Error(
            `โหลดข้อมูลไม่ได้ (HTTP ${response.status}) กรุณาตรวจสอบ /api/packaging-documents`,
          );
        }

        const payload: unknown = await response.json();

        if (
          !response.ok ||
          !isObject(payload) ||
          payload.ok !== true ||
          !isObject(payload.data) ||
          !Array.isArray(payload.data.rows)
        ) {
          throw new Error(
            isObject(payload) && typeof payload.message === "string"
              ? payload.message
              : "โหลดรายการสินค้าสต็อกไม่สำเร็จ",
          );
        }

        if (!controller.signal.aborted) {
          setResult({
            key: requestKey,
            rows: payload.data.rows as PackingStockProductOption[],
            error: "",
          });
        }
      } catch (issue: unknown) {
        if (controller.signal.aborted) return;
        setResult({
          key: requestKey,
          rows: [],
          error:
            issue instanceof Error
              ? issue.message
              : "โหลดรายการสินค้าสต็อกไม่สำเร็จ",
        });
      }
    }

    void load();
    return () => controller.abort();
  }, [requestKey]);

  const filtered = useMemo(() => {
    const keyword = search.trim().toLowerCase();
    if (!keyword) return rows;
    return rows.filter((row) =>
      [
        row.code ?? "",
        row.name,
        row.group ?? "",
        row.unit ?? "",
        row.remark,
        formatPeriodShort(row.period),
        formatPeriodFull(row.period),
      ].some((value) => value.toLowerCase().includes(keyword)),
    );
  }, [rows, search]);

  const selectedProducts = selectedKeys.flatMap(
    (key) => rows.find((row) => keyOf(row) === key) ?? [],
  );

  function toggle(key: string) {
    setSelectedKeys((current) =>
      current.includes(key)
        ? current.filter((entry) => entry !== key)
        : [...current, key],
    );
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="factory-itech-theme flex max-h-[85dvh] flex-col sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle>เลือกสินค้าจากสต๊อกสินค้า</DialogTitle>
          <DialogDescription>
            ค้นหาจากรายการสินค้าทั้งหมดทุกงวด
            ติ๊กเลือกได้หลายรายการ เพื่อเติมชื่อและหน่วยนับลงใบแจ้งสั่งแพ็ค
            (กรอกขนาดและหน่วยของขนาดเอง และไม่ตัดยอดสต็อก)
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-3 md:grid-cols-[1fr_auto] md:items-end">
          <div className="space-y-1.5">
            <Label htmlFor="stock-picker-search">ค้นหาสินค้า</Label>
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                id="stock-picker-search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="ค้นหาจากรหัส / ชื่อสินค้า / กลุ่ม / หน่วย / งวดเดือนปี"
                className="pl-9"
              />
            </div>
          </div>

          <Button
            type="button"
            variant="outline"
            disabled={loading}
            onClick={() => setReloadCount((count) => count + 1)}
          >
            <RefreshCw className={`size-4 ${loading ? "animate-spin" : ""}`} />
            โหลดใหม่
          </Button>
        </div>

        <div className="min-h-60 flex-1 overflow-auto rounded-md border">
          {loading ? (
            <p className="p-8 text-center text-sm text-muted-foreground">
              กำลังโหลดรายการสินค้า…
            </p>
          ) : loadError ? (
            <div className="space-y-3 p-8 text-center">
              <p role="alert" className="text-sm text-destructive">
                {loadError}
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setReloadCount((count) => count + 1)}
              >
                ลองใหม่
              </Button>
            </div>
          ) : filtered.length === 0 ? (
            <p className="p-8 text-center text-sm text-muted-foreground">
              {rows.length === 0
                ? "ไม่พบรายการสินค้าในสต๊อกสินค้า"
                : "ไม่พบรายการสินค้าที่ตรงกับคำค้นหา"}
            </p>
          ) : (
            <table className="w-full min-w-185 text-sm">
              <thead className="sticky top-0 bg-muted/80 backdrop-blur">
                <tr className="border-b text-left">
                  <th className="px-3 py-2.5 text-center font-medium">เลือก</th>
                  <th className="px-3 py-2.5 font-medium">รหัสสินค้า</th>
                  <th className="px-3 py-2.5 font-medium">ชื่อสินค้า</th>
                  <th className="px-3 py-2.5 font-medium">กลุ่ม</th>
                  <th className="px-3 py-2.5 font-medium">งวด</th>
                  <th className="px-3 py-2.5 text-right font-medium">
                    คงเหลือ
                  </th>
                  <th className="px-3 py-2.5 font-medium">หน่วย</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((product) => {
                  const key = keyOf(product);
                  const checked = selectedKeys.includes(key);
                  const isCurrent =
                    (selectedItemId && selectedItemId === product.itemId) ||
                    (!selectedItemId &&
                      selectedProductName.trim() !== "" &&
                      selectedProductName.trim() === product.name.trim());
                  return (
                    <tr
                      key={key}
                      onClick={() => toggle(key)}
                      className={`cursor-pointer border-b last:border-0 hover:bg-muted/40 ${
                        checked || isCurrent ? "bg-primary/5" : ""
                      }`}
                    >
                      <td className="px-3 py-2 text-center">
                        <Checkbox
                          className="rounded-[4px]"
                          aria-label={`เลือก ${product.code ?? ""} ${product.name}`}
                          checked={checked}
                          onClick={(event) => event.stopPropagation()}
                          onCheckedChange={() => toggle(key)}
                        />
                      </td>
                      <td className="px-3 py-2 tabular-nums">
                        {product.code || "—"}
                      </td>
                      <td className="px-3 py-2">{product.name}</td>
                      <td className="px-3 py-2 text-muted-foreground">
                        {product.group || "—"}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-muted-foreground">
                        {formatPeriodShort(product.period)}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {product.remainingQuantity || "—"}
                      </td>
                      <td className="px-3 py-2">{product.unit || "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          <span>
            แสดง {filtered.length} จาก {rows.length} รายการ (ทั้งหมด)
          </span>
          <div className="flex items-center gap-2">
            <span role="status" className="text-sm">
              เลือกแล้ว {selectedProducts.length} รายการ
            </span>
            <Button type="button" variant="outline" size="sm" onClick={onClose}>
              ปิด
            </Button>
            <Button
              type="button"
              size="sm"
              className="factory-itech-button-primary"
              disabled={selectedProducts.length === 0}
              onClick={() => onConfirm(selectedProducts)}
            >
              เพิ่มรายการที่เลือก
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

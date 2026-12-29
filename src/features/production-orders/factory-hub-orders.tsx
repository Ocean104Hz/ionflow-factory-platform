"use client";

import { useEffect, useRef, useState } from "react";
import { RefreshCw } from "lucide-react";
import { Button } from "@/src/components/ui/button";
import { Card } from "@/src/components/ui/card";
import { Label } from "@/src/components/ui/label";
import { Textarea } from "@/src/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/src/components/ui/dialog";
import {
  FactoryDataTable,
  Pagination,
  StatusBadge,
  defaultFilters,
  type Column,
} from "@/src/components/factory/patterns";
import { readFactoryCsrfToken } from "@/src/components/factory/use-settings-postgres";
import { dateTime, quantity } from "@/src/lib/formatters";
import { todayInBangkok } from "@/src/lib/date/thai-date";
import type { HubSnapshot } from "@/src/server/sales-hub/production";
import { ProductionPurchasingFilter } from "./production-purchasing-filter";
import { matchesProductionPurchasingFilters } from "./production-purchasing-filter-domain";
import { productionOrderExport } from "./production-order-export";

type Order = HubSnapshot["orders"][number];
const delivery = {
  DELIVERED: "ส่งสำเร็จ",
  PENDING: "รอส่ง",
  FAILED: "ส่งไม่สำเร็จ",
};

function actions(order: Order) {
  if (
    order.document === "ยกเลิกแล้ว" ||
    order.cancellation ||
    order.production !== "ยังไม่เริ่มผลิต"
  )
    return [];
  if (order.approval === "โรงงานอนุมัติ")
    return order.material === "วัตถุดิบพร้อม" ? ["กำลังผลิต"] : [];
  if (order.approval !== "รอการอนุมัติจากโรงงาน") return [];
  const options = ["วัตถุดิบพร้อม", "วัตถุดิบไม่พร้อม"].filter(
    (value) => value !== order.material,
  );
  if (order.material === "วัตถุดิบพร้อม") options.push("โรงงานอนุมัติ");
  return [...options, "โรงงานปฏิเสธ"];
}

export function FactoryHubOrders({
  factoryId,
  canChange,
  initialOrder,
}: {
  initialOrder?: string;
  factoryId: string;
  canChange: boolean;
}) {
  const url = `/api/sales-hub/orders?factoryId=${encodeURIComponent(factoryId)}`;
  const [data, setData] = useState<HubSnapshot | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [selected, setSelected] = useState(initialOrder ?? "");
  const [filters, setFilters] = useState({
    ...defaultFilters,
    pickupToday: false,
  });
  const [page, setPage] = useState(1);
  const reload = () => {
    setSelected("");
    setData(null);
    setError("");
    setRefresh((n) => n + 1);
  };
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      const response = await fetch(url, {
        cache: "no-store",
        credentials: "same-origin",
        signal: AbortSignal.any([
          controller.signal,
          AbortSignal.timeout(20000),
        ]),
      });
      const body = await response.json();
      if (
        !response.ok ||
        !body?.ok ||
        !Array.isArray(body.data?.orders) ||
        !body.data.delivery
      )
        throw new Error(
          body?.message || body?.error || "อ่านคำสั่งผลิตไม่สำเร็จ",
        );
      if (!controller.signal.aborted) setData(body.data);
    }
    load().catch((err) => {
      if (!controller.signal.aborted)
        setError(err instanceof Error ? err.message : "โหลดข้อมูลไม่สำเร็จ");
    });
    return () => controller.abort();
  }, [url, refresh]);

  const today = todayInBangkok();
  const rows = (data?.orders ?? []).filter((order) =>
    matchesProductionPurchasingFilters(order, "Sales Hub", filters, today),
  );
  const current = Math.min(
    page,
    Math.max(1, Math.ceil(rows.length / filters.pageSize)),
  );
  const order = data?.orders.find((o) => o.id === selected);
  const columns: Column<Order>[] = [
    {
      key: "number",
      label: "เลขที่คำสั่งผลิต",
      render: (row) => (
        <Button
          variant="link"
          className="h-auto px-0 font-bold"
          onClick={() => setSelected(row.id)}
        >
          {row.number}
        </Button>
      ),
    },
    {
      key: "customer",
      label: "ลูกค้า / บริษัทต้นทาง",
      render: (row) => (
        <div>
          {row.customer}
          <p className="text-xs text-muted-foreground">{row.company}</p>
        </div>
      ),
    },
    {
      key: "material",
      label: "วัตถุดิบ",
      render: (row) => <StatusBadge>{row.material}</StatusBadge>,
    },
    {
      key: "approval",
      label: "การอนุมัติ",
      render: (row) => <StatusBadge>{row.approval}</StatusBadge>,
    },
    {
      key: "production",
      label: "การผลิต",
      render: (row) => <StatusBadge>{row.production}</StatusBadge>,
    },
    {
      key: "delivery",
      label: "ส่งกลับ Hub",
      render: (row) => delivery[data?.delivery?.[row.id] ?? "PENDING"],
    },
    {
      key: "updated",
      label: "อัปเดตล่าสุด",
      render: (row) => dateTime(row.updated),
    },
  ];
  return (
    <div className="min-w-0 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">คำสั่งการผลิตจาก Sales Hub</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            เลือกเลขที่คำสั่งเพื่อดูสินค้าและประวัติ
            {canChange ? " หรือเปลี่ยนสถานะ" : " · สิทธิ์อ่านอย่างเดียว"}
          </p>
        </div>
        <Button
          variant="outline"
          onClick={() => {
            setNotice("");
            reload();
          }}
        >
          <RefreshCw aria-hidden="true" />
          รีเฟรช
        </Button>
      </div>
      {notice && (
        <p role="status" className="text-sm font-medium text-primary">
          {notice}
        </p>
      )}
      {error && (
        <p role="alert" className="text-danger">
          {error}
        </p>
      )}
      <ProductionPurchasingFilter
        onApply={(next) => {
          setPage(1);
          setFilters(next);
        }}
        onPageSizeChange={(pageSize) => {
          setPage(1);
          setFilters((old) => ({ ...old, pageSize }));
        }}
      />
      <Card className="overflow-hidden rounded-2xl py-0">
        <FactoryDataTable
          variant="history"
          selection={{ ...productionOrderExport, allRows: rows, barClassName: "px-4 pt-3" }}
          columns={columns}
          rowKey={(row) => row.id}
          rows={rows.slice(
            (current - 1) * filters.pageSize,
            current * filters.pageSize,
          )}
          state={error ? "error" : data ? "normal" : "loading"}
          retry={reload}
          minWidth={1150}
          pagination={
            <Pagination
              page={current}
              pageSize={filters.pageSize}
              total={rows.length}
              onChange={setPage}
            />
          }
        />
      </Card>
      {order && data && (
        <OrderDetail
          key={`${factoryId}/${order.id}`}
          factoryId={factoryId}
          order={order}
          data={data}
          url={url}
          canChange={canChange}
          close={() => setSelected("")}
          refresh={(message) => {
            setNotice(message);
            reload();
          }}
        />
      )}
    </div>
  );
}

function OrderDetail({
  factoryId,
  order,
  data,
  url,
  canChange,
  close,
  refresh,
}: {
  factoryId: string;
  order: Order;
  data: HubSnapshot;
  url: string;
  canChange: boolean;
  close: () => void;
  refresh: (message: string) => void;
}) {
  const [status, setStatus] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const attempt = useRef<{ body: string; key: string } | null>(null);
  const needsReason =
    status === "วัตถุดิบไม่พร้อม" || status === "โรงงานปฏิเสธ";
  const options = canChange ? actions(order) : [];
  const [failed, setFailed] = useState<{
    eventId: string;
    version: string;
    attempts: number;
    lastStatus: number | null;
    key: string;
  } | null>(null);
  const canRetry = canChange && data.delivery?.[order.id] === "FAILED";
  async function recover() {
    if (busy || !canRetry) return;
    setBusy(true);
    setError("");
    const endpoint = `/api/factories/${encodeURIComponent(factoryId)}/outbox`;
    try {
      if (!failed) {
        const response = await fetch(
          endpoint + "?state=FAILED&orderId=" + encodeURIComponent(order.id),
          {
            cache: "no-store",
            signal: AbortSignal.timeout(15000),
          },
        );
        const result = await response.json();
        const event = result.events?.find(
          (item: { state: string; orderId: string }) =>
            item.orderId === order.id && item.state === "FAILED",
        );
        if (!response.ok || !event?.version || !event.eventId) {
          refresh("ไม่พบรายการที่ส่งซ้ำได้ กรุณาตรวจสอบสถานะและสิทธิ์อีกครั้ง");
          return;
        }
        setFailed({ ...event, key: crypto.randomUUID() });
        return;
      }
      const response = await fetch(endpoint, {
        method: "POST",
        cache: "no-store",
        signal: AbortSignal.timeout(15000),
        headers: {
          "content-type": "application/json",
          "idempotency-key": failed.key,
          "x-csrf-token": await readFactoryCsrfToken(),
        },
        body: JSON.stringify({
          eventId: failed.eventId,
          version: failed.version,
        }),
      });
      if ([401, 403, 409].includes(response.status)) {
        refresh("สถานะหรือสิทธิ์เปลี่ยนไป กรุณาตรวจสอบอีกครั้ง");
        return;
      }
      if (response.status !== 202 || !(await response.json()).ok)
        throw new Error();
      refresh("นำรายการกลับเข้าคิวแล้ว ระบบจะส่งอีกครั้งในรอบถัดไป");
    } catch {
      setError(
        failed
          ? "ยังยืนยันผลไม่ได้ ลองส่งคำขอเดิมอีกครั้งหรือรีเฟรชเพื่อตรวจสอบ"
          : "ตรวจสอบคิวไม่สำเร็จ กรุณาลองใหม่",
      );
    } finally {
      setBusy(false);
    }
  }
  async function save() {
    if (busy || !options.includes(status) || (needsReason && !reason.trim()))
      return;
    setBusy(true);
    setError("");
    try {
      const body = JSON.stringify({
        id: order.id,
        expectedVersion: data.versions[order.id],
        status,
        reason: reason.trim() || null,
      });
      if (attempt.current?.body !== body)
        attempt.current = { body, key: crypto.randomUUID() };
      const response = await fetch(url, {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        headers: {
          "content-type": "application/json",
          "idempotency-key": attempt.current.key,
          "x-csrf-token": await readFactoryCsrfToken(),
        },
        body,
        signal: AbortSignal.timeout(20000),
      });
      const result = await response.json();
      if ([401, 403, 404, 409].includes(response.status)) {
        refresh(
          result?.error ||
            result?.message ||
            "ข้อมูลหรือสิทธิ์เปลี่ยนไป กรุณาตรวจสอบอีกครั้ง",
        );
        return;
      }
      if (!response.ok || !result?.ok) {
        setError(
          result?.error || result?.message || "บันทึกไม่สำเร็จ กรุณาลองใหม่",
        );
        return;
      }
      refresh("บันทึกแล้ว กดรีเฟรชเพื่อตรวจสอบผลการส่งกลับ Sales Hub");
    } catch {
      setError(
        "ยังยืนยันผลไม่ได้ กดยืนยันอีกครั้งเพื่อส่งคำขอเดิม หรือปิดแล้วรีเฟรชเพื่อตรวจสอบ",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
    >
      <DialogContent
        className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl"
        showCloseButton={!busy}
      >
        <DialogHeader>
          <DialogTitle>คำสั่งผลิต {order.number}</DialogTitle>
          <DialogDescription>
            {order.company} · {order.customer} · รับเมื่อ{" "}
            {dateTime(order.received)}
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap gap-2">
          {[order.material, order.approval, order.production].map((value) => (
            <StatusBadge key={value}>{value}</StatusBadge>
          ))}
        </div>
        <section>
          <h2 className="font-semibold">รายการสินค้า</h2>
          <ul className="divide-y">
            {order.items.map((item, index) => (
              <li
                key={index}
                className="flex justify-between gap-4 py-2 text-sm"
              >
                <div>
                  {item.sku} {item.name}
                  <p className="text-muted-foreground">{item.note}</p>
                </div>
                <span className="whitespace-nowrap font-medium">
                  {quantity(item.quantity)} {item.unit}
                </span>
              </li>
            ))}
          </ul>
          {order.note && <p className="text-sm">{order.note}</p>}
        </section>
        {canRetry && (
          <section className="space-y-2 rounded-xl border p-4">
            <h2 className="font-semibold">ส่งกลับ Sales Hub ไม่สำเร็จ</h2>
            {failed && (
              <p className="text-sm">
                ลองส่งแล้ว {failed.attempts} ครั้ง ·{" "}
                {failed.lastStatus
                  ? `HTTP ${failed.lastStatus}`
                  : "ไม่มีรหัสตอบกลับ"}{" "}
                โปรดแก้ไขสาเหตุก่อนยืนยัน
                ระบบจะส่งรายการเดิมโดยไม่เปลี่ยนสถานะคำสั่งผลิต
              </p>
            )}
            <Button disabled={busy} variant="outline" onClick={recover}>
              {failed ? "ยืนยันส่งซ้ำ" : "ตรวจสอบก่อนส่งซ้ำ"}
            </Button>
          </section>
        )}
        {options.length > 0 && (
          <section className="space-y-3 rounded-xl border bg-muted/30 p-4">
            <h2 className="font-semibold">เปลี่ยนสถานะ</h2>
            <div className="flex flex-wrap gap-2">
              {options.map((value) => (
                <Button
                  key={value}
                  disabled={busy}
                  variant={value === status ? "default" : "outline"}
                  aria-pressed={status === value}
                  onClick={() => setStatus(value)}
                >
                  {value}
                </Button>
              ))}
            </div>
            {status && (
              <>
                <Label htmlFor="order-reason">
                  เหตุผล {needsReason ? "(จำเป็น)" : "(ถ้ามี)"}
                </Label>
                <Textarea
                  id="order-reason"
                  value={reason}
                  disabled={busy}
                  maxLength={500}
                  onChange={(e) => setReason(e.target.value)}
                />
                <Button
                  disabled={busy || (needsReason && !reason.trim())}
                  onClick={save}
                >
                  {busy ? "กำลังบันทึก…" : `ยืนยัน · ${status}`}
                </Button>
              </>
            )}
          </section>
        )}
        {error && (
          <p role="alert" className="text-danger">
            {error}
          </p>
        )}
        <section>
          <h2 className="font-semibold">ประวัติคำสั่งผลิต</h2>
          <ol className="mt-2 space-y-2">
            {data.history[order.id]?.map((event, index) => (
              <li key={index} className="text-sm">
                <span className="mr-3 text-muted-foreground">
                  {dateTime(event.at)}
                </span>
                {event.title}
                {event.description && (
                  <p className="break-words text-muted-foreground">
                    {event.description}
                  </p>
                )}
              </li>
            ))}
          </ol>
        </section>
      </DialogContent>
    </Dialog>
  );
}

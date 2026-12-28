"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { ArrowLeft, CalendarPlus, RefreshCw } from "lucide-react";
import { Alert, AlertDescription } from "@/src/components/ui/alert";
import { Button } from "@/src/components/ui/button";
import { BackButton, EmptyState } from "@/src/components/factory/patterns";
import { formatThaiDate } from "@/src/lib/date/thai-date";
import type { ProductionOrder } from "@/src/lib/mock-data";
import { useProductionOrders } from "./production-orders-provider";
import { ProductionOrderEditor } from "./production-order-editor";
import {
  ProductionOrderConfirmDialog as ConfirmDialog,
  ProductionOrderFormDialog as FormDialog,
} from "./production-order-form-dialog";
import { ProductionOrderWorkflowControls } from "./production-order-workflow-controls";

const dateTimeFormatter = new Intl.DateTimeFormat("th-TH-u-ca-buddhist", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Bangkok",
});

const quantityFormatter = new Intl.NumberFormat("th-TH", {
  maximumFractionDigits: 3,
});

function formatTimestamp(value: string | null | undefined): string {
  if (!value) return "-";
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? "-" : dateTimeFormatter.format(parsed);
}

function sourceCompanyLabel(name: string, code?: string | null): string {
  if (name && code) return `${name} (${code})`;
  return name || code || "Sales Hub";
}

function cancellationStatusLabel(
  cancellation: ProductionOrder["cancellation"],
): string {
  if (!cancellation) return "ไม่มีคำขอยกเลิก";
  if (cancellation.status === "รอพิจารณา") return "รอตัดสินใจยกเลิก";
  if (cancellation.status === "ยกเลิกแล้ว") return "ยอมรับการยกเลิก";
  if (cancellation.status === "โรงงานปฏิเสธ") return "ปฏิเสธการยกเลิก";
  return cancellation.status;
}

function approvalBadgeClass(status: ProductionOrder["approval"]): string {
  if (status === "โรงงานอนุมัติ") {
    return "border-success/20 bg-success/8 text-success";
  }
  if (status === "โรงงานปฏิเสธ") {
    return "border-danger/20 bg-danger/8 text-danger";
  }
  return "border-warning/20 bg-warning/8 text-warning";
}

function Section({
  title,
  children,
  action,
}: {
  title: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <section className="overflow-hidden rounded-xl border bg-card shadow-sm">
      <header
        className={`flex flex-wrap items-center justify-between gap-2 border-b bg-surface-muted px-5 text-foreground ${
          action ? "py-2" : "py-3"
        }`}
      >
        <h2 className="font-bold">{title}</h2>
        {action}
      </header>
      <div className="p-5">{children}</div>
    </section>
  );
}

function InfoRow({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] font-semibold text-muted-foreground">
        {label}
      </dt>
      <dd className="mt-0.5 wrap-break-word text-sm font-medium text-foreground">
        {value === null || value === undefined || value === "" ? "-" : value}
      </dd>
    </div>
  );
}

export function ProductionOrderDetail({ id }: { id: string }) {
  const {
    orders,
    versions,
    updateOrder,
    history,
    loading,
    busy,
    error,
    refresh,
    remove,
  } = useProductionOrders();
  const order = orders.find((row) => row.id === id);
  const fromHub = versions[id]?.startsWith("hub:") === true;
  const [editing, setEditing] = useState(false);
  const [notice, setNotice] = useState("");
  const events = history[id] ?? [];

  async function change(
    patch: Partial<ProductionOrder>,
    title: string,
    reason = "",
  ) {
    setNotice("");
    await updateOrder(
      id,
      { ...patch, updated: new Date().toISOString() },
      `${title}: ${reason}`,
    );
    setNotice(
      fromHub
        ? `${title} · บันทึกแล้ว รอซิงค์กับ Sales Hub`
        : `${title} · บันทึกในเครื่องแล้ว`,
    );
  }

  if (loading && !order) {
    return (
      <div className="factory-itech-theme min-w-0">
        <div
          role="status"
          className="rounded-xl border bg-card p-10 text-center text-sm text-muted-foreground shadow-sm"
        >
          กำลังโหลดรายละเอียดคำสั่งการผลิต...
        </div>
      </div>
    );
  }

  if (error && !order) {
    return (
      <div className="factory-itech-theme min-w-0">
        <div
          role="alert"
          className="rounded-xl border border-danger/30 bg-danger/5 p-6 text-danger shadow-sm"
        >
          <p>{error}</p>
          <div className="mt-4 flex gap-3">
            <Link href="/production-orders" className="font-semibold underline">
              กลับไปรายการ
            </Link>
            <button
              type="button"
              onClick={refresh}
              className="font-semibold underline"
            >
              ลองใหม่
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!order) {
    return (
      <EmptyState
        title="ไม่พบคำสั่งการผลิต"
        description="เอกสารอาจไม่มีในฐานข้อมูลหรือถูกเก็บถาวรแล้ว"
        action={<BackButton href="/production-orders" />}
      />
    );
  }

  const isDatalink = order.source === "Datalink";
  const active = !busy && order.document !== "ยกเลิกแล้ว";
  const cancellation = order.cancellation;
  const hasDriverDetails = Boolean(
    order.driver &&
      Object.values(order.driver).some((value) =>
        Boolean(value && value !== "ปกปิดข้อมูล"),
      ),
  );
  const canEditLocal = !fromHub && process.env.NODE_ENV === "development";

  return (
    <div className="factory-itech-theme min-w-0 space-y-4">
      <nav
        className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground"
        aria-label="เส้นทางนำทาง"
      >
        <Link
          href="/production-orders"
          className="hover:text-foreground hover:underline"
        >
          คำสั่งการผลิต
        </Link>
        <span>/</span>
        <span>รายละเอียดคำสั่งการผลิต</span>
      </nav>

      <header className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="wrap-break-word text-3xl font-bold tracking-tight text-foreground">
              {order.number}
            </h1>
            <span
              className={`inline-flex rounded-full border px-2.5 py-1 text-xs font-semibold ${approvalBadgeClass(order.approval)}`}
            >
              {order.approval}
            </span>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            คำสั่งวันที่ {formatThaiDate(order.date) || "-"} · โดย{" "}
            {sourceCompanyLabel(order.company, order.companyCode)}
          </p>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-end">
          <Link
            href="/production-orders"
            className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl border bg-card px-4 text-sm font-semibold text-foreground transition hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 sm:w-auto"
          >
            <ArrowLeft className="size-4" aria-hidden="true" />
            กลับไปรายการ
          </Link>
          {canEditLocal ? (
            <>
              <Button
                type="button"
                variant="outline"
                className="h-10 rounded-xl"
                disabled={busy}
                onClick={() => setEditing(true)}
              >
                แก้ไขเอกสาร Local
              </Button>
              <ConfirmDialog
                title="เก็บเอกสารถาวร"
                description="นำออกจากรายการ แต่คง identity และประวัติใน PostgreSQL"
                trigger={
                  <Button
                    type="button"
                    variant="outline"
                    className="h-10 rounded-xl"
                    disabled={busy || order.production !== "ยังไม่เริ่มผลิต"}
                  >
                    เก็บถาวร
                  </Button>
                }
                onConfirm={() => remove(id)}
              />
            </>
          ) : null}
          <button
            type="button"
            onClick={refresh}
            disabled={loading || busy}
            className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl border bg-card px-4 text-sm font-semibold text-foreground transition hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
          >
            <RefreshCw
              className={`size-4 ${loading ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            รีเฟรช
          </button>
        </div>
      </header>

      {editing ? (
        <ProductionOrderEditor
          existing={order}
          onClose={() => setEditing(false)}
        />
      ) : null}

      {error ? (
        <p
          role="alert"
          className="rounded-xl border border-danger/30 bg-danger/5 px-4 py-3 text-sm text-danger"
        >
          {error}
        </p>
      ) : null}

      {notice ? (
        <Alert role="status" className="border-info/20 bg-info/5 text-info">
          <AlertDescription className="text-info">{notice}</AlertDescription>
        </Alert>
      ) : null}

      <div className="space-y-4">
        <Section title="ข้อมูลคำสั่งการผลิต">
          <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <InfoRow
              label={isDatalink ? "เลขที่ DO" : "เลขที่คำสั่งการผลิต"}
              value={order.number}
            />
            {isDatalink ? (
              <InfoRow label="เลขที่ใบสั่งขายอ้างอิง" value={order.salesOrder} />
            ) : null}
            <InfoRow label="ชื่อบริษัทต้นทาง" value={order.company} />
            <InfoRow label="รหัสบริษัทต้นทาง" value={order.companyCode} />
            <InfoRow label="รุ่นเอกสาร" value={order.revision} />
            <InfoRow
              label="วันที่คำสั่งการผลิต"
              value={formatThaiDate(order.date) || "-"}
            />
            {isDatalink ? (
              <InfoRow
                label="วันที่ต้องการรับสินค้า"
                value={formatThaiDate(order.requestedDate) || "-"}
              />
            ) : null}
            <InfoRow label="สถานะเอกสาร" value={order.document} />
            {!isDatalink ? (
              <InfoRow
                label="สถานะการยกเลิก"
                value={cancellationStatusLabel(cancellation)}
              />
            ) : null}
            <InfoRow
              label={`วันที่รับข้อมูลจาก ${isDatalink ? "Datalink" : "Central Hub"}`}
              value={formatTimestamp(order.received)}
            />
            <InfoRow label="อัปเดตล่าสุด" value={formatTimestamp(order.updated)} />
          </dl>
        </Section>

        {!isDatalink ? (
          <Section
            title="กำหนดการผลิต"
            action={
              !fromHub ? (
                <FormDialog
                  title="เสนอวันใหม่"
                  description="กำหนดการของโรงงาน · บันทึก PostgreSQL Local ไม่ส่งไปต้นทาง"
                  trigger={
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="rounded-lg"
                      disabled={!active}
                    >
                      <CalendarPlus className="size-4" aria-hidden="true" />
                      เสนอวันใหม่
                    </Button>
                  }
                  fields={[
                    {
                      name: "completion",
                      label: "วันที่ผลิตเสร็จที่เสนอ",
                      type: "date",
                      value: order.proposal?.completion ?? order.requestedDate,
                      min: order.requestedDate,
                      required: true,
                    },
                    {
                      name: "pickup",
                      label: "วันเวลารับสินค้าที่เสนอ",
                      type: "datetime-local",
                      value:
                        order.proposal?.pickup.slice(0, 16) ??
                        order.pickup.slice(0, 16),
                      min: `${order.requestedDate}T00:00`,
                      required: true,
                    },
                    {
                      name: "reason",
                      label: "เหตุผล",
                      type: "textarea",
                      required: true,
                    },
                  ]}
                  validate={(values) =>
                    values.pickup.slice(0, 10) < values.completion
                      ? "วันรับสินค้าต้องไม่ก่อนวันผลิตเสร็จ"
                      : null
                  }
                  onSubmit={(values) =>
                    change(
                      {
                        proposal: {
                          completion: values.completion,
                          pickup: `${values.pickup}:00+07:00`,
                          reason: values.reason,
                          at: new Date().toISOString(),
                        },
                      },
                      "เสนอวันผลิตใหม่",
                      values.reason,
                    )
                  }
                />
              ) : undefined
            }
          >
            <div className="grid gap-4 lg:grid-cols-2">
              <div className="rounded-xl border border-primary/20 bg-primary/5 p-4 sm:p-5">
                <h3 className="text-base font-bold text-foreground">
                  คำขอเดิมของฝ่ายขาย
                </h3>
                <dl className="mt-4 divide-y text-sm">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-3 first:pt-0">
                    <dt className="text-muted-foreground">
                      วันที่ฝ่ายขายต้องการให้ผลิตเสร็จ
                    </dt>
                    <dd className="font-semibold text-foreground">
                      {formatThaiDate(order.requestedDate) || "-"}
                    </dd>
                  </div>
                  <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-3 last:pb-0">
                    <dt className="text-muted-foreground">
                      ข้อมูลรับสินค้าเดิมจากฝ่ายขาย
                    </dt>
                    <dd className="font-semibold text-foreground">
                      {formatTimestamp(order.pickup)}
                    </dd>
                  </div>
                </dl>
              </div>
              <div className="rounded-xl border bg-surface-muted p-4 sm:p-5">
                <h3 className="text-base font-bold text-foreground">
                  กำหนดการที่โรงงานเสนอ
                </h3>
                {order.proposal ? (
                  <dl className="mt-4 grid gap-4 sm:grid-cols-2">
                    <InfoRow
                      label="วันที่ผลิตเสร็จที่เสนอ"
                      value={
                        formatThaiDate(order.proposal.completion) ||
                        "ไม่ได้เสนอเปลี่ยน"
                      }
                    />
                    <InfoRow
                      label="วันเวลารับสินค้าที่เสนอ"
                      value={formatTimestamp(order.proposal.pickup)}
                    />
                    <InfoRow label="เหตุผล" value={order.proposal.reason} />
                    <InfoRow
                      label="วันที่เสนอ"
                      value={formatTimestamp(order.proposal.at)}
                    />
                  </dl>
                ) : (
                  <p className="flex min-h-32 items-center justify-center text-center text-sm text-muted-foreground">
                    ยังไม่มีข้อเสนอปรับกำหนดการ
                  </p>
                )}
              </div>
            </div>
          </Section>
        ) : null}

        {!isDatalink ? (
          <Section title="สถานะการดำเนินงาน">
            <ProductionOrderWorkflowControls
              key={order.id}
              order={order}
              fromHub={fromHub}
              disabled={busy}
              onAction={change}
            />
          </Section>
        ) : null}

        <Section title="รายการสินค้า">
          <div className="overflow-x-auto">
            <table className="min-w-295 w-full border-collapse text-sm">
              <thead className="bg-surface-muted text-left text-xs font-semibold text-muted-foreground">
                <tr>
                  <th className="whitespace-nowrap border px-4 py-3 text-center">
                    ลำดับ
                  </th>
                  <th className="whitespace-nowrap border px-4 py-3">SKU</th>
                  <th className="whitespace-nowrap border px-4 py-3">
                    ชื่อสินค้า
                  </th>
                  <th className="whitespace-nowrap border px-4 py-3">ประเภท</th>
                  <th className="whitespace-nowrap border px-4 py-3 text-right">
                    จำนวน
                  </th>
                  <th className="whitespace-nowrap border px-4 py-3">หน่วย</th>
                  {isDatalink ? (
                    <th className="whitespace-nowrap border px-4 py-3">
                      ฝ่ายผลิต
                    </th>
                  ) : null}
                  <th className="whitespace-nowrap border px-4 py-3">LOT</th>
                  <th className="whitespace-nowrap border px-4 py-3">
                    หมายเหตุ
                  </th>
                </tr>
              </thead>
              <tbody>
                {order.items.map((item, index) => (
                  <tr
                    key={`${item.hubProductId ?? item.sku}-${index}`}
                    className="align-top"
                  >
                    <td className="border px-4 py-3 text-center tabular-nums">
                      {index + 1}
                    </td>
                    <td className="whitespace-nowrap border px-4 py-3 font-medium">
                      {item.sku || "-"}
                    </td>
                    <td className="border px-4 py-3">
                      {item.name}
                      {item.hubProductId ? (
                        <p className="mt-1 text-xs text-muted-foreground">
                          รหัสสินค้าจาก Sales Hub: {item.hubProductId}
                        </p>
                      ) : null}
                    </td>
                    <td className="whitespace-nowrap border px-4 py-3">
                      {item.type || "-"}
                    </td>
                    <td className="whitespace-nowrap border px-4 py-3 text-right tabular-nums">
                      {quantityFormatter.format(item.quantity)}
                    </td>
                    <td className="whitespace-nowrap border px-4 py-3">
                      {item.unit || "-"}
                    </td>
                    {isDatalink ? (
                      <td className="border px-4 py-3">
                        {item.productionDepartment || "-"}
                      </td>
                    ) : null}
                    <td className="whitespace-nowrap border px-4 py-3">
                      {item.lotNo || "-"}
                    </td>
                    <td className="border px-4 py-3">{item.note || "-"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>

        <Section title="ลูกค้า">
          <dl className="grid gap-x-8 sm:grid-cols-2">
            <div className="border-b pb-4 sm:col-span-2">
              <dt className="text-xs font-semibold text-muted-foreground">
                ชื่อลูกค้า
              </dt>
              <dd className="mt-1 wrap-break-word text-lg font-semibold text-foreground">
                {order.customer || "-"}
              </dd>
            </div>
            <div className="border-b py-4 sm:border-b-0 sm:pb-0">
              <dt className="text-xs font-semibold text-muted-foreground">
                รหัสลูกค้า
              </dt>
              <dd className="mt-1 wrap-break-word text-sm font-medium text-foreground">
                {order.customerCode || "-"}
              </dd>
            </div>
            <div className="pt-4">
              <dt className="text-xs font-semibold text-muted-foreground">
                เบอร์โทรลูกค้า
              </dt>
              <dd className="mt-1 wrap-break-word text-sm font-medium text-foreground">
                {order.customerPhone || "-"}
              </dd>
            </div>
          </dl>
        </Section>

        <Section title="ผู้รับ">
          <dl className="grid gap-4 sm:grid-cols-2">
            <div>
              <dt className="text-xs font-semibold text-muted-foreground">
                ชื่อผู้รับ
              </dt>
              <dd className="mt-1 wrap-break-word text-base font-semibold text-foreground">
                {order.recipient?.name || "ไม่ได้ระบุ"}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-semibold text-muted-foreground">
                เบอร์โทรผู้รับ
              </dt>
              <dd className="mt-1 wrap-break-word text-sm font-medium tabular-nums text-foreground">
                {order.recipient?.phone || "ไม่ได้ระบุ"}
              </dd>
            </div>
            <div className="border-t pt-4 sm:col-span-2">
              <dt className="text-xs font-semibold text-muted-foreground">
                ที่อยู่ผู้รับ
              </dt>
              <dd className="mt-1 wrap-break-word whitespace-pre-line text-sm font-medium leading-6 text-foreground">
                {order.recipient?.address || "ไม่ได้ระบุ"}
              </dd>
            </div>
            {isDatalink ? (
              <div className="border-t pt-4 sm:col-span-2">
                <dt className="text-xs font-semibold text-muted-foreground">
                  คลังสินค้า
                </dt>
                <dd className="mt-1 wrap-break-word text-sm font-medium text-foreground">
                  {order.warehouse || "-"}
                </dd>
              </div>
            ) : null}
          </dl>
        </Section>

        {!isDatalink ? (
          <section>
            <div className="mb-3 flex items-center justify-between gap-3">
              <h2 className="font-bold text-foreground">รูปเอกสารแนบ</h2>
              <span className="text-xs text-muted-foreground">0 ไฟล์</span>
            </div>
            <p className="text-sm text-muted-foreground">
              ไม่มีรูปเอกสารแนบสำหรับคำสั่งการผลิตนี้
            </p>
          </section>
        ) : null}

        {!isDatalink ? (
          <Section title="คำขอยกเลิก">
            {!cancellation ? (
              <p className="text-sm text-muted-foreground">ไม่มีคำขอยกเลิก</p>
            ) : (
              <div className="space-y-5">
                <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <InfoRow label="เหตุผลที่ขอยกเลิก" value={cancellation.reason} />
                  <InfoRow label="ผู้ขอยกเลิก" value={cancellation.requester} />
                  <InfoRow
                    label="วันที่ขอยกเลิก"
                    value={formatTimestamp(cancellation.at)}
                  />
                  <InfoRow
                    label="สถานะคำขอ"
                    value={cancellationStatusLabel(cancellation)}
                  />
                </dl>
                <div className="rounded-xl border bg-surface-muted p-4">
                  <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                    <InfoRow
                      label="ผลการตัดสินใจ"
                      value={cancellation.decision || "-"}
                    />
                    <InfoRow label="ผู้ตัดสินใจ" value={cancellation.by || "-"} />
                    <InfoRow
                      label="วันที่ตัดสินใจ"
                      value={
                        cancellation.decidedAt
                          ? formatTimestamp(cancellation.decidedAt)
                          : "-"
                      }
                    />
                  </dl>
                </div>
                {!fromHub && cancellation.status === "รอพิจารณา" ? (
                  <div className="no-print flex flex-wrap gap-2">
                    <FormDialog
                      title="ยอมรับการยกเลิก"
                      description="บันทึกยกเลิกใน PostgreSQL Local ไม่ส่งการยกเลิกไปต้นทาง"
                      destructive
                      trigger={
                        <Button variant="destructive">ยอมรับการยกเลิก</Button>
                      }
                      fields={[
                        {
                          name: "reason",
                          label: "เหตุผลการตัดสินใจ",
                          type: "textarea",
                          required: true,
                        },
                      ]}
                      onSubmit={(v) =>
                        change(
                          {
                            document: "ยกเลิกแล้ว",
                            cancellation: {
                              ...cancellation,
                              status: "ยกเลิกแล้ว",
                              decision: `ยอมรับ: ${v.reason}`,
                              by: "LOCAL_DEVELOPMENT",
                              decidedAt: new Date().toISOString(),
                            },
                          },
                          "ยอมรับการยกเลิก",
                        )
                      }
                    />
                    <FormDialog
                      title="ปฏิเสธการยกเลิก"
                      description="ระบุเหตุผลการปฏิเสธ"
                      trigger={
                        <Button variant="outline">ปฏิเสธการยกเลิก</Button>
                      }
                      fields={[
                        {
                          name: "reason",
                          label: "เหตุผล",
                          type: "textarea",
                          required: true,
                        },
                      ]}
                      onSubmit={(v) =>
                        change(
                          {
                            cancellation: {
                              ...cancellation,
                              status: "โรงงานปฏิเสธ",
                              decision: v.reason,
                              by: "LOCAL_DEVELOPMENT",
                              decidedAt: new Date().toISOString(),
                            },
                          },
                          "ปฏิเสธการยกเลิก",
                        )
                      }
                    />
                  </div>
                ) : fromHub ? (
                  <p className="text-sm text-muted-foreground">
                    ระบบปัจจุบันยังไม่รองรับการตัดสินใจยกเลิกฝั่ง Sales Hub จากหน้านี้
                  </p>
                ) : null}
              </div>
            )}
          </Section>
        ) : null}

        {hasDriverDetails && order.driver ? (
          <Section
            title={isDatalink ? "ข้อมูลคนขับ" : "ข้อมูลคนขับจาก Sales Hub"}
          >
            <dl className="grid gap-4 sm:grid-cols-2">
              <InfoRow label="ชื่อคนขับ" value={order.driver.name} />
              <InfoRow label="เบอร์โทรคนขับ" value={order.driver.phone} />
              <InfoRow
                label="เลขบัตรประชาชน"
                value={order.driver.nationalIdMasked}
              />
              <InfoRow
                label="เลขทะเบียนรถ"
                value={order.driver.licensePlate}
              />
            </dl>
            <p className="mt-4 text-xs text-muted-foreground">
              ข้อมูลจาก {isDatalink ? "Datalink" : "Sales Hub"} ·
              โรงงานอ่านได้เท่านั้น
            </p>
          </Section>
        ) : null}

        <Section title="ประวัติการเชื่อมต่อ">
          {events.length === 0 ? (
            <p className="text-sm text-muted-foreground">ไม่มีประวัติ</p>
          ) : (
            <div className="space-y-6 py-1">
              {events.map((event, index) => (
                <div
                  key={`${event.title}-${event.at}-${index}`}
                  className="relative pl-6"
                >
                  <span
                    className="absolute left-0 top-1.5 h-2 w-2 rounded-full bg-primary"
                    aria-hidden="true"
                  />
                  <p className="text-sm font-semibold text-foreground">
                    {event.title}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {formatTimestamp(event.at)}
                    {event.description ? ` · ${event.description}` : ""}
                  </p>
                </div>
              ))}
            </div>
          )}
        </Section>

        {!isDatalink ? (
          <Section title="หมายเหตุและผู้อนุมัติ">
            <dl className="space-y-4">
              <InfoRow label="หมายเหตุ" value={order.note || "-"} />
              <InfoRow
                label="ลายเซ็น/ผู้อนุมัติ"
                value={
                  order.approval === "โรงงานอนุมัติ"
                    ? fromHub
                      ? "อนุมัติโดยผู้ใช้โรงงาน"
                      : "บันทึกสถานะ Local"
                    : "-"
                }
              />
            </dl>
          </Section>
        ) : null}
      </div>
    </div>
  );
}
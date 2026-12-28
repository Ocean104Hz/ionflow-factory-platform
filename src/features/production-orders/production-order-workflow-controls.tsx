"use client";

import { useRef, useState } from "react";
import { CheckCircle2, X, XCircle } from "lucide-react";
import type { ProductionOrder } from "@/src/lib/mock-data";

type WorkflowAction =
  | "READY"
  | "NOT_READY"
  | "APPROVED"
  | "REJECTED"
  | "START"
  | "COMPLETED"
  | "READY_FOR_PICKUP";

const materialBadgeClass: Record<ProductionOrder["material"], string> = {
  รอตรวจสอบวัตถุดิบ: "border-warning/20 bg-warning/8 text-warning",
  วัตถุดิบพร้อม: "border-success/20 bg-success/8 text-success",
  วัตถุดิบไม่พร้อม: "border-danger/20 bg-danger/8 text-danger",
};

const approvalBadgeClass: Record<ProductionOrder["approval"], string> = {
  รอการอนุมัติจากโรงงาน: "border-warning/20 bg-warning/8 text-warning",
  โรงงานอนุมัติ: "border-success/20 bg-success/8 text-success",
  โรงงานปฏิเสธ: "border-danger/20 bg-danger/8 text-danger",
};

const productionBadgeClass: Record<ProductionOrder["production"], string> = {
  ยังไม่เริ่มผลิต: "border-warning/20 bg-warning/8 text-warning",
  กำลังผลิต: "border-info/20 bg-info/8 text-info",
  ผลิตเสร็จแล้ว: "border-success/20 bg-success/8 text-success",
  พร้อมรับสินค้า: "border-success/20 bg-success/8 text-success",
  รับสินค้าแล้ว: "border-success/20 bg-success/8 text-success",
};

const dialogCopy: Record<WorkflowAction, [string, string]> = {
  READY: ["ยืนยันวัตถุดิบพร้อม", "บันทึกผลตรวจว่าวัตถุดิบพร้อม"],
  NOT_READY: ["ยืนยันวัตถุดิบไม่พร้อม", "ระบุเหตุผลที่วัตถุดิบไม่พร้อม"],
  APPROVED: ["อนุมัติคำสั่งการผลิต", "ยืนยันการอนุมัติคำสั่งการผลิตนี้"],
  REJECTED: ["ปฏิเสธคำสั่งการผลิต", "ระบุเหตุผลที่โรงงานปฏิเสธคำสั่งการผลิต"],
  START: ["เริ่มผลิต", "ยืนยันเริ่มผลิตคำสั่งการผลิตนี้"],
  COMPLETED: ["ผลิตเสร็จแล้ว", "บันทึกสถานะผลิตเสร็จใน Local ไม่รับสินค้าเข้าคลัง"],
  READY_FOR_PICKUP: ["พร้อมรับสินค้า", "ยืนยันความพร้อมรับสินค้า"],
};

const actionConfig: Record<
  WorkflowAction,
  { patch: Partial<ProductionOrder>; title: string; requiresReason: boolean }
> = {
  READY: {
    patch: { material: "วัตถุดิบพร้อม" },
    title: "วัตถุดิบพร้อม",
    requiresReason: false,
  },
  NOT_READY: {
    patch: { material: "วัตถุดิบไม่พร้อม" },
    title: "วัตถุดิบไม่พร้อม",
    requiresReason: true,
  },
  APPROVED: {
    patch: { approval: "โรงงานอนุมัติ" },
    title: "โรงงานอนุมัติ",
    requiresReason: false,
  },
  REJECTED: {
    patch: { approval: "โรงงานปฏิเสธ" },
    title: "โรงงานปฏิเสธ",
    requiresReason: true,
  },
  START: {
    patch: { production: "กำลังผลิต" },
    title: "เริ่มผลิต",
    requiresReason: false,
  },
  COMPLETED: {
    patch: { production: "ผลิตเสร็จแล้ว" },
    title: "ผลิตเสร็จแล้ว",
    requiresReason: false,
  },
  READY_FOR_PICKUP: {
    patch: { production: "พร้อมรับสินค้า" },
    title: "พร้อมรับสินค้า",
    requiresReason: false,
  },
};

function availableActions(
  order: ProductionOrder,
  fromHub: boolean,
): WorkflowAction[] {
  if (
    order.document === "ยกเลิกแล้ว" ||
    ["รอพิจารณา", "ยกเลิกแล้ว"].includes(order.cancellation?.status ?? "")
  ) {
    return [];
  }

  if (order.production !== "ยังไม่เริ่มผลิต") {
    if (!fromHub && order.production === "กำลังผลิต") return ["COMPLETED"];
    if (!fromHub && order.production === "ผลิตเสร็จแล้ว") {
      return ["READY_FOR_PICKUP"];
    }
    return [];
  }

  if (order.approval === "โรงงานอนุมัติ") {
    return order.material === "วัตถุดิบพร้อม" ? ["START"] : [];
  }

  if (order.approval !== "รอการอนุมัติจากโรงงาน") return [];

  const actions: WorkflowAction[] = [];
  if (order.material !== "วัตถุดิบพร้อม") actions.push("READY");
  if (order.material !== "วัตถุดิบไม่พร้อม") actions.push("NOT_READY");
  if (order.material === "วัตถุดิบพร้อม") actions.push("APPROVED");
  actions.push("REJECTED");
  return actions;
}

export function ProductionOrderWorkflowControls({
  order,
  fromHub,
  disabled = false,
  onAction,
}: {
  order: ProductionOrder;
  fromHub: boolean;
  disabled?: boolean;
  onAction: (
    patch: Partial<ProductionOrder>,
    title: string,
    reason?: string,
  ) => Promise<void>;
}) {
  const [action, setAction] = useState<WorkflowAction | null>(null);
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const submittingRef = useRef(false);

  const actions = availableActions(order, fromHub);
  const isBusy = busy || disabled;

  function chooseAction(value: WorkflowAction) {
    setAction(value);
    setReason("");
    setError("");
    dialogRef.current?.showModal();
  }

  async function submit() {
    if (!action || submittingRef.current) return;
    const config = actionConfig[action];
    const trimmedReason = reason.replace(/\s+/gu, " ").trim();
    if (config.requiresReason && !trimmedReason) {
      setError("กรุณาระบุเหตุผลก่อนยืนยัน");
      return;
    }
    if (trimmedReason.length > 500) {
      setError("เหตุผลต้องไม่เกิน 500 ตัวอักษร");
      return;
    }
    if (!availableActions(order, fromHub).includes(action)) {
      setError("สถานะใบงานเปลี่ยนแล้ว กรุณาโหลดข้อมูลใหม่");
      return;
    }

    submittingRef.current = true;
    setBusy(true);
    setError("");
    try {
      await onAction(config.patch, config.title, trimmedReason);
      dialogRef.current?.close();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "ไม่สามารถบันทึกสถานะได้",
      );
    } finally {
      submittingRef.current = false;
      setBusy(false);
    }
  }

  const showMaterialButtons =
    actions.includes("READY") || actions.includes("NOT_READY");
  const showDecisionButtons =
    actions.includes("APPROVED") || actions.includes("REJECTED");
  const showStartButton = actions.includes("START");
  const showCompleteButton = actions.includes("COMPLETED");
  const showPickupButton = actions.includes("READY_FOR_PICKUP");
  const requiresReason = action ? actionConfig[action].requiresReason : false;
  const copy = action ? dialogCopy[action] : ["", ""];
  const hideReasonField =
    action === "START" ||
    action === "COMPLETED" ||
    action === "READY_FOR_PICKUP";

  return (
    <>
      <div className="grid gap-4 lg:grid-cols-3">
        <article className="rounded-xl border bg-surface-muted p-4">
          <p className="text-xs font-semibold text-muted-foreground">วัตถุดิบ</p>
          <p
            className={`mt-1 inline-flex rounded-full border px-2.5 py-1 text-xs font-semibold ${materialBadgeClass[order.material]}`}
          >
            {order.material}
          </p>
          {showMaterialButtons ? (
            <div className="mt-4 flex flex-col gap-2">
              <button
                type="button"
                onClick={() => chooseAction("READY")}
                disabled={isBusy || order.material === "วัตถุดิบพร้อม"}
                className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-success/20 bg-success/8 px-4 text-sm font-bold text-success transition hover:bg-success/15 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <CheckCircle2 className="size-4" aria-hidden="true" />
                วัตถุดิบพร้อม
              </button>
              <button
                type="button"
                onClick={() => chooseAction("NOT_READY")}
                disabled={isBusy || order.material === "วัตถุดิบไม่พร้อม"}
                className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-warning/20 bg-warning/8 px-4 text-sm font-bold text-warning transition hover:bg-warning/15 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <XCircle className="size-4" aria-hidden="true" />
                วัตถุดิบไม่พร้อม
              </button>
            </div>
          ) : null}
        </article>

        <article className="rounded-xl border bg-surface-muted p-4">
          <p className="text-xs font-semibold text-muted-foreground">
            ผลการตัดสินใจโรงงาน
          </p>
          <p
            className={`mt-1 inline-flex rounded-full border px-2.5 py-1 text-xs font-semibold ${approvalBadgeClass[order.approval]}`}
          >
            {order.approval}
          </p>
          {showDecisionButtons ? (
            <div className="mt-4 flex flex-col gap-2">
              <button
                type="button"
                onClick={() => chooseAction("APPROVED")}
                disabled={isBusy || order.material !== "วัตถุดิบพร้อม"}
                title={
                  order.material === "วัตถุดิบพร้อม"
                    ? undefined
                    : "ต้องตรวจสอบว่าวัตถุดิบพร้อมก่อนอนุมัติ"
                }
                className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground transition hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <CheckCircle2 className="size-4" aria-hidden="true" />
                อนุมัติคำสั่งการผลิต
              </button>
              <button
                type="button"
                onClick={() => chooseAction("REJECTED")}
                disabled={isBusy}
                className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-danger/20 bg-danger/8 px-4 text-sm font-bold text-danger transition hover:bg-danger/15 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <XCircle className="size-4" aria-hidden="true" />
                ปฏิเสธคำสั่งการผลิต
              </button>
            </div>
          ) : null}
        </article>

        <article className="rounded-xl border bg-surface-muted p-4">
          <p className="text-xs font-semibold text-muted-foreground">การผลิต</p>
          <p
            role="status"
            className={`mt-1 inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold ${productionBadgeClass[order.production]}`}
          >
            {order.production === "กำลังผลิต" && order.document !== "ยกเลิกแล้ว" ? (
              <span
                aria-hidden="true"
                className="size-3 rounded-full border-2 border-current border-r-transparent motion-safe:animate-spin"
              />
            ) : null}
            {order.production}
          </p>
          {showStartButton ? (
            <button
              type="button"
              disabled={isBusy}
              onClick={() => chooseAction("START")}
              className="mt-4 flex min-h-11 w-full items-center justify-center rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground transition hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
            >
              เริ่มผลิต
            </button>
          ) : null}
          {showCompleteButton ? (
            <button
              type="button"
              disabled={isBusy}
              onClick={() => chooseAction("COMPLETED")}
              className="mt-4 flex min-h-11 w-full items-center justify-center rounded-xl border bg-card px-4 text-sm font-semibold text-foreground transition hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
            >
              ผลิตเสร็จแล้ว
            </button>
          ) : null}
          {showPickupButton ? (
            <button
              type="button"
              disabled={isBusy}
              onClick={() => chooseAction("READY_FOR_PICKUP")}
              className="mt-4 flex min-h-11 w-full items-center justify-center rounded-xl border bg-card px-4 text-sm font-semibold text-foreground transition hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
            >
              พร้อมรับสินค้า
            </button>
          ) : null}
        </article>
      </div>

      <dialog
        ref={dialogRef}
        aria-labelledby="workflow-confirm-title"
        onCancel={(event) => {
          if (busy) event.preventDefault();
        }}
        className="m-auto w-[min(32rem,calc(100%-2rem))] rounded-2xl border-0 bg-transparent p-0 text-foreground backdrop:bg-black/50"
      >
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
          className="w-full overflow-hidden rounded-2xl border bg-card shadow-xl"
        >
          <div className="flex items-start justify-between gap-4 border-b px-5 py-4">
            <div>
              <h2
                id="workflow-confirm-title"
                className="text-lg font-bold text-foreground"
              >
                {copy[0]}
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">{copy[1]}</p>
            </div>
            <button
              type="button"
              onClick={() => dialogRef.current?.close()}
              disabled={busy}
              className="rounded-lg p-2 text-muted-foreground transition hover:bg-muted hover:text-foreground disabled:opacity-50"
              aria-label="ปิด"
            >
              <X className="size-5" aria-hidden="true" />
            </button>
          </div>
          {!hideReasonField ? (
            <div className="px-5 py-5">
              <label className="block space-y-1.5">
                <span className="text-sm font-semibold text-foreground">
                  {requiresReason ? "เหตุผล *" : "หมายเหตุ (ถ้ามี)"}
                </span>
                <textarea
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                  maxLength={500}
                  required={requiresReason}
                  rows={4}
                  autoFocus
                  className="w-full rounded-xl border bg-card px-3 py-2 text-sm text-foreground outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20"
                />
              </label>
            </div>
          ) : null}
          {error ? (
            <p role="alert" className="px-5 pb-4 text-sm text-danger">
              {error}
            </p>
          ) : null}
          <div className="flex flex-col-reverse gap-2 border-t px-5 py-4 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={() => dialogRef.current?.close()}
              disabled={busy}
              className="inline-flex h-10 items-center justify-center rounded-xl border bg-card px-4 text-sm font-semibold text-foreground transition hover:bg-muted disabled:opacity-60"
            >
              ยกเลิก
            </button>
            <button
              type="submit"
              disabled={busy || (requiresReason && !reason.trim())}
              className="inline-flex h-10 items-center justify-center rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground transition hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {busy ? "กำลังบันทึก..." : "ยืนยัน"}
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
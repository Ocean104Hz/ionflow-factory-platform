"use client";
import { businessFetch } from "@/src/lib/factory-path";

import { useEffect, useMemo, useState } from "react";
import type { MasterRow } from "@/src/features/master-data/master-domain";

const MASTER_API = "/api/settings/masters";

export type SupplierChoice = Pick<MasterRow, "id" | "code" | "name" | "active">;

export type SupplierLoadState =
  | { status: "loading" }
  | { status: "ready"; suppliers: SupplierChoice[] }
  | { status: "error"; message: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function readSupplierChoices(payload: unknown): SupplierChoice[] {
  if (
    !isRecord(payload) ||
    payload.ok !== true ||
    !isRecord(payload.data) ||
    !Array.isArray(payload.data.rows)
  ) {
    throw new Error("ข้อมูล Master ผู้ขายตอบกลับไม่ถูกต้อง");
  }

  const suppliers: SupplierChoice[] = [];
  const seenIds = new Set<string>();

  for (const row of payload.data.rows) {
    if (!isRecord(row) || typeof row.kind !== "string") {
      throw new Error("ข้อมูล Master ตอบกลับไม่ถูกต้อง");
    }
    if (row.kind !== "suppliers") continue;

    if (
      typeof row.id !== "string" ||
      row.id.trim().length === 0 ||
      typeof row.code !== "string" ||
      row.code.trim().length === 0 ||
      typeof row.name !== "string" ||
      row.name.trim().length === 0 ||
      typeof row.active !== "boolean"
    ) {
      throw new Error("ข้อมูลผู้ขายไม่ถูกต้อง กรุณาตรวจสอบข้อมูลตั้งค่า");
    }

    if (seenIds.has(row.id)) continue;
    seenIds.add(row.id);

    suppliers.push({
      id: row.id,
      code: row.code,
      name: row.name,
      active: row.active,
    });
  }

  return suppliers.sort(
    (left, right) =>
      left.code.localeCompare(right.code, "th") ||
      left.name.localeCompare(right.name, "th"),
  );
}

export async function loadSupplierChoices(
  signal: AbortSignal,
): Promise<SupplierChoice[]> {
  const response = await businessFetch(MASTER_API, {
    method: "GET",
    credentials: "same-origin",
    cache: "no-store",
    signal,
  });

  if (response.status === 401 || response.status === 403) {
    throw new Error("กรุณาตรวจสอบการเข้าสู่ระบบและสิทธิ์อ่านข้อมูลผู้ขาย");
  }

  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error("โหลดข้อมูลผู้ขายไม่สำเร็จ กรุณาลองใหม่");
  }

  return readSupplierChoices(payload);
}

export function useSupplierMaster() {
  const [supplierLoad, setSupplierLoad] = useState<SupplierLoadState>({
    status: "loading",
  });
  const [supplierReload, setSupplierReload] = useState(0);

  useEffect(() => {
    const controller = new AbortController();

    void loadSupplierChoices(controller.signal)
      .then((suppliers) => {
        if (!controller.signal.aborted) {
          setSupplierLoad({ status: "ready", suppliers });
        }
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) {
          setSupplierLoad({
            status: "error",
            message:
              cause instanceof Error
                ? cause.message
                : "โหลดข้อมูลผู้ขายไม่สำเร็จ",
          });
        }
      });

    return () => controller.abort();
  }, [supplierReload]);

  const { suppliers, activeSuppliers } = useMemo(() => {
    const suppliers =
      supplierLoad.status === "ready" ? supplierLoad.suppliers : [];
    const activeSuppliers = suppliers.filter((supplier) => supplier.active);
    return { suppliers, activeSuppliers };
  }, [supplierLoad]);

  function reloadSuppliers() {
    setSupplierLoad({ status: "loading" });
    setSupplierReload((previous) => previous + 1);
  }

  return { supplierLoad, suppliers, activeSuppliers, reloadSuppliers };
}
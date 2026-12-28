"use client";
import { businessFetch } from "@/src/lib/factory-path";

import { useEffect, useState } from "react";
import type { PaperRawMaterial } from "./paper-domain";

const ENDPOINT = "/api/qc-raw-material-paper/materials";

export type PaperRawMaterialLoadState =
  | { status: "loading" }
  | { status: "ready"; materials: PaperRawMaterial[] }
  | { status: "error"; message: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readRawMaterials(payload: unknown): PaperRawMaterial[] {
  if (!isRecord(payload) || payload.ok !== true || !Array.isArray(payload.data)) {
    throw new Error("ข้อมูลรหัสวัตถุดิบตอบกลับไม่ถูกต้อง");
  }
  const materials: PaperRawMaterial[] = [];
  for (const row of payload.data) {
    if (
      !isRecord(row) ||
      typeof row.code !== "string" ||
      typeof row.name !== "string"
    ) {
      throw new Error("ข้อมูลรหัสวัตถุดิบตอบกลับไม่ถูกต้อง");
    }
    const code = row.code.trim();
    const name = row.name.trim();
    if (!code || !name) continue;
    materials.push({
      code,
      name,
      categoryCode:
        typeof row.categoryCode === "string" ? row.categoryCode.trim() : "",
      categoryName:
        typeof row.categoryName === "string" ? row.categoryName.trim() : "",
    });
  }
  return materials;
}

export function usePaperRawMaterials() {
  const [materialLoad, setMaterialLoad] = useState<PaperRawMaterialLoadState>({
    status: "loading",
  });
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    businessFetch(ENDPOINT, {
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        if (response.status === 401 || response.status === 403) {
          throw new Error("กรุณาตรวจสอบการเข้าสู่ระบบและสิทธิ์อ่านรหัสวัตถุดิบ");
        }
        const payload: unknown = await response.json().catch(() => null);
        if (!response.ok) {
          const message =
            isRecord(payload) && typeof payload.message === "string"
              ? payload.message
              : "โหลดรหัสวัตถุดิบไม่สำเร็จ กรุณาลองใหม่";
          throw new Error(message);
        }
        return readRawMaterials(payload);
      })
      .then((materials) => {
        if (!controller.signal.aborted) {
          setMaterialLoad({ status: "ready", materials });
        }
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) {
          setMaterialLoad({
            status: "error",
            message:
              cause instanceof Error
                ? cause.message
                : "โหลดรหัสวัตถุดิบไม่สำเร็จ",
          });
        }
      });
    return () => controller.abort();
  }, [reloadToken]);

  const materials = materialLoad.status === "ready" ? materialLoad.materials : [];

  function reloadMaterials() {
    setMaterialLoad({ status: "loading" });
    setReloadToken((value) => value + 1);
  }

  return { materialLoad, materials, reloadMaterials };
}
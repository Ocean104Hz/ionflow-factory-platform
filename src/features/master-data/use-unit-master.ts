"use client";
import { businessFetch } from "@/src/lib/factory-path";

import { useEffect, useMemo, useState } from "react";

import type { MasterRow, MasterSnapshot } from "./master-domain";

const MASTER_API = "/api/settings/masters";
export const MASTER_UNIT_PREFIX = "master:";

export type UnitChoice = Pick<
  MasterRow,
  "id" | "code" | "name" | "active" | "aliases"
>;

export type UnitReference = MasterSnapshot & { kind: "units" };

export type UnitLoadState =
  | { status: "loading" }
  | { status: "ready"; units: UnitChoice[] }
  | { status: "error"; message: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Match the unit master's text constraints without normalizing source text. */
function isUnitReferenceText(value: unknown): value is string {
  if (
    typeof value !== "string" ||
    value.trim().length === 0 ||
    value.trim().length > 100
  ) {
    return false;
  }

  for (const character of value) {
    const code = character.codePointAt(0) ?? 0;
    if (
      code <= 0x1f ||
      code === 0x7f ||
      (code >= 0xd800 && code <= 0xdfff)
    ) {
      return false;
    }
  }

  return true;
}

/** Structural validation only; the server must verify the actual master. */
export function isUnitReference(
  value: unknown,
): value is UnitReference {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }

  const reference = value as Record<string, unknown>;
  return (
    Object.keys(reference).length === 5 &&
    ["kind", "id", "code", "name", "value"].every((key) =>
      Object.hasOwn(reference, key),
    ) &&
    reference.kind === "units" &&
    typeof reference.id === "string" &&
    /^[A-Za-z0-9_-]{1,100}$/.test(reference.id) &&
    typeof reference.code === "string" &&
    /^[A-Z0-9_-]{1,30}$/i.test(reference.code) &&
    isUnitReferenceText(reference.name) &&
    isUnitReferenceText(reference.value)
  );
}

export function normalizeUnit(value: string): string {
  return value.trim().toLocaleLowerCase("th");
}

export function readUnitChoices(payload: unknown): UnitChoice[] {
  if (
    !isRecord(payload) ||
    payload.ok !== true ||
    !isRecord(payload.data) ||
    !Array.isArray(payload.data.rows)
  ) {
    throw new Error("ข้อมูล Master หน่วยนับตอบกลับไม่ถูกต้อง");
  }

  const units: UnitChoice[] = [];
  const ids = new Set<string>();
  const codes = new Set<string>();
  const rows: unknown[] = payload.data.rows;

  for (const row of rows) {
    if (!isRecord(row) || typeof row.kind !== "string") {
      throw new Error("ข้อมูล Master ตอบกลับไม่ถูกต้อง");
    }
    if (row.kind !== "units") continue;

    const reference = {
      kind: "units",
      id: row.id,
      code: row.code,
      name: row.name,
      value: row.name,
    };

    if (
      !isUnitReference(reference) ||
      typeof row.active !== "boolean" ||
      !Array.isArray(row.aliases) ||
      !row.aliases.every((alias: unknown): alias is string =>
        isUnitReference({ ...reference, value: alias }),
      ) ||
      ids.has(reference.id) ||
      codes.has(normalizeUnit(reference.code))
    ) {
      throw new Error(
        "ข้อมูล Master หน่วยนับไม่ถูกต้อง กรุณาตรวจสอบข้อมูลตั้งค่า",
      );
    }

    ids.add(reference.id);
    codes.add(normalizeUnit(reference.code));
    units.push({
      id: reference.id,
      code: reference.code,
      name: reference.name,
      active: row.active,
      aliases: [...row.aliases],
    });
  }

  return units.sort(
    (left, right) =>
      left.name.localeCompare(right.name, "th") ||
      left.code.localeCompare(right.code),
  );
}

export async function loadUnitChoices(signal: AbortSignal): Promise<UnitChoice[]> {
  const response = await businessFetch(MASTER_API, {
    method: "GET",
    credentials: "same-origin",
    cache: "no-store",
    signal,
  });

  if (response.status === 401 || response.status === 403) {
    throw new Error("กรุณาตรวจสอบการเข้าสู่ระบบและสิทธิ์อ่าน Master หน่วยนับ");
  }

  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error("โหลด Master หน่วยนับไม่สำเร็จ กรุณาลองใหม่");
  }

  return readUnitChoices(payload);
}

/** Resolve one active master by its exact normalized name or alias.
 * Inactive rows still participate in ambiguity checks, as on the server.
 * A repeated alias on the same row is not a second match.
 */
export function findUnitByValue(
  value: string,
  units: readonly UnitChoice[],
): UnitChoice | undefined {
  if (!isUnitReferenceText(value)) return undefined;

  const key = normalizeUnit(value);
  const matches = units.filter((candidate) =>
    [candidate.name, ...candidate.aliases].some(
      (name) => normalizeUnit(name) === key,
    ),
  );
  const match = matches[0];
  return matches.length === 1 && match?.active ? match : undefined;
}

export function canSelectUnit(
  unit: UnitChoice,
  units: readonly UnitChoice[],
): boolean {
  return unit.active && findUnitByValue(unit.name, units)?.id === unit.id;
}

/** Read-only hook. Each mounted form fetches current master data independently.
 * Keep form-specific rules (required/optional, historical units) in the form.
 */
export function useUnitMaster() {
  const [unitLoad, setUnitLoad] = useState<UnitLoadState>({
    status: "loading",
  });
  const [unitReload, setUnitReload] = useState(0);

  useEffect(() => {
    const controller = new AbortController();

    void loadUnitChoices(controller.signal)
      .then((units) => {
        if (!controller.signal.aborted) {
          setUnitLoad({ status: "ready", units });
        }
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) {
          setUnitLoad({
            status: "error",
            message:
              cause instanceof Error
                ? cause.message
                : "โหลด Master หน่วยนับไม่สำเร็จ",
          });
        }
      });

    return () => controller.abort();
  }, [unitReload]);

  const { units, activeUnits, selectableUnits } = useMemo(() => {
    const units = unitLoad.status === "ready" ? unitLoad.units : [];
    const activeUnits = units.filter((unit) => unit.active);
    const selectableUnits = activeUnits.filter((unit) =>
      canSelectUnit(unit, units),
    );
    return { units, activeUnits, selectableUnits };
  }, [unitLoad]);

  function reloadUnits() {
    setUnitLoad({ status: "loading" });
    setUnitReload((previous) => previous + 1);
  }

  return { unitLoad, units, activeUnits, selectableUnits, reloadUnits };
}

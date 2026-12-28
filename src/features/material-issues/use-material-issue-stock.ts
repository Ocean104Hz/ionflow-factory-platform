"use client";

import { businessFetch } from "@/src/lib/factory-path";
import { useEffect, useState } from "react";
import type { MaterialIssueStock } from "./material-issue-domain";

type State = { stock: MaterialIssueStock | null; error: string };

/** Loads the current stock each time a picker opens. */
export function useMaterialIssueStock(type: "materials" | "products") {
  const [state, setState] = useState<State>({ stock: null, error: "" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await businessFetch(`/api/material-issues/stock?type=${type}`, { cache: "no-store", signal: controller.signal });
        const body = (await response.json().catch(() => null)) as { ok?: boolean; data?: MaterialIssueStock; message?: string } | null;
        if (!response.ok || !body?.ok || !body.data) throw new Error(body?.message || "โหลดข้อมูลสต็อกไม่สำเร็จ กรุณาลองใหม่");
        if (!controller.signal.aborted) setState({ stock: body.data, error: "" });
      } catch (error) {
        if (!controller.signal.aborted) setState({ stock: null, error: error instanceof Error ? error.message : "โหลดข้อมูลสต็อกไม่สำเร็จ กรุณาลองใหม่" });
      }
    }
    void load();
    return () => controller.abort();
  }, [type, attempt]);

  return {
    ...state,
    loading: !state.stock && !state.error,
    retry: () => {
      setState({ stock: null, error: "" });
      setAttempt((value) => value + 1);
    },
  };
}

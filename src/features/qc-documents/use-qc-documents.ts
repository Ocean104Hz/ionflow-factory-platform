"use client";
import { businessFetch } from "@/src/lib/factory-path";

import { useEffect, useRef, useState } from "react";
import { readFactoryCsrfToken } from "@/src/components/factory/use-settings-postgres";
import { prepareSampleLogAttachments } from "../sample_submission_log/submission_log_attachment_client";
import type { SampleLogAttachment } from "../sample_submission_log/submission_log_attachment_contract";
import type { QcKind, QcSnapshot } from "@/src/server/qc-documents";

export function useQcDocuments<T extends { id: string }>(kind: QcKind) {
  const [data, setData] = useState<QcSnapshot<T>>({ records: [], versions: {} });
  const [loadError, setLoadError] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const writing = useRef(false);

  async function request<R>(command?: object, signal?: AbortSignal, endpoint = `/api/qc-documents?kind=${kind}`): Promise<R> {
    const response = await businessFetch(endpoint, {
      cache: "no-store", signal,
      ...(command ? { method: "POST", headers: { "Content-Type": "application/json", "x-csrf-token": await readFactoryCsrfToken() }, body: JSON.stringify(command) } : {}),
    });
    const result = await response.json().catch(() => null);
    if (!response.ok || !result?.ok) throw new Error(result?.message || "เชื่อมฐานข้อมูล QC ไม่สำเร็จ");
    return result.data as R;
  }

  useEffect(() => {
    const controller = new AbortController();
    request<QcSnapshot<T>>(undefined, controller.signal)
      .then(setData)
      .catch((error: unknown) => { if (!controller.signal.aborted) setLoadError(error instanceof Error ? error.message : "โหลดข้อมูล QC ไม่สำเร็จ"); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
    // The module is fixed for the lifetime of its workspace.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind]);

  async function write(command: object | (() => Promise<object>), endpoint?: string) {
    if (loading || loadError || writing.current) throw new Error(loadError || "กำลังโหลดหรือบันทึกข้อมูล กรุณารอสักครู่");
    writing.current = true;
    setBusy(true);
    try { return await request<{ saved: T; version: number } | null>(typeof command === "function" ? await command() : command, undefined, endpoint); }
    finally { writing.current = false; setBusy(false); }
  }

  return {
    records: data.records, loading, loadError, busy,
    async persist(document: T, numberReservationId?: string) {
      const version = document.id ? data.versions[document.id] : null;
      const sample = document as T & { attachments?: SampleLogAttachment[] };
      const result = kind === "sample_submission_log" && sample.attachments !== undefined
        ? await write(() => prepareSampleLogAttachments(sample, version, numberReservationId), "/api/sample-submission-log/attachments")
        : await write({ action: "save", document, version, ...(numberReservationId ? { numberReservationId } : {}) });
      if (!result) throw new Error("ระบบไม่คืนเอกสารที่บันทึก");
      const { saved, version: savedVersion } = result;
      setData(current => ({
        records: [saved, ...current.records.filter(row => row.id !== saved.id)],
        versions: { ...current.versions, [saved.id]: savedVersion },
      }));
      return saved;
    },
    async remove(id: string) {
      await write({ action: "delete", id, version: data.versions[id] });
      setData(current => ({ ...current, records: current.records.filter(row => row.id !== id) }));
    },
  };
}

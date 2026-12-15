"use client";
import { useState, useEffect, useRef, useId } from "react";
import { Button } from "@/src/components/ui/button";
import { Input } from "@/src/components/ui/input";
import { Label } from "@/src/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/src/components/ui/select";

type Option = { id: string; code: string; name: string };
import type { WarehouseSnapshot } from "@/src/server/factories/master-reference";
import { useScopedRequest } from "./scoped-provider";
async function lookup<T>(
  send: ReturnType<typeof useScopedRequest>,
  factoryId: string,
  params: Record<string, string>,
  signal: AbortSignal,
): Promise<T> {
  const response = await send(
    "/api/factory-workspace/" +
      factoryId +
      "/pr-warehouses?" +
      new URLSearchParams(params),
    { cache: "no-store", signal },
  );
  const result = await response.json();
  if (!response.ok || !result.ok)
    throw Error(result.message || "ตรวจสอบคลังไม่สำเร็จ");
  return result.data;
}
export function PrWarehouseSelector({
  factoryId,
  onReference,
}: {
  factoryId: string;
  onReference: (snapshot?: WarehouseSnapshot) => void;
}) {
  const send = useScopedRequest();
  const inputId = useId();
  const [retry, setRetry] = useState(0);
  const [query, setQuery] = useState("");
  const [options, setOptions] = useState<Option[]>();
  const [id, setId] = useState("");

  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const check = useRef<AbortController | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      lookup<Option[]>(send, factoryId, { search: query }, controller.signal)
        .then((rows) => {
          if (!controller.signal.aborted) setOptions(rows);
        })
        .catch(() => {
          if (!controller.signal.aborted)
            setError("โหลดคลังไม่สำเร็จ กรุณาลองใหม่");
        });
    }, 200);
    return () => {
      clearTimeout(timer);
      controller.abort();
      check.current?.abort();
    };
  }, [factoryId, query, retry, send]);
  function select(next: string) {
    check.current?.abort();
    setId(next);
    onReference(undefined);
    setPending(false);
    setError("");
  }
  async function validate() {
    const controller = new AbortController();
    check.current = controller;
    onReference(undefined);
    setPending(true);
    setError("");
    try {
      const row = await lookup<WarehouseSnapshot>(
        send,
        factoryId,
        { factoryId, id },
        controller.signal,
      );
      if (!controller.signal.aborted) onReference(row);
    } catch (e) {
      if (!controller.signal.aborted) {
        setError(e instanceof Error ? e.message : "ตรวจสอบไม่สำเร็จ");
        setId("");
        setOptions([]);
      }
    } finally {
      if (!controller.signal.aborted) setPending(false);
    }
  }
  return (
    <>
      <Input
        type="search"
        aria-label="ค้นหาคลัง"
        placeholder="ค้นหาคลังด้วยชื่อหรือรหัส"
        maxLength={100}
        value={query}
        onChange={(e) => {
          select("");
          setOptions(undefined);
          setQuery(e.target.value);
        }}
      />
      <Label htmlFor={inputId}>คลังสินค้า</Label>
      <Select value={id} onValueChange={select} disabled={!options?.length}>
        <SelectTrigger className="w-full min-w-0" id={inputId}>
          <SelectValue
            placeholder={
              !options
                ? "กำลังโหลด…"
                : options.length
                  ? "เลือกคลังสินค้า"
                  : "ไม่พบคลังที่เปิดใช้งาน"
            }
          />
        </SelectTrigger>
        <SelectContent>
          {options?.map((o) => (
            <SelectItem value={o.id} key={o.id}>
              {o.code} · {o.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Button type="button" disabled={!id || pending} onClick={validate}>
        {pending ? "กำลังตรวจสอบ…" : "ตรวจสอบคลัง"}
      </Button>
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      {error && (
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            select("");
            setOptions(undefined);
            setRetry((n) => n + 1);
          }}
        >
          โหลดตัวเลือกใหม่
        </Button>
      )}
    </>
  );
}
export function WarehouseReference({ factoryId }: { factoryId: string }) {
  const [snapshot, setSnapshot] = useState<WarehouseSnapshot>();
  return (
    <section className="grid min-w-0 gap-3 rounded-xl border bg-muted/30 p-4">
      <h2 className="font-semibold">ทดลองอ้างอิงคลัง PR</h2>
      <p className="text-sm text-muted-foreground">
        ตรวจสอบข้อมูลอ้างอิงเท่านั้น ไม่มีการบันทึกใบ PR หรือจองเลขเอกสาร
      </p>
      <PrWarehouseSelector
        key={factoryId}
        factoryId={factoryId}
        onReference={setSnapshot}
      />
      {snapshot?.factoryId === factoryId && (
        <p role="status" className="text-sm [overflow-wrap:anywhere]">
          ข้อมูลอ้างอิงจากเซิร์ฟเวอร์ · {snapshot.code} · {snapshot.name}
          <br />
          ID {snapshot.id} · โรงงาน {snapshot.factoryId}
          <br />
          รุ่น {snapshot.revision} · สถานที่ {snapshot.site?.name ?? "ไม่ระบุ"}
          {snapshot.site && !snapshot.site.active && " (ปิดใช้งาน)"}
        </p>
      )}
    </section>
  );
}

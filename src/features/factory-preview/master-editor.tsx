"use client";
import { useState, useEffect } from "react";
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

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogFooter,
} from "@/src/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogFooter,
} from "@/src/components/ui/alert-dialog";
import { Switch } from "@/src/components/ui/switch";
import { readFactoryCsrfToken } from "@/src/components/factory/use-settings-postgres";
import type { MasterResult } from "@/src/server/factories/master-pilot";

import { useScopedRequest } from "./scoped-provider";
async function request<T>(
  send: ReturnType<typeof useScopedRequest>,
  factory: string,
  path = "",
  init?: RequestInit,
): Promise<T> {
  const response = await send(
    "/api/factory-workspace/" + factory + "/masters" + path,
    { cache: "no-store", ...init },
  );
  const result = await response.json();
  if (!response.ok || !result.ok)
    throw Error(result.message || "ไม่สามารถโหลดข้อมูล");
  return result.data;
}
type EventRow = {
  actor: string;
  id: string;
  kind: string;
  action: string;
  after: { name: string; code: string; revision: string };
  time: string;
};
export function MasterHistory({ factoryId }: { factoryId: string }) {
  const send = useScopedRequest();
  const [open, setOpen] = useState(false);
  const [events, setEvents] = useState<EventRow[]>();
  const [error, setError] = useState(false);
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    request<EventRow[]>(send, factoryId, "/history", {
      signal: controller.signal,
    })
      .then((rows) => {
        if (!controller.signal.aborted) setEvents(rows);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      });
    return () => controller.abort();
  }, [factoryId, open, send]);
  return (
    <>
      <Button
        size="sm"
        variant="outline"
        onClick={() => {
          setEvents(undefined);
          setError(false);
          setOpen(true);
        }}
      >
        ประวัติการแก้ไข
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogTitle>ประวัติการแก้ไข</DialogTitle>
          <DialogDescription>50 รายการล่าสุดในโรงงานนี้</DialogDescription>
          <div className="max-h-[60vh] overflow-auto text-sm">
            {error ? (
              <p role="alert">โหลดประวัติไม่สำเร็จ</p>
            ) : !events ? (
              "กำลังโหลด…"
            ) : !events.length ? (
              "ยังไม่มีประวัติ"
            ) : (
              events.map((e) => (
                <div
                  className="border-b py-3 [overflow-wrap:anywhere]"
                  key={e.id + ":" + e.after.revision}
                >
                  <strong>
                    {e.after.code} · {e.after.name}
                  </strong>{" "}
                  ·{" "}
                  {
                    (
                      {
                        create: "เพิ่ม",
                        update: "แก้ไข",
                        activate: "เปิดใช้งาน",
                        deactivate: "ปิดใช้งาน",
                      } as Record<string, string>
                    )[e.action]
                  }
                  <p className="text-muted-foreground">
                    ครั้งที่ {e.after.revision} · ผู้ใช้ {e.actor} ·{" "}
                    {new Date(e.time).toLocaleString("th-TH")}
                  </p>
                </div>
              ))
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function MasterEditor({
  factoryId,
  row,
  sites,
  warehouses,
  close,
  saved,
}: {
  factoryId: string;
  row: MasterResult | null;
  sites: MasterResult[];
  warehouses: boolean;
  close: () => void;
  saved: (rows: MasterResult[]) => void;
}) {
  const send = useScopedRequest();
  const [name, setName] = useState(row?.name ?? "");
  const [code, setCode] = useState(row?.code ?? "");
  const [active, setActive] = useState(row?.active ?? true);
  const [parentId, setParent] = useState(row?.site?.id ?? "");
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(false);
  async function save() {
    if (busy) return;
    setBusy(true);
    setError("");
    let committed = false;
    try {
      await request(
        send,
        factoryId,
        row ? "/" + encodeURIComponent(row.id) : "",
        {
          method: row ? "PATCH" : "POST",
          headers: {
            "Content-Type": "application/json",
            "x-csrf-token": await readFactoryCsrfToken(),
          },
          body: JSON.stringify({
            name,
            active,
            parentId,
            ...(row
              ? { revision: row.revision }
              : { kind: warehouses ? "warehouses" : "sites", code }),
          }),
        },
      );
      committed = true;
      saved(await request<MasterResult[]>(send, factoryId));
    } catch (e) {
      const message = e instanceof Error ? e.message : "บันทึกไม่สำเร็จ";
      setError(committed ? "บันทึกแล้ว กรุณาโหลดใหม่" : message);
      setRefresh(committed || message.includes("โหลดใหม่"));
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
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogTitle>
          {row ? "แก้ไข" : "เพิ่ม"}
          {warehouses ? "คลังสินค้า" : "สถานที่"}
        </DialogTitle>
        <DialogDescription>
          รหัสเปลี่ยนไม่ได้หลังบันทึก ข้อมูลนี้ใช้ในฐานทดสอบเท่านั้น
        </DialogDescription>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (row?.active && !active) setConfirm(true);
            else void save();
          }}
        >
          <Label htmlFor="master-code">รหัส</Label>
          <Input
            id="master-code"
            required
            maxLength={30}
            pattern="[a-zA-Z0-9_\-]+"
            disabled={!!row || busy}
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
          />
          <Label htmlFor="master-name">ชื่อ</Label>
          <Input
            id="master-name"
            required
            disabled={busy}
            maxLength={100}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          {warehouses && (
            <>
              <Label htmlFor="parent-site">สถานที่ต้นสังกัด</Label>
              <Select
                disabled={busy}
                value={parentId || ":none"}
                onValueChange={(v) => setParent(v === ":none" ? "" : v)}
              >
                <SelectTrigger id="parent-site" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value=":none">ไม่ระบุสถานที่</SelectItem>
                  {sites
                    .filter((s) => s.active || s.id === row?.site?.id)
                    .map((s) => (
                      <SelectItem disabled={!s.active} value={s.id} key={s.id}>
                        {s.code} · {s.name}
                        {!s.active && " (ปิดใช้งาน)"}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
              {row && parentId !== (row.site?.id ?? "") && (
                <p className="text-sm text-muted-foreground">
                  การเปลี่ยนสถานที่มีผลกับทะเบียนนี้เท่านั้น
                  เอกสารเดิมจะคงข้อมูลเดิม
                </p>
              )}
            </>
          )}
          <Label>
            <Switch
              checked={active}
              disabled={busy}
              onCheckedChange={setActive}
            />
            เปิดใช้งาน
          </Label>
          {error && (
            <p role="alert" className="text-destructive text-sm">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={close}
            >
              ยกเลิก
            </Button>
            {refresh ? (
              <Button type="button" onClick={() => window.location.reload()}>
                โหลดใหม่
              </Button>
            ) : (
              <Button disabled={busy} type="submit">
                {busy ? "กำลังบันทึก…" : "บันทึก"}
              </Button>
            )}
          </DialogFooter>
        </form>
        <AlertDialog open={confirm} onOpenChange={setConfirm}>
          <AlertDialogContent>
            <AlertDialogTitle>ปิดใช้งาน {code}?</AlertDialogTitle>
            <AlertDialogDescription>
              {warehouses
                ? "คลังจะหายจากตัวเลือก PR ครั้งถัดไป"
                : "คลังที่ผูกไว้ยังคงอ้างถึงสถานที่นี้ แต่เลือกใหม่ไม่ได้"}
            </AlertDialogDescription>
            <AlertDialogFooter>
              <AlertDialogCancel>ยกเลิก</AlertDialogCancel>
              <AlertDialogAction onClick={() => void save()}>
                ยืนยันปิดใช้งาน
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </DialogContent>
    </Dialog>
  );
}

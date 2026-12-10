"use client";

import { useId, useState } from "react";
import { Input } from "@/src/components/ui/input";
import { Label } from "@/src/components/ui/label";
import { choices, type MasterSnapshot } from "../master-data/master-domain";
import { useMasterData } from "../master-data/master-provider";
import { PurchasingPickerDialog, PurchasingSearchButton } from "./purchasing-ui";

// Same value/snapshot contract as MasterSelect; only the presentation is changed.
export function PurchasingMasterPicker({ kind, label, value, onChange, reference, code = false, filter, optional = true }: {
  kind: MasterSnapshot["kind"]; label: string; value: string; onChange: (value: string, ref?: MasterSnapshot) => void; reference?: MasterSnapshot; code?: boolean; filter?: (id: string) => boolean; optional?: boolean;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const { state, loading, loadError } = useMasterData();
  const rows = choices(state, kind).filter(row => !filter || filter(row.id));
  const match = reference && reference.value === value
    ? rows.find(row => row.id === reference.id)
    : rows.find(row => (code ? row.code : row.name) === value || ("aliases" in row && Array.isArray(row.aliases) && row.aliases.includes(value)));
  const stale = Boolean(value && (!match || (code ? match.code : match.name) !== value));
  return <div className="grid min-w-0 gap-2">
    <Label htmlFor={id}>{label}</Label><div className="flex min-w-0 items-center gap-2"><Input id={id} value={value} readOnly placeholder={loading ? "กำลังโหลดข้อมูล…" : "เลือกข้อมูล"} title={match ? `${match.code} · ${match.name}` : value} /><PurchasingSearchButton label={`ค้นหา${label}`} onClick={() => setOpen(true)} disabled={loading || Boolean(loadError)} /></div>
    {loadError && <p role="alert" className="text-xs text-danger">{loadError}</p>}
    {stale && <p className="text-xs text-muted-foreground">เก็บค่าเดิมไว้ · หากต้องเปลี่ยน ให้เลือกข้อมูลที่เปิดใช้งาน</p>}
    {open && <PurchasingPickerDialog title={`เลือก${label}`} description="ดึงข้อมูลที่เปิดใช้งานจากการตั้งค่าระบบ Nan" rows={rows} loading={loading} error={loadError} selectedId={match?.id} onClose={() => setOpen(false)} onClear={optional ? () => { onChange(""); setOpen(false); } : undefined} onSelect={row => { const next = code ? row.code : row.name; onChange(next, { id: row.id, kind, code: row.code, name: row.name, value: next }); setOpen(false); }} />}
  </div>;
}

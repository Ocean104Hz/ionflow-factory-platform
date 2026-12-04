"use client";

import { useState } from "react";
import { Button } from "@/src/components/ui/button";
import { Input } from "@/src/components/ui/input";
import { Label } from "@/src/components/ui/label";
import { usePR } from "../purchase-requisitions/pr-provider";
import { PurchasingLookupField, PurchasingPickerDialog } from "../purchasing/purchasing-ui";
import { inspectionReferenceRows } from "./inspection-purchasing-reference-domain";

export function InspectionPurchasingReference({ value, invalid, readOnly, onChange }: {
  value: string; invalid: boolean; readOnly: boolean; onChange: (value: string) => void;
}) {
  const { prs, pos, user, loading, loadError } = usePR();
  const canPR = user.modules.includes("pr");
  const canPO = user.modules.includes("purchase_orders");
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<"pr" | "po">(canPR ? "pr" : "po");
  const [manual, setManual] = useState("");
  const allowed = kind === "pr" ? canPR : canPO;
  const rows = allowed ? inspectionReferenceRows(prs, pos, kind) : [];
  function choose(number: string) {
    if (readOnly) return;
    onChange(number);
    setOpen(false);
  }
  return <div className="grid min-w-0 gap-2">
    <Label htmlFor="inspection-doc_no">เลขที่ PR/PO <span className="text-danger">*</span></Label>
    {readOnly ? <Input id="inspection-doc_no" value={value} readOnly /> :
      <PurchasingLookupField id="inspection-doc_no" value={value} placeholder="คลิกเพื่อค้นหา PR/PO" invalid={invalid}
        onClick={() => { setManual(value); setOpen(true); }} />}
    {open && !readOnly && <PurchasingPickerDialog title="ค้นหาเอกสาร PR/PO" description="เลือกเลขเอกสารจากระบบจัดซื้อ หรือกรอกเลขอ้างอิงเดิม"
      rows={rows} loading={allowed && loading} error={allowed ? loadError : "คุณไม่มีสิทธิ์ดูเอกสารประเภทนี้"}
      selectedId={rows.find(row => row.code === value)?.id} onClose={() => setOpen(false)} onSelect={row => choose(row.code)}
      extraControls={<div className="grid shrink-0 gap-3">
        <div className="flex gap-2" role="group" aria-label="ประเภทเอกสาร">
          <Button type="button" variant={kind === "pr" ? "default" : "outline"} aria-pressed={kind === "pr"} disabled={!canPR} onClick={() => setKind("pr")}>ใบขอซื้อ (PR)</Button>
          <Button type="button" variant={kind === "po" ? "default" : "outline"} aria-pressed={kind === "po"} disabled={!canPO} onClick={() => setKind("po")}>ใบสั่งซื้อ (PO)</Button>
        </div>
        <div className="grid gap-2"><Label htmlFor="inspection-manual-reference">กรอกเลขอ้างอิงเอง</Label>
          <div className="flex min-w-0 gap-2"><Input id="inspection-manual-reference" value={manual} maxLength={100} onChange={event => setManual(event.target.value)} />
            <Button type="button" variant="outline" onClick={() => choose(manual.trim())}>ใช้เลขนี้</Button></div>
        </div>
      </div>} />}
  </div>;
}

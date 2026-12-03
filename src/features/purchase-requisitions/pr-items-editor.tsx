"use client";

import type { Dispatch, SetStateAction } from "react";
import { Trash2 } from "lucide-react";
import { Button } from "@/src/components/ui/button";
import { Input } from "@/src/components/ui/input";
import { useMasterData } from "../master-data/master-provider";
import { PurchasingMasterPicker } from "../purchasing/purchasing-master-picker";
import { PurchasingLineTable, PurchasingCell } from "../purchasing/purchasing-ui";
import { lineAmounts, type PR, type PRItem } from "./pr-domain";
import { money } from "./pr-components";

const columns = [
  { label: "ลำดับ", width: 62 }, { label: "รหัสสินค้า / ค้นหา", width: 235 }, { label: "ชื่อสินค้า", width: 210 },
  { label: "รหัสผู้ขาย / ค้นหา", width: 230 }, { label: "ชื่อผู้ขาย", width: 200 }, { label: "ข้อมูลจำเพาะ", width: 185 },
  { label: "จำนวน", width: 120 }, { label: "ราคา/หน่วย", width: 135 }, { label: "ภาษี", width: 110 }, { label: "จำนวนเงิน", width: 145 },
  { label: "หน่วย", width: 155 }, { label: "หมายเหตุ", width: 185 }, { label: "จัดการ", width: 70 },
];

export function PRItemsEditor({ form, setForm }: { form: PR; setForm: Dispatch<SetStateAction<PR>> }) {
  const masters = useMasterData();
  const materials = masters.state.rows.filter(row => row.kind === "materials" && row.active);
  const updateItem = (id: string, patch: Partial<PRItem>) => setForm(current => ({ ...current, items: current.items.map(item => item.id === id ? { ...item, ...patch } : item) }));
  return <PurchasingLineTable label="รายการขอซื้อ" columns={columns} minWidth={2042}>
    {form.items.map((item, index) => {
      const amounts = lineAmounts(item, form.transactionType);
      const n = index + 1;
      return <tr key={item.id} className="hover:bg-muted/20">
        <PurchasingCell className="text-center tabular-nums">{n}</PurchasingCell>
        <PurchasingCell><PurchasingMasterPicker kind="materials" code label={`สินค้า รายการ ${n} *`} value={item.code} reference={form.masterRefs?.[`material:${item.id}`]} onChange={value => {
          const row = materials.find(material => material.code === value);
          const unit = masters.state.rows.find(master => master.id === row?.typeId && master.active);
          setForm(current => {
            const refs = { ...current.masterRefs };
            const key = `material:${item.id}`;
            if (row) refs[key] = { id: row.id, kind: row.kind, code: row.code, name: row.name, value: row.code };
            else delete refs[key];
            return { ...current, masterRefs: refs, items: current.items.map(line => line.id === item.id ? { ...line, code: row?.code ?? "", name: row?.name ?? "", unit: unit?.name ?? "" } : line) };
          });
        }} /></PurchasingCell>
        <PurchasingCell><Input aria-label={`ชื่อสินค้า รายการ ${n}`} value={item.name} readOnly /></PurchasingCell>
        <PurchasingCell><PurchasingMasterPicker kind="suppliers" code reference={form.masterRefs?.[`supplier:${item.id}`]} label={`ผู้ขาย รายการ ${n}`} value={item.supplierCode} onChange={(value, ref) => setForm(current => ({ ...current, items: current.items.map(r => r.id === item.id ? { ...r, supplierCode: value, supplierName: ref?.name ?? "" } : r), masterRefs: ref ? { ...current.masterRefs, [`supplier:${item.id}`]: ref } : current.masterRefs }))} /></PurchasingCell>
        <PurchasingCell><Input aria-label={`ชื่อผู้ขาย รายการ ${n}`} value={item.supplierName} readOnly /></PurchasingCell>
        <PurchasingCell><Input id={`${item.id}-spec`} aria-label={`สเปก รายการ ${n}`} value={item.specification} onChange={event => updateItem(item.id, { specification: event.target.value })} /></PurchasingCell>
        <PurchasingCell><Input id={`${item.id}-quantity`} aria-label={`จำนวน รายการ ${n} *`} type="number" min="0.0001" step="0.0001" className="text-right tabular-nums" value={Number.isFinite(item.quantity) ? item.quantity : ""} onChange={event => updateItem(item.id, { quantity: event.target.value === "" ? NaN : Number(event.target.value) })} /></PurchasingCell>
        <PurchasingCell><Input id={`${item.id}-price`} aria-label={`ราคา/หน่วย รายการ ${n}`} type="number" min="0" step="0.01" className="text-right tabular-nums" value={item.price ?? ""} onChange={event => updateItem(item.id, { price: event.target.value === "" ? null : Number(event.target.value) })} /></PurchasingCell>
        <PurchasingCell className="text-right tabular-nums">{money(amounts?.tax)}</PurchasingCell>
        <PurchasingCell className="text-right tabular-nums"><span className="font-semibold">{money(amounts?.subtotal)}</span><p className="text-xs text-muted-foreground">รวม {money(amounts?.total)}</p></PurchasingCell>
        <PurchasingCell><PurchasingMasterPicker kind="units" label={`หน่วย รายการ ${n}`} value={item.unit} reference={form.masterRefs?.[`unit:${item.id}`]} filter={id => materials.find(row => row.code === item.code)?.typeId === id} onChange={(unit, ref) => setForm(current => ({ ...current, items: current.items.map(r => r.id === item.id ? { ...r, unit } : r), masterRefs: ref ? { ...current.masterRefs, [`unit:${item.id}`]: ref } : current.masterRefs }))} /></PurchasingCell>
        <PurchasingCell><Input id={`${item.id}-remarks`} aria-label={`หมายเหตุ รายการ ${n}`} value={item.remarks} onChange={event => updateItem(item.id, { remarks: event.target.value })} /></PurchasingCell>
        <PurchasingCell><Button type="button" size="icon" variant="ghost" aria-label={`ลบรายการ ${n}`} disabled={form.items.length === 1} onClick={() => setForm(current => ({ ...current, items: current.items.filter(row => row.id !== item.id) }))}><Trash2 aria-hidden="true" /></Button></PurchasingCell>
      </tr>;
    })}
  </PurchasingLineTable>;
}

"use client";
import { DocumentEditBanner } from "@/src/components/factory/document-edit-banner";
import { ThaiDateInput } from "@/src/components/ui/thai-date-input";
import { useState } from "react";
import type { ProductionOrder, OrderItem } from "@/src/lib/mock-data";
import { Button } from "@/src/components/ui/button";
import { Input } from "@/src/components/ui/input";
import { Label } from "@/src/components/ui/label";
import { SectionCard, SelectField } from "@/src/components/factory/patterns";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/src/components/ui/alert-dialog";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/src/components/ui/dialog";
import { PurchasingLineTable, PurchasingCell, purchasingHeaderClass, purchasingDialogHeaderClass } from "../purchasing/purchasing-ui";
import { useProductionOrders } from "./production-orders-provider";

const blankItem = (): OrderItem => ({ sku: "", name: "", type: "", quantity: 0, unit: "", price: 0, note: "" });
function blank(): ProductionOrder {
  const now = new Date().toISOString();
  return { id: crypto.randomUUID(), number: "", salesOrder: "", company: "", customer: "", customerCode: "", source: "Sales Hub", date: now.slice(0,10), received: now, updated: now, revision: 1, warehouse: "", document: "รับข้อมูลแล้ว", material: "รอตรวจสอบวัตถุดิบ", approval: "รอการอนุมัติจากโรงงาน", production: "ยังไม่เริ่มผลิต", requestedDate: "", pickup: "", proposal: null, cancellation: null, items: [blankItem()], note: "" };
}
const labels = { number: "เลขที่คำสั่งการผลิต", salesOrder: "อ้างอิง Sales Order", company: "บริษัทต้นทาง", customer: "ลูกค้า", customerCode: "รหัสลูกค้าต้นทาง", warehouse: "ชื่อคลังเดิม (ยังไม่ใช่ Master ID)", date: "วันที่เอกสาร", requestedDate: "กำหนดผลิตเสร็จ", pickup: "วันเวลารับสินค้า", note: "หมายเหตุ" };
export function ProductionOrderEditor({ existing, onClose }: { existing?: ProductionOrder; onClose: () => void }) {
  const { save, busy, versions } = useProductionOrders();
  const [expectedVersion] = useState(() => existing ? versions[existing.id] : null);
  const [draft, setDraft] = useState(() => existing ? structuredClone(existing) : blank());
  const [keys, setKeys] = useState(() => draft.items.map(() => crypto.randomUUID()));
  const [error, setError] = useState("");
  const [discard, setDiscard] = useState(false);
  const locked = !!existing && (existing.production !== "ยังไม่เริ่มผลิต" || existing.document === "ยกเลิกแล้ว");
  return <><Dialog open onOpenChange={open => { if (!open && !busy) setDiscard(true); }}><DialogContent className="factory-itech-theme flex max-h-[94dvh] min-h-0 w-[min(96vw,1500px)] max-w-none flex-col overflow-hidden rounded-2xl sm:max-w-none [&>[data-slot=dialog-close]]:top-9 [&>[data-slot=dialog-close]]:right-9 [&>[data-slot=dialog-close]]:text-primary-foreground"><DialogHeader className={purchasingDialogHeaderClass}><DialogTitle>{existing ? "แก้ไขคำสั่ง Local" : "เพิ่มคำสั่งในฐานข้อมูล Local"}</DialogTitle><DialogDescription>บันทึกข้อมูลที่ระบุเอง ไม่ใช่การรับรองข้อมูลหรือส่งเอกสารไป Sales Hub / Datalink</DialogDescription></DialogHeader>
    {existing && <DocumentEditBanner documentNumber={existing.number} disabled={busy} onCancel={() => setDiscard(true)} />}
    <form className="min-h-0 flex-1 space-y-4 overflow-auto" onSubmit={async (event) => { event.preventDefault(); try { await save(draft, expectedVersion); onClose(); } catch (e) { setError(e instanceof Error ? e.message : "บันทึกไม่ได้"); } }}>
      <fieldset disabled={busy} className="space-y-4" aria-busy={busy}>
        <SectionCard title="ข้อมูลคำสั่งการผลิต">
        {existing ? <p className="text-sm">ต้นทางเดิม: {draft.source}</p> : <SelectField label="ต้นทางที่ระบุ" value={draft.source} onChange={(source) => setDraft({ ...draft, source: source as ProductionOrder["source"] })} options={[{ value: "Sales Hub", label: "Sales Hub" }, { value: "Datalink", label: "Datalink" }]} />}
        <div className={purchasingHeaderClass}>
          {(Object.keys(labels) as (keyof typeof labels)[]).map((key) => <div className="grid gap-2" key={key}><Label htmlFor={`po-${key}`}>{labels[key]}</Label>{["date", "requestedDate", "pickup"].includes(key) ? <ThaiDateInput id={`po-${key}`} disabled={!!existing && ["number","salesOrder","company","customerCode"].includes(key)} required={["number","company","customer","date","requestedDate","pickup"].includes(key)} type={key === "pickup" ? "datetime-local" : "date"} value={key === "pickup" ? draft.pickup.slice(0,16) : draft[key]} onValueChange={(nanDateValue) => setDraft({ ...draft, [key]: key === "pickup" && nanDateValue ? `${nanDateValue}:00+07:00` : nanDateValue })} /> : <Input id={`po-${key}`} disabled={!!existing && ["number","salesOrder","company","customerCode"].includes(key)} required={["number","company","customer","date","requestedDate","pickup"].includes(key)}
            type={key === "date" || key === "requestedDate" ? "date" : key === "pickup" ? "datetime-local" : "text"}
            value={key === "pickup" ? draft.pickup.slice(0,16) : draft[key]}
            onChange={(e) => setDraft({ ...draft, [key]: key === "pickup" && e.target.value ? `${e.target.value}:00+07:00` : e.target.value })} />}</div>)}
        </div>
        </SectionCard>
        <SectionCard title="รายการสินค้า" action={<Button type="button" variant="outline" disabled={locked} onClick={() => { setDraft({ ...draft, items: [...draft.items, blankItem()] }); setKeys([...keys, crypto.randomUUID()]); }}>เพิ่มรายการ</Button>}>
          <fieldset disabled={locked} className="min-w-0">
            <PurchasingLineTable label="รายการคำสั่งการผลิต" minWidth={1450} columns={[{label:"ลำดับ",width:65},{label:"SKU เดิม",width:180},{label:"ชื่อสินค้า",width:230},{label:"ประเภท",width:150},{label:"จำนวน",width:120},{label:"หน่วย",width:120},{label:"ราคา",width:130},{label:"หมายเหตุรายการ",width:260},{label:"จัดการ",width:120}]}>
              {draft.items.map((item,index) => <tr key={keys[index]}><PurchasingCell className="text-center">{index+1}</PurchasingCell>
                {(["sku","name","type","quantity","unit","price","note"] as const).map((key) => <PurchasingCell key={key}><Label htmlFor={`${keys[index]}-${key}`}>{{ sku: "SKU เดิม", name: "ชื่อสินค้า", type: "ประเภท", quantity: "จำนวน", unit: "หน่วย", price: "ราคา", note: "หมายเหตุรายการ" }[key]}</Label><Input id={`${keys[index]}-${key}`} required={["sku","name","quantity","unit"].includes(key)} type={key === "quantity" || key === "price" ? "number" : "text"} min={key === "quantity" ? "0.000001" : "0"} step="any" value={item[key]} onChange={(e) => setDraft({ ...draft, items: draft.items.map((row, i) => i === index ? { ...row, [key]: key === "quantity" || key === "price" ? Number(e.target.value) : e.target.value } : row) })} /></PurchasingCell>)}
                <PurchasingCell><Button type="button" variant="outline" disabled={locked || draft.items.length === 1} onClick={() => { setDraft({ ...draft, items: draft.items.filter((_, i) => i !== index) }); setKeys(keys.filter((_, i) => i !== index)); }}>ลบรายการ</Button></PurchasingCell>
              </tr>)}
            </PurchasingLineTable>
          </fieldset>
        </SectionCard>
        {error && <p role="alert" className="text-danger">{error}</p>}
        <div className="sticky bottom-0 z-20 flex justify-end gap-2 border-t bg-background py-3"><Button type="button" variant="outline" onClick={() => setDiscard(true)}>ยกเลิก</Button><Button type="submit" disabled={!!existing && existing.document === "ยกเลิกแล้ว"}>บันทึก PostgreSQL</Button></div>
      </fieldset>
    </form>
  </DialogContent></Dialog><AlertDialog open={discard} onOpenChange={setDiscard}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>ทิ้งการแก้ไขที่ยังไม่บันทึก?</AlertDialogTitle><AlertDialogDescription>ข้อมูลที่แก้ไขในคำสั่งการผลิตนี้จะไม่ถูกบันทึก</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>กลับไปแก้ไข</AlertDialogCancel><AlertDialogAction variant="destructive" onClick={onClose}>ทิ้งข้อมูล</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog></>;
}

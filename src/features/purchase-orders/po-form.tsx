"use client";
import { ThaiDateInput } from "@/src/components/ui/thai-date-input";
import { useEffect, useRef, type ReactNode } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/src/components/ui/button";
import { Input } from "@/src/components/ui/input";
import { Textarea } from "@/src/components/ui/textarea";
import { Label } from "@/src/components/ui/label";
import { SectionCard, SelectField } from "@/src/components/factory/patterns";
import { PurchasingLineTable, PurchasingCell, PurchasingSearchButton, purchasingHeaderClass } from "../purchasing/purchasing-ui";
import { blankItem, lineAmount, money, poTotals, type PurchaseOrder, type PoErrors, type PoItem } from "./po-domain";

const columns = [
  { label: "ลำดับ", width: 60 }, { label: "ค้นหา", width: 76 }, { label: "รหัสสินค้า", width: 175 }, { label: "ชื่อสินค้า", width: 220 },
  { label: "ข้อมูลจำเพาะ", width: 210 }, { label: "จำนวน", width: 125 }, { label: "ราคา/หน่วย", width: 140 }, { label: "ภาษี", width: 130 },
  { label: "จำนวนเงิน", width: 155 }, { label: "หน่วย", width: 190 }, { label: "วันจัดส่งสินค้า", width: 170 }, { label: "หมายเหตุ", width: 220 }, { label: "จัดการ", width: 76 },
];
export type PickerKind = "supplier" | "warehouse" | "material" | "unit" | "pr";
export function PoForm({ doc, errors, onChange, onSave, onCancel, onPick, onNumber, readOnly = false }: {
  doc: PurchaseOrder; errors: PoErrors; onChange: (doc: PurchaseOrder) => void;
  onSave: (submit: boolean) => void; onCancel: () => void;
  onPick: (kind: PickerKind, rowId?: string) => void; onNumber: () => void; readOnly?: boolean;
}) {
  const summaryRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (Object.keys(errors).length) summaryRef.current?.focus(); }, [errors]);
  const totals = poTotals(doc);
  function field(key: string, label: string, value: string, change: (value: string) => void, type = "text", multiline = false, immutable = false, action?: ReactNode, wide = false) {
    const props = { id: `po-${key}`, name: key, value, onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => change(e.target.value), readOnly: readOnly || immutable, "aria-invalid": !!errors[key], "aria-describedby": errors[key] ? `po-error-${key}` : undefined };
    const control = multiline ? <Textarea {...props} rows={2} /> : type === "date" ? <ThaiDateInput id={props.id} name={props.name} value={value} onValueChange={change} readOnly={props.readOnly} aria-invalid={props["aria-invalid"]} aria-describedby={props["aria-describedby"]} /> : <Input {...props} type={type} className={type === "number" ? "text-right tabular-nums" : undefined} step={type === "number" ? (key.endsWith(".ordered_qty") ? "0.0001" : key === "credit_days" ? "1" : "0.01") : undefined} min={type === "number" ? 0 : undefined} />;
    return <div className={`grid min-w-0 gap-2${wide ? " xl:col-span-2" : ""}`} key={key}><Label htmlFor={props.id}>{label}</Label><div className="flex min-w-0 flex-wrap items-start gap-2 sm:flex-nowrap"><div className="min-w-0 flex-1">{control}</div>{action}</div>{errors[key] && <p className="text-xs text-danger" id={`po-error-${key}`}>{errors[key]}</p>}</div>;
  }
  function header(key: keyof Pick<PurchaseOrder,"po_no" | "po_date" | "supplier_code_snapshot" | "supplier_name_snapshot" | "warehouse_code" | "warehouse_name" | "payment_term" | "credit_days" | "expected_delivery_date" | "request_ref_no" | "remarks">, label: string, type = "text", multiline = false, action?: ReactNode, wide = false) {
    return field(key, label, doc[key], (value) => onChange({ ...doc, [key]: value, ...(["supplier_code_snapshot","supplier_name_snapshot"].includes(key) ? { supplier_id: "" } : {}) }), type, multiline, ["po_no","request_ref_no","supplier_code_snapshot","supplier_name_snapshot","warehouse_code","warehouse_name"].includes(key), action, wide);
  }
  return <form noValidate className="min-w-0 space-y-5" onSubmit={(event) => { event.preventDefault(); onSave(false); }}>
    {!!Object.keys(errors).length && <div ref={summaryRef} tabIndex={-1} role="alert" className="rounded-lg border border-danger/30 bg-danger/5 p-4 text-sm text-danger"><p className="font-medium">กรุณาตรวจสอบข้อมูลก่อนบันทึก</p><ul className="mt-2 list-inside list-disc">{Object.entries(errors).map(([key,message]) => <li key={key}><a className="underline" href={`#po-${key}`}>{message}</a></li>)}</ul></div>}
    <SectionCard title="ข้อมูลใบสั่งซื้อ" subtitle="ช่อง * จำเป็นต้องกรอก">
      <fieldset disabled={readOnly} className={purchasingHeaderClass}>
        {header("po_date","วันที่เอกสาร *","date")}
        {header("po_no","เลขที่ PO *","text",false,!doc.id && !readOnly ? <Button type="button" variant="outline" className="shrink-0" onClick={onNumber}>สร้างเลข PO</Button> : undefined)}
        {header("supplier_code_snapshot","รหัสผู้ขาย","text",false,<PurchasingSearchButton label="เลือกผู้ขาย" onClick={() => onPick("supplier")} />)}
        {header("supplier_name_snapshot","ชื่อผู้ขาย *")}
        {header("warehouse_code","รหัสคลัง / Site","text",false,<PurchasingSearchButton label="เลือกคลัง" disabled={Boolean(doc.request_ref_id)} onClick={() => onPick("warehouse")} />)}
        {header("warehouse_name","สถานที่รับเข้า *")}
        {header("request_ref_no","อ้างอิง PR","text",false,<><PurchasingSearchButton label="เลือก PR" disabled={Boolean(doc.id)} onClick={() => onPick("pr")} /><Button type="button" variant="outline" className="shrink-0" disabled={!doc.request_ref_id || Boolean(doc.id)} onClick={() => onChange({ ...doc, request_ref_id: "", request_ref_no: "", items: doc.items.map((line) => ({ ...line, request_ref_item_id: "" })) })}>ล้าง</Button></>)}
        {header("expected_delivery_date","วันที่ส่งมอบ","date")}
        <SelectField label="สกุลเงิน" value={doc.currency_code} onChange={(currency_code) => onChange({ ...doc,currency_code })} options={["THB","USD","EUR"].map((value) => ({ value,label:value }))} />
        <SelectField label="ประเภทธุรกรรม / VAT" value={doc.vat_type} onChange={(vat_type) => onChange({ ...doc,vat_type:vat_type as PurchaseOrder["vat_type"] })} options={[{ value:"NON_VAT",label:"NON_VAT · ไม่มี VAT" },{ value:"VAT_EXCLUDED",label:"VAT_EXCLUDED · ไม่รวม VAT" },{ value:"VAT_INCLUDED",label:"VAT_INCLUDED · รวม VAT" }]} />
        {header("payment_term","เงื่อนไขชำระ")}{header("credit_days","เครดิตวัน","number")}
        {header("remarks","หมายเหตุเอกสาร","text",true,undefined,true)}
      </fieldset>
    </SectionCard>
    <SectionCard title="รายการสินค้า / วัตถุดิบ" subtitle="ราคากับจำนวนต้องมากกว่า 0 · ระบุภาษีเป็นจำนวนเงินตามต้นฉบับ ไม่คำนวณอัตรา VAT อัตโนมัติ" action={!readOnly && !doc.request_ref_id && <Button type="button" variant="outline" onClick={() => onChange({ ...doc, items:[...doc.items,blankItem(crypto.randomUUID())] })}><Plus aria-hidden="true" />เพิ่มรายการ</Button>}>
      <fieldset disabled={readOnly} className="min-w-0">
        <PurchasingLineTable label="รายการใบสั่งซื้อ" columns={columns} minWidth={1947}>{doc.items.map((row,index) => {
          const update = (key: keyof PoItem, value: string) => onChange({ ...doc, items: doc.items.map((item) => item.id === row.id ? { ...item,[key]:value, ...(["material_code_snapshot","material_name_snapshot"].includes(key) ? { raw_material_id:"" } : {}) } : item) });
          const f = (key: keyof PoItem,label: string,type = "text",multiline = false,action?: ReactNode) => field(`items.${row.id}.${key}`,`${label} · รายการ ${index+1}`,row[key] ?? "",(value) => update(key,value),type,multiline,["material_code_snapshot", "material_name_snapshot", "unit"].includes(key),action);
          return <tr key={row.id} className="hover:bg-muted/20" data-po-row={row.id}>
            <PurchasingCell className="text-center tabular-nums">{index+1}</PurchasingCell>
            <PurchasingCell><PurchasingSearchButton label={`เลือกวัตถุดิบ รายการ ${index+1}`} disabled={readOnly || Boolean(row.request_ref_item_id)} onClick={() => onPick("material",row.id)} /></PurchasingCell>
            <PurchasingCell>{f("material_code_snapshot","รหัสสินค้า *")}</PurchasingCell>
            <PurchasingCell>{f("material_name_snapshot","ชื่อสินค้า *")}</PurchasingCell>
            <PurchasingCell>{f("specification","ข้อมูลจำเพาะ","text",true)}</PurchasingCell>
            <PurchasingCell>{f("ordered_qty","จำนวน *","number")}</PurchasingCell>
            <PurchasingCell>{f("unit_price","ราคา / หน่วย *","number")}</PurchasingCell>
            <PurchasingCell>{f("tax_amount","ภาษี (จำนวนเงิน)","number")}</PurchasingCell>
            <PurchasingCell className="text-right tabular-nums"><strong>{money(lineAmount(row))} {doc.currency_code}</strong>{row.discount_amount && <p className="text-xs text-muted-foreground">คงส่วนลดเดิม {row.discount_amount}</p>}</PurchasingCell>
            <PurchasingCell>{f("unit","หน่วย *","text",false,<PurchasingSearchButton label={`เลือกหน่วย รายการ ${index+1}`} disabled={readOnly || Boolean(row.request_ref_item_id)} onClick={() => onPick("unit",row.id)} />)}</PurchasingCell>
            <PurchasingCell>{f("expected_delivery_date","วันจัดส่งสินค้า","date")}</PurchasingCell>
            <PurchasingCell>{f("remarks","หมายเหตุรายการ","text",true)}</PurchasingCell>
            <PurchasingCell><Button type="button" size="icon" variant="ghost" aria-label={`ลบรายการ ${index+1}`} disabled={readOnly || doc.items.length <= 1} onClick={() => onChange({ ...doc,items:doc.items.filter((item) => item.id !== row.id) })}><Trash2 aria-hidden="true" /></Button></PurchasingCell>
          </tr>;
        })}</PurchasingLineTable>
      </fieldset>
      {errors.items && <p id="po-items" role="alert" className="mt-2 text-sm text-danger">{errors.items}</p>}
    </SectionCard>
    <SectionCard title="สรุปมูลค่า"><dl className="ml-auto grid w-full max-w-md grid-cols-2 gap-3 rounded-xl border bg-muted/20 p-4 text-sm"><dt>รวมมูลค่ารายการ</dt><dd className="text-right tabular-nums">{money(totals.subtotal)} {doc.currency_code}</dd><dt>รวมภาษี</dt><dd className="text-right tabular-nums">{money(totals.tax)} {doc.currency_code}</dd><dt className="border-t pt-3 font-semibold">ยอดรวมสุทธิ</dt><dd className="border-t pt-3 text-right text-lg font-semibold tabular-nums">{money(totals.total)} {doc.currency_code}</dd></dl></SectionCard>
    <div className="sticky bottom-0 z-20 flex flex-wrap justify-end gap-2 border-t bg-background py-3"><Button type="button" variant="outline" onClick={onCancel}>{readOnly ? "ปิด" : "ยกเลิก"}</Button>{!readOnly && <><Button type="submit" variant="outline">บันทึกฉบับร่าง</Button><Button type="button" onClick={() => onSave(true)}>ส่งอนุมัติ</Button></>}</div>
  </form>;
}
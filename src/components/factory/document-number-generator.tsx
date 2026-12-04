"use client";

import { useEffect, useId, useState, type ReactNode } from "react";
import { LoaderCircle, Save, Settings2, Hash } from "lucide-react";
import { Button } from "@/src/components/ui/button";
import { Input } from "@/src/components/ui/input";
import { Label } from "@/src/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/src/components/ui/dialog";
import { readFactoryCsrfToken } from "@/src/components/factory/use-settings-postgres";
import { normalizeNumberPrefix, validDocumentDate, resolveNumberDate, defaultNumberFormat, parseNumberFormat, type NumberFormat, type DocumentNumberType, type NumberReservation, type NumberState, type NumberSettings } from "@/src/lib/document-number/contract";

type Props = { type: DocumentNumberType; date: string; disabled?: boolean; initialWarehouseCode?: string; lockedWarehouseCode?: string; onApply: (value: NumberReservation) => void };
async function request<T>(type: DocumentNumberType, params: Record<string,string> = {}, command?: object, signal?: AbortSignal): Promise<T> {
  const query = new URLSearchParams({type,...params});
  const response = await fetch(`/api/document-number?${query}`,{cache:"no-store",signal,...(command?{method:"POST",headers:{"Content-Type":"application/json","x-csrf-token":await readFactoryCsrfToken()},body:JSON.stringify(command)}:{})});
  const json = await response.json().catch(()=>null);
  if(!response.ok || !json?.ok) throw new Error(json?.message || "เชื่อมระบบเลขเอกสารไม่สำเร็จ");
  return json.data as T;
}
function Field({label,children}:{label:string;children:(id:string)=>ReactNode}) {
  const id=useId();
  return <div className="min-w-0 space-y-2"><Label htmlFor={id} className="font-normal leading-5">{label}</Label>{children(id)}</div>;
}
function Fixed({label,value}:{label:string;value:string}) {
  return <Field label={label}>{id=><Input id={id} readOnly value={value} className="h-11 rounded-xl shadow-none" style={readOnlyStyle} tabIndex={-1}/>}</Field>;
}
function FixedFormat({label,value}:{label:string;value:string}) {
  return <Field label={label}>{id=><select id={id} value={value} disabled className={formatSelectClass} style={editStyle}><option value={value}>{value}</option></select>}</Field>;
}
type NumberLayoutProps = {
  title: string;
  previewMarker?: boolean;
  settingsInitiallyOpen?: boolean;
  description: string;
  preview: string;
  prefixField: ReactNode;
  scopeField?: ReactNode;
  warehouseToggle?: ReactNode;
  extraScopeField?: ReactNode;
  year: string;
  month: string;
  running: string;
  reservationContent: ReactNode;
  settingsFooter: ReactNode;
  formatFields?: ReactNode;
  feedback?: ReactNode;
  busy: boolean;
  canConfirm: boolean;
  confirmLabel: string;
  onConfirm: () => void;
  onClose: () => void;
};

function NumberModalLayout({title,previewMarker,settingsInitiallyOpen=false,description,preview,prefixField,scopeField,warehouseToggle,extraScopeField,year,month,running,reservationContent,settingsFooter,formatFields,feedback,busy,canConfirm,confirmLabel,onConfirm,onClose}:NumberLayoutProps) {
  const [settingsOpen,setSettingsOpen]=useState(settingsInitiallyOpen);
  return <>
    <DialogHeader className="shrink-0 gap-2 bg-[#173b63] px-5 py-4 pr-12 text-left text-white" style={{backgroundColor:"#173b63"}}>
      <DialogTitle className="text-base font-semibold text-white">{title}</DialogTitle>
      <DialogDescription className="text-white/85">{description}</DialogDescription>
    </DialogHeader>
    <div className="min-h-0 space-y-5 overflow-y-auto p-5">
      <Field label="เลขที่เอกสาร">{id=><Input id={id} data-inbound-preview={previewMarker?"":undefined} readOnly value={preview||"-"} className="h-14 rounded-xl px-4 text-xl font-bold shadow-none md:text-xl" style={readOnlyStyle} tabIndex={-1}/>}</Field>
      <p className="text-xs text-muted-foreground">เลขตัวอย่างเรียงตามปี เดือน และลำดับรายเดือน {confirmLabel==="จองและใช้เลขนี้"?"เลขจริงจะถูกจองเมื่อกดใช้เลขนี้":""}</p>
      {feedback}
      <div className="rounded-xl border border-[#173b63]/30 p-4" style={{backgroundColor:"var(--number-panel)"}}>{reservationContent}</div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        {prefixField}{scopeField??<FixedFormat label="คลังสินค้า" value="ไม่ใช้รหัสคลัง"/>}
        <Fixed label="ปี" value={year}/>
        <Fixed label="เดือน" value={month}/>
        <Fixed label="ลำดับเลขเอกสาร" value={running}/>
      </div>
      {extraScopeField&&<div className="max-w-sm">{extraScopeField}</div>}
      <Button type="button" variant="outline" aria-expanded={settingsOpen} onClick={()=>setSettingsOpen(value=>!value)} className={outlineButtonClass}><Settings2 className="size-4"/>ตั้งค่ารูปแบบเลข</Button>
      {settingsOpen&&<div className="space-y-4 rounded-xl border p-4" style={readOnlyStyle}>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-4 md:items-end">
          {warehouseToggle??<label className="flex h-11 items-center gap-3 rounded-xl border px-3 text-sm" style={editStyle}><input type="checkbox" disabled checked={false} className="size-4"/>ใช้รหัสคลัง</label>}
          {formatFields??<><FixedFormat label="ลำดับเลขเอกสาร" value="001, 002, 003..."/><FixedFormat label="รูปแบบเดือน" value="MM"/><FixedFormat label="รูปแบบปี" value="YY"/></>}
        </div>
        {settingsFooter}
      </div>}
    </div>
    <DialogFooter className="shrink-0 flex-row flex-wrap justify-end border-t px-5 py-4" style={numberDialogStyle}>
      <Button type="button" variant="outline" className={outlineButtonClass} disabled={busy} onClick={onClose}>ปิด</Button>
      <Button type="button" disabled={busy||!canConfirm} onClick={onConfirm} className="h-10 rounded-xl bg-[#173b63] px-4 font-semibold text-white shadow-none hover:bg-[#173b63]/90">{busy&&<LoaderCircle className="animate-spin"/>}{confirmLabel}</Button>
    </DialogFooter>
  </>;
}

// The dialog is portalled to body, outside the calling page's theme.
// Nan's global [data-slot="input"] rule sets background: var(--surface),
// so read-only fields use an explicit scoped background instead of a bg utility.
const numberDialogClass = "factory-itech-theme flex max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden rounded-2xl p-0 sm:max-w-5xl [--number-soft:#eef2f6] [--number-line:#e0e4e8] [--number-panel:#f3f5f7] dark:[--number-soft:var(--muted)] dark:[--number-line:var(--border)] dark:[--number-panel:var(--muted)] [&_[data-slot=dialog-close]]:text-white [&_[data-slot=dialog-close]]:opacity-100";
const numberDialogStyle = { backgroundColor: "var(--surface)", borderColor: "var(--number-line)" };
const readOnlyStyle = { backgroundColor: "var(--number-soft)", borderColor: "var(--number-line)" };
const editStyle = { backgroundColor: "var(--surface)", borderColor: "var(--number-line)" };
const formatSelectClass = "h-11 w-full min-w-0 rounded-xl border px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-100 disabled:cursor-not-allowed";
const outlineButtonClass = "h-10 rounded-xl border-border bg-surface px-4 font-semibold shadow-none";

type ExistingNumberDialogProps = {
  open: boolean;
  title: string;
  prefix: string;
  date: string;
  preview: string;
  running: string;
  mode: "reservation" | "preview";
  busy?: boolean;
  error?: string;
  scopeField?: ReactNode;
  selected?: { documentNo: string; expiresAt: string } | null;
  onConfirm: () => void;
  onClose: () => void;
};

// UI adapter only. Existing reservation and preview handlers remain the source of truth.
export function ExistingDocumentNumberDialog({open,title,prefix,date,preview,running,mode,busy=false,error,scopeField,selected,onConfirm,onClose}:ExistingNumberDialogProps) {
  const reserved=mode==="reservation";
  return <Dialog open={open} onOpenChange={next=>{if(!next&&!busy)onClose();}}>
    <DialogContent className={numberDialogClass} style={numberDialogStyle} showCloseButton={!busy} onEscapeKeyDown={event=>{if(busy)event.preventDefault();}} onInteractOutside={event=>{if(busy)event.preventDefault();}}>
      {open&&<NumberModalLayout title={title} previewMarker={prefix==="INB-"}
        description={reserved?"ใช้วันที่ของเอกสาร เลขจะถูกจอง 24 ชั่วโมงเมื่อกดใช้เลขนี้":"ใช้เดือนของวันที่เอกสาร · พรีวิวเท่านั้น ตรวจเลขซ้ำเมื่อบันทึก"}
        preview={busy&&!preview?"กำลังโหลด...":preview} prefixField={<Fixed label="Prefix" value={prefix}/>} extraScopeField={scopeField}
        year={validDocumentDate(date)?date.slice(2,4):"-"} month={validDocumentDate(date)?date.slice(5,7):"-"} running={running||"-"}
        feedback={<>{!validDocumentDate(date)&&<p role="status" className="rounded-xl border border-[#f2dd86] bg-[#fef9e8] px-4 py-3 text-sm text-[#946018] dark:border-warning/40 dark:bg-warning/10 dark:text-warning">กรุณาเลือกวันที่เอกสารก่อนสร้างเลข</p>}{error&&<p role="alert" className="rounded-xl border border-danger/30 p-3 text-sm text-danger">{error}</p>}</>}
        reservationContent={reserved?<><p className="text-sm font-semibold text-[#173b63] dark:text-foreground">เลขที่จองในฟอร์มนี้ (จองได้ 24 ชั่วโมง)</p>{selected?<p className="mt-2 text-sm">{selected.documentNo} · หมดอายุ {new Date(selected.expiresAt).toLocaleString("th-TH",{timeZone:"Asia/Bangkok"})}</p>:<p className="mt-2 text-sm text-muted-foreground">ยังไม่ได้เลือกเลขในฟอร์มนี้</p>}<p className="mt-2 text-xs text-muted-foreground">ระบบเดิมยังไม่แสดงรายการเลขที่จองไว้จากฟอร์มอื่น{selected?" · หากยืนยันเลขใหม่ เลขเดิมยังจองอยู่จนหมดอายุ":""}</p></>:<><p className="text-sm font-semibold text-[#173b63] dark:text-foreground">ตัวอย่างเลขเอกสาร</p><p className="mt-2 text-sm text-muted-foreground">ระบบ PO เดิมยังไม่รองรับการจองเลขล่วงหน้า</p></>}
        settingsFooter={<div className="flex flex-wrap items-center justify-end gap-2"><p className="text-xs text-muted-foreground">รูปแบบเดิมของเอกสารนี้ยังเปลี่ยนค่าตั้งต้นไม่ได้</p><Button type="button" variant="outline" disabled className="h-10 rounded-xl border-[#173b63] bg-surface px-4 font-semibold text-[#173b63] dark:text-foreground"><Save/>บันทึกเป็นค่าเริ่มต้น</Button></div>}
        busy={busy} canConfirm={Boolean(preview)&&validDocumentDate(date)} confirmLabel={reserved?"จองและใช้เลขนี้":"ใช้เลขนี้"} onConfirm={onConfirm} onClose={onClose}/>}
    </DialogContent>
  </Dialog>;
}

function ModalBody({type,date:documentDate,onApply,onClose,onBusy,initialWarehouseCode="",lockedWarehouseCode}:{type:DocumentNumberType;date:string;onApply:Props["onApply"];onClose:()=>void;onBusy:(busy:boolean)=>void;initialWarehouseCode?:string;lockedWarehouseCode?:string}) {
  // Freeze the fallback for this dialog session so crossing midnight cannot
  // silently change the date between preview and reservation.
  const [fallbackDate]=useState(()=>resolveNumberDate(""));
  const date=documentDate===""?fallbackDate:documentDate;
  const [initial,setInitial]=useState<NumberState|null>(null);
  const [prefix,setPrefix]=useState("");
  const [format,setFormat]=useState<NumberFormat>(defaultNumberFormat);
  const [useWarehouseCode,setUseWarehouseCode]=useState(false);
  const [warehouseCode,setWarehouseCode]=useState(lockedWarehouseCode??initialWarehouseCode);
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const [busy,setBusy]=useState(false);
  const [refresh,setRefresh]=useState(0);
  const [result,setResult]=useState<{key:string;state:NumberState}|null>(null);
  const [now,setNow]=useState(0);
  useEffect(()=>{
    const controller=new AbortController();
    void request<NumberState>(type,{},undefined,controller.signal).then(state=>{
      if(!controller.signal.aborted){setInitial(state);setPrefix(state.settings.prefix);setUseWarehouseCode(state.settings.useWarehouseCode);setFormat({yearFormat:state.settings.yearFormat,sequenceDigits:state.settings.sequenceDigits});setNow(Date.now());}
    }).catch((cause:unknown)=>{if(!controller.signal.aborted)setError(cause instanceof Error?cause.message:"โหลดค่าตั้งต้นไม่สำเร็จ");});
    return ()=>controller.abort();
  },[type]);
  useEffect(()=>{
    const timer=window.setInterval(()=>setNow(Date.now()),1000);
    return ()=>window.clearInterval(timer);
  },[]);
  const key=JSON.stringify([type,date,prefix,format.yearFormat,format.sequenceDigits,useWarehouseCode,warehouseCode,refresh]);
  const canPreview=Boolean(initial && validDocumentDate(date) && normalizeNumberPrefix(prefix)===prefix && (!useWarehouseCode || warehouseCode));
  useEffect(()=>{
    if(!canPreview) return;
    const controller=new AbortController();
    const timer=window.setTimeout(()=>{
      void request<NumberState>(type,{date,prefix,yearFormat:format.yearFormat,sequenceDigits:String(format.sequenceDigits),useWarehouseCode:String(useWarehouseCode),warehouseCode},undefined,controller.signal).then(state=>{
        if(!controller.signal.aborted){setResult({key,state});setNow(Date.now());setError("");}
      }).catch((cause:unknown)=>{if(!controller.signal.aborted)setError(cause instanceof Error?cause.message:"โหลดเลขไม่สำเร็จ");});
    },200);
    return ()=>{window.clearTimeout(timer);controller.abort();};
  },[type,date,prefix,format.yearFormat,format.sequenceDigits,useWarehouseCode,warehouseCode,key,canPreview]);
  const preview=canPreview && result?.key===key?result.state.preview:null;
  const reservations=(result?.state.reservations??initial?.reservations??[]).filter(row=>Date.parse(row.expiresAt)>now);
  async function reserve() {
    if(!preview||busy) return;
    setBusy(true);onBusy(true);setError("");setNotice("");
    try {
      const reservation=await request<NumberReservation>(type,{}, {action:"reserve",date,prefix,...format,useWarehouseCode,warehouseCode,expected:preview.documentNo});
      onApply(reservation);onClose();
    } catch(cause){setError(cause instanceof Error?cause.message:"จองเลขไม่สำเร็จ");setRefresh(value=>value+1);}
    finally{setBusy(false);onBusy(false);}
  }
  async function saveSettings() {
    if(busy||!initial?.canSaveSettings||normalizeNumberPrefix(prefix)!==prefix)return;
    setBusy(true);onBusy(true);setError("");setNotice("");
    try {await request<NumberSettings>(type,{}, {action:"settings",prefix,...format,useWarehouseCode});setNotice("บันทึกค่าตั้งต้นแล้ว");}
    catch(cause){setError(cause instanceof Error?cause.message:"บันทึกค่าตั้งต้นไม่สำเร็จ");}
    finally{setBusy(false);onBusy(false);}
  }
  return <NumberModalLayout title="สร้างหมายเลขเอกสาร"
    settingsInitiallyOpen={type === "qc_raw_material" || type === "sample_submission_log" || type === "qc_product_weight_check"}
    description="ใช้คลังสินค้าและวันที่ของเอกสาร เลขจะถูกจอง 10 นาทีเมื่อกดใช้เลขนี้"
    preview={preview?.documentNo??"-"}
    prefixField={<Field label="Prefix">{id=><Input id={id} value={prefix} maxLength={20} disabled={!initial||busy} onChange={e=>{setPrefix(e.currentTarget.value.toUpperCase());setNotice("");setError("");}} className="h-11 rounded-xl shadow-none" style={editStyle}/>}</Field>}
    scopeField={<Field label="คลังสินค้า">{id=><select id={id} value={warehouseCode} disabled={!initial||busy||lockedWarehouseCode!==undefined} className={formatSelectClass} style={editStyle} onChange={event=>{setWarehouseCode(event.currentTarget.value);setNotice("");setError("");}}><option value="">เลือกคลังสินค้า</option>{(initial?.warehouses??[]).map(row=><option key={row.code} value={row.code}>{row.code} - {row.name}</option>)}</select>}</Field>}
    warehouseToggle={<label className="flex h-11 items-center gap-3 rounded-xl border px-3 text-sm" style={editStyle}><input type="checkbox" checked={useWarehouseCode} disabled={!initial||busy} onChange={event=>{setUseWarehouseCode(event.currentTarget.checked);setNotice("");setError("");}} className="size-4 accent-[#173b63]"/>ใช้รหัสคลัง</label>}
    year={validDocumentDate(date)?date.slice(format.yearFormat==="YYYY"?0:2,4):"-"} month={validDocumentDate(date)?date.slice(5,7):"-"} running={preview?String(preview.sequence).padStart(format.sequenceDigits,"0"):"-"}
    feedback={<>
      {!initial && !error && <p role="status" className="text-sm text-muted-foreground">กำลังโหลดค่าตั้งต้น...</p>}
      {documentDate==="" && <p role="status" className="text-xs text-muted-foreground">ใช้วันที่ปัจจุบัน {date.split("-").reverse().join("/")} และจะเติมวันที่นี้ในฟอร์มเมื่อจองและใช้เลข</p>}
      {!validDocumentDate(date) && <p role="status" className="rounded-xl border border-[#f2dd86] bg-[#fef9e8] px-4 py-3 text-sm text-[#946018] dark:border-warning/40 dark:bg-warning/10 dark:text-warning">กรุณาปิดหน้าต่างและแก้ไขวันที่เอกสารให้ถูกต้องก่อนจองเลข</p>}
      {initial&&initial.warehouses.length===0&&<p role="status" className="rounded-xl border border-[#f2dd86] bg-[#fef9e8] px-4 py-3 text-sm text-[#946018]">ยังไม่มีคลังสินค้าที่เปิดใช้งาน กรุณาเพิ่มหรือเปิดใช้งานคลังใน ตั้งค่าระบบ / องค์กรและพื้นที่ / คลังสินค้า แล้วเปิดหน้าต่างนี้ใหม่</p>}
      {useWarehouseCode&&!warehouseCode&&<p role="status" className="rounded-xl border border-[#f2dd86] bg-[#fef9e8] px-4 py-3 text-sm text-[#946018]">เลือกคลังสินค้าด้านล่างเพื่อสร้างเลขใหม่ หรือเลือกเลขที่จองไว้ได้ทันที</p>}
      {!useWarehouseCode&&warehouseCode&&<p role="status" className="text-xs text-muted-foreground">ยังไม่ได้เปิดใช้รหัสคลัง เลขเอกสารจึงไม่รวมรหัสคลังที่เลือก</p>}
      {notice&&<p role="status" className="rounded-xl border p-3 text-sm text-primary">{notice}</p>}
      {error&&<p role="alert" className="rounded-xl border border-danger/30 p-3 text-sm text-danger">{error}</p>}
    </>}
    reservationContent={<>
      <p className="text-sm font-semibold text-[#173b63] dark:text-foreground">เลขที่คุณจองไว้ (ใช้ได้ภายใน 10 นาที)</p>
      {reservations.length ? <div className="mt-3 flex flex-wrap gap-2">{reservations.map(row=><Button key={row.id} type="button" variant="outline" className="h-auto flex-col items-start whitespace-normal py-2" disabled={busy||row.documentDate!==date||Boolean(lockedWarehouseCode&&row.warehouseCode&&row.warehouseCode!==lockedWarehouseCode)} onClick={()=>{if(Date.parse(row.expiresAt)>Date.now()&&row.documentDate===date&&(!lockedWarehouseCode||!row.warehouseCode||row.warehouseCode===lockedWarehouseCode)){try{onApply(row);onClose();}catch(cause){setError(cause instanceof Error?cause.message:"ใช้เลขที่จองไม่สำเร็จ");}}}}>
        <span className="font-semibold">{row.documentNo}</span><span className="text-xs text-muted-foreground">{row.documentDate}{row.warehouseCode?` · คลัง ${row.warehouseCode}`:""} · หมดอายุ {new Date(row.expiresAt).toLocaleTimeString("th-TH",{hour:"2-digit",minute:"2-digit",timeZone:"Asia/Bangkok"})} น.</span>
      </Button>)}</div>:<p className="mt-2 text-sm text-muted-foreground">{initial?"ยังไม่มีเลขที่คุณจองไว้":"ยังโหลดรายการจองไม่ได้"}</p>}
      {reservations.some(row=>row.documentDate!==date)&&<p className="mt-2 text-xs text-muted-foreground">เลือกใช้ได้เฉพาะเลขที่จองตรงกับวันที่เอกสาร</p>}
    </>}
    formatFields={<>
      <Field label="ลำดับเลขเอกสาร">{id=><select id={id} value={format.sequenceDigits} disabled={!initial||busy} className={formatSelectClass} style={editStyle} onChange={e=>{const next=parseNumberFormat(format.yearFormat,e.currentTarget.value);if(next){setFormat(next);setNotice("");setError("");}}}><option value="3">001, 002, 003...</option><option value="4">0001, 0002, 0003...</option><option value="5">00001, 00002, 00003...</option></select>}</Field>
      <Field label="รูปแบบเดือน">{id=><select id={id} defaultValue="MM" disabled={!initial||busy} className={formatSelectClass} style={editStyle}><option value="MM">MM</option></select>}</Field>
      <Field label="รูปแบบปี">{id=><select id={id} value={format.yearFormat} disabled={!initial||busy} className={formatSelectClass} style={editStyle} onChange={e=>{const next=parseNumberFormat(e.currentTarget.value,format.sequenceDigits);if(next){setFormat(next);setNotice("");setError("");}}}><option value="YY">YY</option><option value="YYYY">YYYY</option></select>}</Field>
    </>}
    settingsFooter={<div className="flex flex-wrap items-center justify-end gap-2">
      {initial&&!initial.canSaveSettings&&<p className="text-xs text-muted-foreground">เฉพาะผู้ดูแลระบบบันทึกค่าเริ่มต้นได้</p>}
      <Button type="button" variant="outline" disabled={busy||!initial?.canSaveSettings||normalizeNumberPrefix(prefix)!==prefix} className="h-10 rounded-xl border-[#173b63] bg-surface px-4 font-semibold text-[#173b63] shadow-none dark:text-foreground" onClick={()=>void saveSettings()}>{busy?<LoaderCircle className="animate-spin"/>:<Save/>}บันทึกเป็นค่าเริ่มต้น</Button>
    </div>}
    busy={busy} canConfirm={Boolean(preview)} confirmLabel="จองและใช้เลขนี้" onConfirm={()=>void reserve()} onClose={onClose}/>;
}
export function DocumentNumberGeneratorDialog({type,date,onApply,initialWarehouseCode,lockedWarehouseCode,open,onOpenChange,trigger}: Omit<Props,"disabled"> & {open:boolean;onOpenChange:(open:boolean)=>void;trigger?:ReactNode}) {
  const [busy,setBusy]=useState(false);
  return <Dialog open={open} onOpenChange={next=>{if(!busy)onOpenChange(next);}}>
    {trigger&&<DialogTrigger asChild>{trigger}</DialogTrigger>}
    <DialogContent className={numberDialogClass} style={numberDialogStyle} showCloseButton={!busy} onEscapeKeyDown={e=>{if(busy)e.preventDefault();}} onInteractOutside={e=>{if(busy)e.preventDefault();}}>
      {open&&<ModalBody type={type} date={date} onApply={onApply} initialWarehouseCode={initialWarehouseCode} lockedWarehouseCode={lockedWarehouseCode} onClose={()=>onOpenChange(false)} onBusy={setBusy}/>}
    </DialogContent>
  </Dialog>;
}
export function DocumentNumberGenerator({disabled,...props}:Props) {
  const [open,setOpen]=useState(false);
  return <DocumentNumberGeneratorDialog {...props} open={open} onOpenChange={setOpen}
    trigger={<Button type="button" variant="outline" disabled={disabled} className="h-10 shrink-0 rounded-lg">{props.type === "qc_product_weight_check" && <Hash className="size-4"/>}สร้างเลข</Button>}/>;
}

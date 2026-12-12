"use client";

import { Printer } from "lucide-react";
import { Button } from "@/src/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/src/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/src/components/ui/table";
import { formatThaiDate } from "@/src/lib/date/thai-date";
import type { FinishedGoodsOrder } from "./finished-goods-order-domain";

const title = "ใบสั่งผลิตสินค้าสำเร็จรูป";
const formNo = "FR-P2-04/Rev.00";
const unitName = (order: FinishedGoodsOrder, id: string) => order.unitNames[id] ?? id;
const esc = (value: string) => value.replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch] ?? ch);
function reasons(order: FinishedGoodsOrder): string {
  return [order.stock ? "เพื่อสต็อก" : "", order.order ? "มีออเดอร์" : "", order.other ? `อื่น ๆ: ${order.otherReason}` : ""].filter(Boolean).join(" / ");
}

// Opens a clean print-only window, so the page chrome (sidebar, dialogs) never reaches the paper.
export function printFinishedGoodsOrder(order: FinishedGoodsOrder): void {
  const rows = order.items.map((item, index) => `<tr><td class="c">${index + 1}</td><td>${esc(item.code)}</td><td>${esc(item.name)}</td><td class="r">${esc(item.quantity)}</td><td class="c">${esc(unitName(order, item.unit))}</td><td>${esc(item.note)}</td></tr>`).join("");
  const signer = (label: string, value: { name: string; date: string }) => `<div class="sig"><div class="line"></div><div>${esc(label)}</div><div>${esc(value.name) || "&nbsp;"}</div><div>${value.date ? esc(formatThaiDate(value.date)) : "&nbsp;"}</div></div>`;
  const html = `<!doctype html><html lang="th"><head><meta charset="utf-8"><title>${esc(title)} ${esc(order.documentNumber)}</title><style>
    body{font-family:Tahoma,Arial,sans-serif;font-size:13px;margin:24px;color:#111}h1{font-size:18px;text-align:center;margin:0 0 4px}.sub{text-align:center;margin-bottom:16px;color:#444}
    .meta{display:grid;grid-template-columns:1fr 1fr;gap:6px 24px;margin-bottom:12px}table{width:100%;border-collapse:collapse;margin-top:8px}th,td{border:1px solid #333;padding:5px 7px;vertical-align:top}th{background:#eee}
    .c{text-align:center}.r{text-align:right}.sigs{display:grid;grid-template-columns:1fr 1fr;gap:40px;margin-top:48px;text-align:center}.sig .line{border-bottom:1px solid #333;height:36px;margin-bottom:6px}
  </style></head><body><h1>${esc(title)}</h1><div class="sub">${esc(formNo)} · โรงงานกาญจนบุรี 2</div>
  <div class="meta"><div>เอกสารเลขที่: <b>${esc(order.documentNumber)}</b></div><div>วันที่สั่งผลิต: <b>${esc(formatThaiDate(order.date))}</b></div><div>สถานที่: <b>${esc(order.locationName)}</b></div><div>เหตุผล: <b>${esc(reasons(order))}</b></div></div>
  <table><thead><tr><th>ลำดับ</th><th>รหัสสินค้า</th><th>รายการสินค้า</th><th>จำนวน</th><th>หน่วย</th><th>หมายเหตุ</th></tr></thead><tbody>${rows}</tbody></table>
  <div class="sigs">${signer("ผู้รับผิดชอบการผลิต", order.responsible)}${signer("ผู้อนุมัติ", order.approver)}</div>
  <script>window.onload=function(){window.focus();window.print();}</script></body></html>`;
  const win = window.open("", "_blank", "width=900,height=700");
  if (!win) { window.alert("เบราว์เซอร์บล็อกหน้าต่างพิมพ์ กรุณาอนุญาตป๊อปอัพแล้วลองใหม่"); return; }
  win.document.open(); win.document.write(html); win.document.close();
}

function Field({ label, value }: { label: string; value: string }) {
  return <div className="min-w-0 rounded-lg border p-3"><p className="text-xs text-muted-foreground">{label}</p><p className="break-words text-sm font-medium">{value || "-"}</p></div>;
}

export function FinishedGoodsOrderViewDialog({ order, onClose }: { order: FinishedGoodsOrder | null; onClose: () => void }) {
  return (
    <Dialog open={order !== null} onOpenChange={open => { if (!open) onClose(); }}>
      <DialogContent className="factory-itech-theme flex max-h-[90dvh] flex-col gap-4 overflow-y-auto sm:max-w-5xl">
        {order && <>
          <DialogHeader>
            <DialogTitle>{title} · {order.documentNumber}</DialogTitle>
            <DialogDescription>{formNo} · ดูรายละเอียดเอกสาร (อ่านอย่างเดียว)</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="เอกสารเลขที่" value={order.documentNumber} />
            <Field label="วันที่สั่งผลิต" value={formatThaiDate(order.date)} />
            <Field label="สถานที่" value={order.locationName} />
            <Field label="เหตุผล" value={reasons(order)} />
          </div>
          <div className="rounded-md border">
            <Table>
              <TableHeader variant="history"><TableRow><TableHead scope="col" className="w-16 text-center">ลำดับ</TableHead><TableHead scope="col">รหัสสินค้า</TableHead><TableHead scope="col">รายการสินค้า</TableHead><TableHead scope="col" className="text-right">จำนวน</TableHead><TableHead scope="col">หน่วย</TableHead><TableHead scope="col">หมายเหตุ</TableHead></TableRow></TableHeader>
              <TableBody>{order.items.map((item, index) => <TableRow key={item.id}><TableCell className="text-center tabular-nums">{index + 1}</TableCell><TableCell>{item.code}</TableCell><TableCell className="whitespace-normal">{item.name}</TableCell><TableCell className="text-right tabular-nums">{item.quantity}</TableCell><TableCell>{unitName(order, item.unit)}</TableCell><TableCell className="whitespace-normal">{item.note || "-"}</TableCell></TableRow>)}</TableBody>
            </Table>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="ผู้รับผิดชอบการผลิต" value={[order.responsible.name, order.responsible.date ? formatThaiDate(order.responsible.date) : ""].filter(Boolean).join(" · ")} />
            <Field label="ผู้อนุมัติ" value={[order.approver.name, order.approver.date ? formatThaiDate(order.approver.date) : ""].filter(Boolean).join(" · ")} />
          </div>
          {order.stockPostings && order.stockPostings.length > 0 && <div className="rounded-lg border p-3 text-sm"><p className="mb-1 font-medium">ผลต่อสต็อกสินค้า BIO ({order.order ? "จ่ายลูกค้า" : "รับเข้า"})</p><ul className="list-inside list-disc text-muted-foreground">{order.stockPostings.map(posting => <li key={`${posting.code}-${posting.field}`}>{posting.code}: {order.order ? "−" : "+"}{posting.quantity} · คงเหลือ {posting.remainingBefore || "0"} → {posting.remainingAfter}</li>)}</ul></div>}
          <div className="flex justify-end"><Button type="button" variant="outline" onClick={() => printFinishedGoodsOrder(order)}><Printer />พิมพ์เอกสาร</Button></div>
        </>}
      </DialogContent>
    </Dialog>
  );
}

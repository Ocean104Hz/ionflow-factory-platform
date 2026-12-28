"use client";
import { businessFetch } from "@/src/lib/factory-path";
import { useEffect, useState } from "react";
import { Button } from "@/src/components/ui/button";
import { Input } from "@/src/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/src/components/ui/dialog";
import type { PurchaseOrder, PoItem } from "../purchase-orders/po-domain";
export type ReceivingPO = Pick<PurchaseOrder, "id" | "po_no" | "po_date" | "supplier_code_snapshot" | "supplier_name_snapshot" | "request_ref_no" | "warehouse_code" | "status"> & { items: Pick<PoItem, "id" | "material_code_snapshot" | "material_name_snapshot" | "ordered_qty" | "unit" | "unit_price">[] };
export function ReceivingPoDialog({ onClose, onSelect }: { onClose: () => void; onSelect: (po: ReceivingPO) => void }) {
  const [records, setRecords] = useState<ReceivingPO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await businessFetch("/api/warehouse-documents?kind=receiving&approvedPOs=1", { cache: "no-store", signal: controller.signal });
        const result = await response.json() as { ok: boolean; data?: ReceivingPO[]; message?: string };
        if (!response.ok || !result.ok || !Array.isArray(result.data)) throw Error(result.message || "โหลดใบสั่งซื้อไม่สำเร็จ");
        if (!controller.signal.aborted) setRecords(result.data.filter(po => po.status === "approved" && po.items.length > 0));
      } catch (cause) { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "โหลดใบสั่งซื้อไม่สำเร็จ"); }
      finally { if (!controller.signal.aborted) setLoading(false); }
    }
    void load();
    return () => controller.abort();
  }, []);
  const filtered = records.filter(po => (po.po_no + " " + po.supplier_name_snapshot).toLowerCase().includes(search.trim().toLowerCase()));
  const choice = filtered.find(po => po.id === selected);
  return <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
    <DialogContent className="max-w-4xl">
      <DialogHeader><DialogTitle>เลือกใบสั่งซื้อ (PO)</DialogTitle><DialogDescription>แสดงเฉพาะใบสั่งซื้อที่อนุมัติแล้ว การยืนยันจะแทนที่ข้อมูล PO และรายการวัตถุดิบในฟอร์ม</DialogDescription></DialogHeader>
      <Input aria-label="ค้นหา PO" placeholder="ค้นหาเลขที่ PO / ชื่อผู้จำหน่าย" value={search} onChange={event => setSearch(event.target.value)} />
      {loading ? <p role="status">กำลังโหลดข้อมูล...</p> : error ? <p role="alert" className="text-destructive">{error}</p> : <div className="max-h-[50vh] overflow-auto rounded-md border"><table className="w-full text-sm"><thead className="bg-muted"><tr>{["เลือก", "เลขที่ PO", "วันที่ PO", "ผู้จำหน่าย", "สถานะ"].map(label => <th key={label} className="p-2 text-left">{label}</th>)}</tr></thead><tbody>{filtered.map(po => <tr key={po.id} className="border-t"><td className="p-2"><input type="radio" name="receiving-po" aria-label={po.po_no} checked={selected === po.id} onChange={() => setSelected(po.id)} /></td><td className="p-2">{po.po_no}</td><td className="p-2">{po.po_date}</td><td className="p-2">{po.supplier_name_snapshot}</td><td className="p-2 text-success">อนุมัติแล้ว</td></tr>)}</tbody></table>{!filtered.length && <p className="p-4 text-center">ไม่พบใบสั่งซื้อที่อนุมัติแล้ว</p>}</div>}
      <div className="flex justify-end gap-2"><Button variant="outline" onClick={onClose}>ยกเลิก</Button><Button disabled={!choice || loading || !!error} onClick={() => { if (choice) onSelect(choice); }}>ยืนยันเลือก PO</Button></div>
    </DialogContent>
  </Dialog>;
}

"use client";
import { RowActionItem, RowActionMenu } from "@/src/components/factory/row-action-menu";
import Link from "next/link";
import { useState } from "react";
import { useRepairs } from "./repair-store";
import { statistics } from "./repair-domain";
import { Button, Field, MaintenanceHeader, Metrics, RepairBadge, SectionCard, SelectField, Values, useEquipment, useReportTime } from "./repair-ui";
import { FactoryDataTable, Pagination, StatusBadge } from "@/src/components/factory/patterns";
import { equipmentExport, repairExport } from "./repair-export";
export function EquipmentList() {
  const equipment=useEquipment();const {requests}=useRepairs();const [search,setSearch]=useState("");const [active,setActive]=useState("all");const [page,setPage]=useState(1);
  const matches=equipment.filter(e=>[e.code,e.name,e.site,e.line,e.location].join(" ").toLocaleLowerCase("th").includes(search.trim().toLocaleLowerCase("th"))&&(active==="all"||e.active===(active==="active")));const current=Math.min(page,Math.max(1,Math.ceil(matches.length/10)));
  return <div className="min-w-0 space-y-5"><MaintenanceHeader title="รายการอุปกรณ์" description="ทะเบียนอุปกรณ์จาก Master เดิม พร้อมประวัติงานซ่อมจำลอง"/><SectionCard title="เครื่องจักร / อุปกรณ์" subtitle="อ่านอย่างเดียว · เปิด/ปิดใช้งานจาก Master Data เดิมเท่านั้น ไม่สร้าง Equipment CRUD ซ้ำ"><div className="mb-4 grid gap-3 sm:grid-cols-2"><Field name="equipment-search" label="ค้นหารหัส / ชื่อ / ตำแหน่ง" value={search} onChange={v=>{setSearch(v);setPage(1);}}/><SelectField label="สถานะทะเบียนอุปกรณ์" value={active} onChange={v=>{setActive(v);setPage(1);}} options={[{value:"all",label:"ทั้งหมด"},{value:"active",label:"เปิดใช้งาน"},{value:"inactive",label:"ปิดใช้งาน"}]}/></div>
    <FactoryDataTable
      variant="history"
      selection={{ ...equipmentExport(requests), allRows: matches }}
      minWidth={1200}
      rows={matches.slice((current - 1) * 10, current * 10)}
      rowKey={(row) => row.id}
      emptyMessage="ไม่พบอุปกรณ์ใน Master เดิม"
      pagination={<Pagination page={current} pageSize={10} total={matches.length} onChange={setPage} />}
      columns={[
        { key: "code", label: "รหัส", render: (row) => row.code },
        { key: "name", label: "ชื่ออุปกรณ์", textOverflow: "wrap", render: (row) => row.name },
        { key: "type", label: "ประเภท", render: (row) => row.type || "—" },
        { key: "site", label: "โรงงาน / ตำแหน่ง", textOverflow: "wrap", render: (row) => <>{row.site}<p className="text-xs text-muted-foreground">{row.location}</p></> },
        { key: "line", label: "สายการผลิต", render: (row) => row.line || "—" },
        { key: "active", label: "สถานะทะเบียน", render: (row) => <StatusBadge tone={row.active ? "success" : "neutral"}>{row.active ? "เปิดใช้งาน" : "ปิดใช้งาน"}</StatusBadge> },
        { key: "count", label: "จำนวนงานซ่อม", render: (row) => requests.filter((request) => request.equipmentId === row.id).length },
        { key: "latest", label: "แจ้งซ่อมล่าสุด", render: (row) => requests.filter((request) => request.equipmentId === row.id).map((request) => request.requestDate).sort().at(-1) || "—" },
        { key: "actions", label: "จัดการ", render: (row) => <RowActionMenu readOnly><RowActionItem asChild><Link href={`/equipment/${row.id}`}>รายละเอียด</Link></RowActionItem></RowActionMenu> },
      ]}
    />
  </SectionCard></div>;
}
export function EquipmentDetail({id}:{id:string}) {
  const equipment=useEquipment();const asOf=useReportTime();const {requests}=useRepairs();const e=equipment.find(e=>e.id===id);const history=requests.filter(r=>r.equipmentId===id).sort((a,b)=>b.requestDate.localeCompare(a.requestDate));const stats=statistics(history,asOf);
  if(!e)return <div className="space-y-5"><MaintenanceHeader title="ไม่พบอุปกรณ์"/><p className="text-sm text-muted-foreground">ไม่พบรหัสนี้ใน Equipment Master เดิม</p></div>;
  return <div className="min-w-0 space-y-5"><MaintenanceHeader title={`${e.code} · ${e.name}`} description="ข้อมูลอุปกรณ์และประวัติซ่อมจากข้อมูลชุดเดียวกับใบแจ้งซ่อม" actions={<Button asChild variant="outline"><Link href="/equipment">กลับรายการอุปกรณ์</Link></Button>}/><Metrics items={[["จำนวนใบแจ้งซ่อม",stats.total],["งานที่ยังเปิด",stats.open],["ซ่อมเสร็จ / ปิดงาน",stats.done],["เวลาหยุดสะสม (ชั่วโมง)",asOf?stats.downtimeHours:"—"]]}/><SectionCard title="ภาพรวมและข้อมูลอุปกรณ์"><Values values={[["รหัส",e.code],["ชื่อ",e.name],["ประเภท",e.type],["โรงงาน / Site",e.site],["ตำแหน่ง",e.location],["สายการผลิต",e.line],["สถานะ Master",e.active?"เปิดใช้งาน":"ปิดใช้งาน"],["แจ้งซ่อมล่าสุด",history[0]?.requestDate]]}/></SectionCard><SectionCard title="งานแจ้งซ่อมล่าสุด"><div className="grid gap-3 md:grid-cols-3">{history.slice(0,3).map(r=><Link key={r.id} className="rounded-lg border p-4 transition-colors hover:bg-muted" href={`/repair-requests/${r.id}`}><p className="font-medium text-primary">{r.number}</p><p className="my-2 break-words text-sm">{r.title}</p><RepairBadge status={r.status}/></Link>)}{!history.length&&<p className="text-sm text-muted-foreground">ยังไม่มีประวัติแจ้งซ่อม</p>}</div></SectionCard><SectionCard title="ประวัติการซ่อมทั้งหมด">
    <FactoryDataTable
      variant="history"
      selection={{ ...repairExport(equipment), allRows: history }}
      minWidth={720}
      rows={history}
      rowKey={(row) => row.id}
      emptyMessage="ยังไม่มีประวัติซ่อม"
      columns={[
        { key: "number", label: "เลขที่", render: (row) => <Link className="text-primary underline-offset-4 hover:underline" href={`/repair-requests/${row.id}`}>{row.number}</Link> },
        { key: "date", label: "วันที่แจ้ง", render: (row) => row.requestDate },
        { key: "title", label: "อาการเสีย", render: (row) => row.title },
        { key: "technician", label: "ช่าง", render: (row) => row.technician || "—" },
        { key: "workEnd", label: "สิ้นสุดงาน", render: (row) => row.workEnd ? new Date(row.workEnd).toLocaleString("th-TH") : "—" },
        { key: "status", label: "สถานะ", render: (row) => <RepairBadge status={row.status} /> },
      ]}
    />
  </SectionCard></div>;
}

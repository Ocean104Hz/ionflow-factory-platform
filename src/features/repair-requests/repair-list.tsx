"use client";
import { RowActionItem, RowActionMenu } from "@/src/components/factory/row-action-menu";
import Link from "next/link";
import { useState } from "react";
import { useRepairs } from "./repair-store";
import { emptyFilters, filterRepairs, type RepairFilters } from "./repair-domain";
import { Button, MaintenanceHeader, Metrics, PriorityBadge, RepairBadge, RepairFiltersUI, SectionCard, SelectField, useEquipment } from "./repair-ui";
import { FactoryDataTable, Pagination } from "@/src/components/factory/patterns";
import { repairExport } from "./repair-export";
export function RepairList() {
  const {requests}=useRepairs();const equipment=useEquipment();const [filters,setFilters]=useState<RepairFilters>(emptyFilters);const [page,setPage]=useState(1);const [sort,setSort]=useState("newest");
  const matched=filterRepairs(requests,filters,equipment).sort((a,b)=>sort==="number"?a.number.localeCompare(b.number):sort==="oldest"?a.requestDate.localeCompare(b.requestDate):b.requestDate.localeCompare(a.requestDate));const current=Math.min(page,Math.max(1,Math.ceil(matched.length/10)));
  return <div className="min-w-0 space-y-5"><MaintenanceHeader title="ใบแจ้งซ่อม" description="จัดการและติดตามงานซ่อมเครื่องจักรและอุปกรณ์" actions={<Button variant="outline" asChild><Link href="/repair-requests/new">สร้างเอกสาร</Link></Button>}/><Metrics items={[["งานแจ้งซ่อมทั้งหมด",requests.length],["รอรับงาน",requests.filter(r=>["SUBMITTED","PENDING_ASSIGNMENT","ASSIGNED"].includes(r.status)).length],["กำลังซ่อม",requests.filter(r=>["IN_PROGRESS","WAITING_PARTS"].includes(r.status)).length],["รอตรวจรับ",requests.filter(r=>r.status==="PENDING_INSPECTION").length]]}/><SectionCard title="รายการแจ้งซ่อม" subtitle="ข้อมูลสมมติ · เลือกเลขที่เพื่อดูการดำเนินงาน" action={<Button variant="outline" onClick={()=>{setFilters(emptyFilters);setPage(1);}}>ล้างตัวกรอง</Button>}><RepairFiltersUI filters={filters} onChange={f=>{setFilters(f);setPage(1);}} equipment={equipment} departments={[...new Set(requests.map(r=>r.department).filter(Boolean))]}/><div className="my-4 max-w-xs"><SelectField label="เรียงลำดับ" value={sort} onChange={v=>{setSort(v);setPage(1);}} options={[{value:"newest",label:"วันที่ล่าสุด"},{value:"oldest",label:"วันที่เก่าสุด"},{value:"number",label:"เลขที่ใบแจ้งซ่อม"}]}/></div>
    <FactoryDataTable
      variant="history"
      selection={{ ...repairExport(equipment), allRows: matched }}
      minWidth={1200}
      rows={matched.slice((current - 1) * 10, current * 10)}
      rowKey={(row) => row.id}
      emptyMessage={requests.length ? "ไม่พบงานซ่อมที่ตรงกับตัวกรอง" : "ยังไม่มีใบแจ้งซ่อม"}
      pagination={<Pagination page={current} pageSize={10} total={matched.length} onChange={setPage} />}
      columns={[
        { key: "number", label: "เลขที่ใบแจ้งซ่อม", render: (row) => <Link className="font-medium text-primary underline-offset-4 hover:underline" href={`/repair-requests/${row.id}`}>{row.number}</Link> },
        { key: "date", label: "วันที่แจ้ง", render: (row) => row.requestDate },
        { key: "equipment", label: "เครื่องจักร / อุปกรณ์", textOverflow: "wrap", render: (row) => equipment.find((item) => item.id === row.equipmentId)?.name || "ยังไม่เลือก" },
        { key: "title", label: "อาการเสีย", width: 200, textOverflow: "wrap", render: (row) => row.title },
        { key: "requester", label: "ผู้แจ้ง / แผนก", render: (row) => <>{row.requester || "—"}<p className="text-xs text-muted-foreground">{row.department}</p></> },
        { key: "priority", label: "ความเร่งด่วน", render: (row) => <PriorityBadge priority={row.priority} /> },
        { key: "technician", label: "ผู้รับผิดชอบ", render: (row) => row.technician || "ยังไม่มอบหมาย" },
        { key: "status", label: "สถานะ", render: (row) => <RepairBadge status={row.status} /> },
        { key: "actions", label: "จัดการ", render: (row) => <RowActionMenu readOnly><RowActionItem asChild><Link href={`/repair-requests/${row.id}`}>รายละเอียด</Link></RowActionItem></RowActionMenu> },
      ]}
    />
  </SectionCard></div>;
}

"use client";
import { ThaiDateInput } from "@/src/components/ui/thai-date-input";
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { useMasterData } from "../master-data/master-provider";
import { equipmentAdapter, priorities, statuses, technicianAdapter, type Repair, type RepairFilters, type RepairStatus } from "./repair-domain";
import { PageHeader, SectionCard, SelectField, StatusBadge } from "@/src/components/factory/patterns";
import { Button } from "@/src/components/ui/button";
import { Input } from "@/src/components/ui/input";
import { Textarea } from "@/src/components/ui/textarea";
import { Label } from "@/src/components/ui/label";
export { PageHeader, SectionCard, SelectField, Button, Input, Textarea, Label };
export function useEquipment() { return equipmentAdapter(useMasterData().state.rows); }
export function useTechnicians() { return technicianAdapter(useMasterData().state.personnel); }
export function useReportTime() {
    const [value, setValue] = useState("");

    useEffect(() => {
        const timer = window.setTimeout(() => {
            setValue(new Date().toISOString());
        }, 0);

        return () => window.clearTimeout(timer);
    }, []);

    return value;
}
export function DemoNotice() { return <p role="note" className="rounded-lg border bg-muted/40 p-3 text-sm text-muted-foreground">MAINTENANCE DEMO · ข้อมูลและบทบาทจำลอง ไม่ส่งงานจริง ไม่หักสต็อก · แชร์ข้อมูลระหว่างหน้าในแท็บนี้ รีโหลดจะคืนข้อมูลตั้งต้น · Equipment อ้างอิง Master ของ Demo Provider ไม่ใช่ Settings PostgreSQL</p>; }
export function MaintenanceHeader({ title, description, actions }: { title: string; description?: string; actions?: ReactNode }) { return <><PageHeader title={title} description={description} actions={actions} /><div className="flex flex-wrap gap-2" aria-label="หน้าซ่อมบำรุง">{[["/repair-requests", "ใบแจ้งซ่อม"], ["/maintenance-work", "งานของช่าง"], ["/equipment", "รายการอุปกรณ์"], ["/maintenance-reports", "รายงานซ่อมบำรุง"]].map(([href, label]) => <Button key={href} variant="outline" size="sm" asChild><Link href={href}>{label}</Link></Button>)}</div><DemoNotice /></>; }
export function RepairBadge({ status }: { status: RepairStatus }) { return <StatusBadge tone={status === "CANCELLED" ? "destructive" : ["COMPLETED", "CLOSED"].includes(status) ? "success" : ["IN_PROGRESS", "WAITING_PARTS", "PENDING_INSPECTION"].includes(status) ? "warning" : "neutral"}>{statuses[status]}</StatusBadge>; }
export function PriorityBadge({ priority }: { priority: Repair["priority"] }) { return <StatusBadge tone={priority === "CRITICAL" ? "destructive" : priority === "URGENT" ? "warning" : "neutral"}>{priorities[priority]}</StatusBadge>; }
export function Field({ name, label, value, onChange, type = "text", multiline = false, error, readOnly = false }: { name: string; label: string; value: string; onChange?: (value: string) => void; type?: string; multiline?: boolean; error?: string; readOnly?: boolean }) { const props = { id: `repair-${name}`, value, onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => onChange?.(e.target.value), readOnly, "aria-invalid": !!error, "aria-describedby": error ? `repair-${name}-error` : undefined }; return <div className="grid min-w-0 gap-2"><Label htmlFor={props.id}>{label}</Label>{multiline ? <Textarea {...props} rows={3} /> : type === "date" || type === "datetime-local" ? <ThaiDateInput id={props.id} type={type} value={value} onValueChange={onChange} readOnly={readOnly} aria-invalid={props["aria-invalid"]} aria-describedby={props["aria-describedby"]} /> : <Input {...props} type={type} />}{error && <p id={`repair-${name}-error`} className="text-sm text-danger">{error}</p>}</div>; }
export function Values({ values }: { values: [string, ReactNode][] }) { return <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{values.map(([label, value]) => <div key={label} className="min-w-0"><dt className="text-xs text-muted-foreground">{label}</dt><dd className="mt-1 whitespace-pre-wrap wrap-break-word text-sm">{value || "—"}</dd></div>)}</dl>; }
export function Metrics({ items }: { items: [string, string | number][] }) { return <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{items.map(([label, value]) => <SectionCard key={label} title={label}><p className="text-2xl font-semibold tabular-nums">{value}</p></SectionCard>)}</div>; }
export function RepairFiltersUI({ filters, onChange, departments, equipment, report = false }: { filters: RepairFilters; onChange: (f: RepairFilters) => void; departments: string[]; equipment: ReturnType<typeof useEquipment>; report?: boolean }) { const technicians = useTechnicians(); const set = (key: keyof RepairFilters, value: string) => onChange({ ...filters, [key]: value }); const all = (values: { value: string; label: string }[]) => [{ value: "all", label: "ทั้งหมด" }, ...values]; return <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{!report && <Field name="search" label="ค้นหาเลขที่ / อุปกรณ์ / อาการเสีย" value={filters.search} onChange={v => set("search", v)} />}<SelectField label="สถานะ" value={filters.status} onChange={v => set("status", v)} options={all(Object.entries(statuses).map(([value, label]) => ({ value, label })))} />{!report && <><SelectField label="ความเร่งด่วน" value={filters.priority} onChange={v => set("priority", v)} options={all(Object.entries(priorities).map(([value, label]) => ({ value, label })))} /><SelectField label="ช่างผู้รับผิดชอบ" value={filters.technician} onChange={v => set("technician", v)} options={all(technicians.map(value => ({ value: value.name, label: value.name })))} /></>}<SelectField label="แผนก" value={filters.department} onChange={v => set("department", v)} options={all(departments.map(value => ({ value, label: value })))} /><SelectField label="อุปกรณ์" value={filters.equipmentId} onChange={v => set("equipmentId", v)} options={all(equipment.map(e => ({ value: e.id, label: `${e.code} · ${e.name}` })))} /><Field name="from" label="ตั้งแต่วันที่" type="date" value={filters.from} onChange={v => set("from", v)} /><Field name="to" label="ถึงวันที่" type="date" value={filters.to} onChange={v => set("to", v)} />{filters.from && filters.to && filters.to < filters.from && <p role="alert" className="text-sm text-danger">วันที่สิ้นสุดต้องไม่ก่อนวันที่เริ่มต้น</p>}</div>; }

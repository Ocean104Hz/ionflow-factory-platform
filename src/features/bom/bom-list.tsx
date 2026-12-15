"use client";
import { useState } from "react";
import {
  Plus,
  Filter,
  Settings2,
  Search,
  ArrowRight,
  PackagePlus,
  ClipboardList,
  FlaskConical,
  Eye,
  Pencil,
  Box,
  Beaker,
  FilePlus2,
  Trash2,
  X,
} from "lucide-react";
import { ConfirmDialog } from "@/src/components/factory/confirm-dialog";
import { Button } from "@/src/components/ui/button";
import { Input } from "@/src/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/src/components/ui/popover";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogClose,
} from "@/src/components/ui/dialog";
import {
  SelectField,
  FactoryDataTable,
  Pagination,
  EmptyState,
  type Column,
} from "@/src/components/factory/patterns";
import { dateTime } from "@/src/lib/formatters";
import { useBOM } from "./bom-provider";
import { productTypes, formulaStatuses, canHaveFormula, type Master } from "./bom-domain";
import { BOMMasterForm } from "./bom-master-form";
import { BOMFormulaForm } from "./bom-formula-form";
import {
  BOMMasterDetail,
  BOMFormulaDetail,
} from "./bom-formula-detail";
import { BOMExcelActions } from "./bom-excel-import";

type Panel =
  | { type: "master" | "masterEdit"; id?: string }
  | { type: "formulaNew"; masterId: string }
  | { type: "formula" | "formulaEdit"; id: string }
  | null;
const initialFilters = {
  search: "",
  type: "all",
  company: "all",
  process: "all",
  category: "all",
  brand: "all",
  department: "all",
  status: "all",
  unit: "all",
  availability: "all",
};
const metadata = {
  company: "บริษัท",
  process: "กระบวนการผลิต",
  category: "หมวดสินค้า",
  brand: "แบรนด์",
  department: "ฝ่าย / แผนก",
  unit: "หน่วย",
} as const;
export function BOMList() {
  const { state, loading, error, retry, removeMaster } = useBOM();
  const [panel, setPanel] = useState<Panel>(null);
  const [selectedMasterId, setSelectedMasterId] = useState<string | null>(null);
  const [draft, setDraft] = useState(initialFilters);
  const [filters, setFilters] = useState(initialFilters);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState("10");
  const [message, setMessage] = useState("");
  const [advanced, setAdvanced] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const filtered = state.masters.filter((m) => {
    const formulas = state.formulas.filter((f) => f.masterId === m.id);
    return (
      `${m.code} ${m.name}`
        .toLowerCase()
        .includes(filters.search.trim().toLowerCase()) &&
      (filters.type === "all" || filters.type === m.type) &&
      Object.keys(metadata).every(
        (key) =>
          filters[key as keyof typeof metadata] === "all" ||
          filters[key as keyof typeof metadata] ===
          m[key as keyof typeof metadata],
      ) &&
      (filters.status === "all" ||
        formulas.some((f) => f.status === filters.status)) &&
      (filters.availability === "all" ||
        (filters.availability === "has"
          ? formulas.length > 0
          : filters.availability === "none"
            ? formulas.length === 0
            : !m.defaultFormulaId))
    );
  });
  const total = filtered.length;
  const current = Math.min(
    page,
    Math.max(1, Math.ceil(total / Number(pageSize))),
  );
  const rows = filtered.slice((current - 1) * Number(pageSize), current * Number(pageSize));
  const masterFormulas = (m: Master) =>
    state.formulas.filter((f) => f.masterId === m.id);
  const columns: Column<Master>[] = [
    {
      key: "code",
      label: "รหัสสินค้า",
      width: 260,
      render: (m) => <div className="font-bold text-primary dark:text-foreground">{m.code}</div>,
    },
    {
      key: "name",
      label: "ชื่อสินค้า / วัตถุดิบ",
      width: 260,
      render: (m) => (
        <span className="block min-w-0 font-medium text-slate-700 dark:text-foreground">{m.name}</span>
      ),
    },
    {
      key: "type",
      label: "ประเภท",
      width: 170,
      render: (m) => (
        <span className="inline-flex whitespace-nowrap rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">{productTypes[m.type]}</span>
      ),
    },
    { key: "usage", label: "ประเภทการใช้งาน", width: 180, render: (m) => <div className="max-w-56 text-slate-600 dark:text-muted-foreground">{m.usageType || "-"}</div> },
    {
      key: "default",
      label: "สูตรค่าเริ่มต้น",
      width: 180,
      render: (m) => {
        const formula = state.formulas.find((f) => f.id === m.defaultFormulaId);
        return <div className="font-semibold text-primary dark:text-foreground">{canHaveFormula(m) ? formula?.code ?? "-" : "-"}</div>;
      },
    },
    {
      key: "count",
      label: "จำนวนสูตร",
      width: 180,
      render: (m) => <div className="text-center tabular-nums">{canHaveFormula(m) ? `${masterFormulas(m).length} สูตร` : "-"}</div>,
    },
    {
      key: "status",
      label: "สถานะ",
      width: 190,
      render: (m) => {
        const formula = state.formulas.find((f) => f.id === m.defaultFormulaId);
        const tone = formula?.status === "ACTIVE" ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-300" : formula?.status === "INACTIVE" ? "border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900 dark:bg-rose-950 dark:text-rose-300" : "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-300";
        return <div className="whitespace-nowrap">{!canHaveFormula(m) ? <span className="rounded-full border border-primary/20 bg-primary/5 px-2.5 py-1 text-xs font-semibold text-primary dark:text-foreground">ข้อมูลสต็อก</span> : formula ? <span className={`inline-flex rounded-full border px-2.5 py-1 text-xs font-semibold ${tone}`}>{formulaStatuses[formula.status]}</span> : masterFormulas(m).length ? <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-700">ยังไม่กำหนดค่าเริ่มต้น</span> : <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-500">ยังไม่มีสูตร</span>}</div>;
      },
    },
    {
      key: "updated",
      label: "อัปเดตล่าสุด",
      width: 180,
      render: (m) => (
        <span className="whitespace-nowrap text-xs text-muted-foreground">{dateTime(m.updatedAt)}</span>
      ),
    },
    {
      key: "actions",
      label: "การทำงาน",
      width: 320,
      hideable: false,
      render: (m) => (
        <div className="flex flex-nowrap items-center justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="size-9 shrink-0 rounded-lg border-itech-primary bg-card text-itech-primary shadow-none hover:bg-primary/5 dark:text-foreground"
            aria-label={`${canHaveFormula(m) ? "ดูสูตร" : "ดูข้อมูลวัตถุดิบ"} ${m.code}`}
            title={canHaveFormula(m) ? "ดูสูตร" : "ดูข้อมูลวัตถุดิบ"}
            onClick={() => { setSelectedMasterId(m.id); setPanel({ type: "master", id: m.id }); }}
          >
            <Eye aria-hidden="true" className="size-4" />
          </Button>

          <Button
            type="button"
            variant="outline"
            size="icon"
            disabled={m.id.startsWith("settings-")}
            className="size-9 shrink-0 rounded-lg bg-card text-itech-primary shadow-none hover:border-itech-primary hover:bg-primary/5 dark:text-foreground"
            aria-label={`แก้ไข ${m.code}`}
            title="แก้ไขข้อมูลหลัก"
            onClick={() => { setSelectedMasterId(m.id); setPanel({ type: "masterEdit", id: m.id }); }}
          >
            <Pencil aria-hidden="true" className="size-4" />
          </Button>

          {canHaveFormula(m) && (
            <Button type="button" variant="outline" size="icon" className="size-9 shrink-0 rounded-lg border-slate-200 bg-white text-primary hover:border-primary hover:bg-primary-hover/10" aria-label={`เพิ่มสูตร ${m.code}`} title="เพิ่มสูตร" onClick={() => { setSelectedMasterId(m.id); setPanel({ type: "formulaNew", masterId: m.id }); }}>
              <Plus aria-hidden="true" className="size-4" />
            </Button>
          )}

          <ConfirmDialog
            title={`ลบข้อมูลหลัก ${m.code}?`}
            description="จะลบได้เฉพาะรายการที่ไม่มีสูตรและไม่ถูกใช้เป็นส่วนประกอบ ไม่มีการลบสูตรแบบต่อเนื่อง"
            trigger={
              <Button
                type="button"
                variant="outline"
                size="icon"
                disabled={m.id.startsWith("settings-")}
                className="size-9 shrink-0 rounded-lg border-rose-200 bg-card text-rose-600 shadow-none hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700 dark:border-rose-900 dark:hover:bg-rose-950"
                aria-label={`ลบรายการ ${m.code}`}
                title="ลบรายการหลัก"
              >
                <Trash2 aria-hidden="true" className="size-4" />
              </Button>
            }
            onConfirm={async () => {
              setDeleteError("");

              try {
                await removeMaster(m.id);
                setMessage(`ลบข้อมูลหลัก ${m.code} แล้ว`);
              } catch (e) {
                setDeleteError(
                  e instanceof Error
                    ? e.message
                    : "ไม่สามารถลบข้อมูลหลักได้",
                );
              }
            }}
          />
        </div>
      ),
    },
  ];
  function renderPanel() {
    if (!panel) return null;
    if (panel.type === "masterEdit" && !panel.id)
      return (
        <BOMMasterForm
          onSaved={(id) => {
            setPanel({ type: "master", id });
            setMessage("สร้างข้อมูลหลักแล้ว");
          }}
          onClose={() => setPanel(null)}
        />
      );
    if (panel.type === "master" || panel.type === "masterEdit") {
      const master = state.masters.find((m) => m.id === panel.id);
      if (!master) return <EmptyState title="ไม่พบข้อมูลหลักนี้แล้ว" />;
      return panel.type === "masterEdit" ? (
        <BOMMasterForm
          initial={master}
          onSaved={(id) => {
            setPanel({ type: "master", id });
            setMessage("แก้ไขข้อมูลหลักแล้ว");
          }}
          onClose={() => setPanel({ type: "master", id: master.id })}
        />
      ) : (
        <BOMMasterDetail
          master={master}
          onEdit={() => setPanel({ type: "masterEdit", id: master.id })}
          onNewFormula={() =>
            setPanel({ type: "formulaNew", masterId: master.id })
          }
          onViewFormula={(id) => setPanel({ type: "formula", id })}
          onEditFormula={(id) => setPanel({ type: "formulaEdit", id })}
          onDeleted={() => {
            setPanel(null);
            setMessage("ลบข้อมูลหลักแล้ว");
          }}
        />
      );
    }
    if (panel.type === "formulaNew") {
      const master = state.masters.find((m) => m.id === panel.masterId);
      return master ? (
        <BOMFormulaForm
          master={master}
          onSaved={(id) => {
            setPanel({ type: "formula", id });
            setMessage("สร้างเวอร์ชันสูตรใหม่แล้ว");
          }}
          onClose={() => setPanel({ type: "master", id: master.id })}
        />
      ) : (
        <EmptyState title="ไม่พบสินค้าต้นทาง" />
      );
    }
    const formula = state.formulas.find((f) => f.id === panel.id);
    const master = state.masters.find((m) => m.id === formula?.masterId);
    if (!formula || !master) return <EmptyState title="ไม่พบสูตรนี้แล้ว" />;
    return panel.type === "formulaEdit" ? (
      <BOMFormulaForm
        master={master}
        initial={formula}
        onSaved={(id) => {
          setPanel({ type: "formula", id });
          setMessage("แก้ไขสูตรแล้ว");
        }}
        onClose={() => setPanel({ type: "formula", id: formula.id })}
      />
    ) : (
      <BOMFormulaDetail
        master={master}
        formula={formula}
        onEdit={() => setPanel({ type: "formulaEdit", id: formula.id })}
        onBack={() => setPanel({ type: "master", id: master.id })}
      />
    );
  }
  return (
    <div className="factory-itech-theme mx-auto min-w-0 max-w-[1600px] space-y-5">
      <section className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <div className="mb-2 flex items-center gap-2 text-xs font-medium text-slate-500"><span>การผลิต</span><span>/</span><span className="text-primary">สูตรผสมวัตถุดิบ</span></div>
          <h1 className="text-3xl font-black tracking-tight text-primary">สูตรผสมวัตถุดิบ</h1>
          <p className="mt-2 text-sm text-slate-500">จัดการรายการสินค้า วัตถุดิบ และสูตรการผลิตแต่ละเวอร์ชัน</p>
        </div>
        <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:flex-wrap sm:justify-end">
            <div className="relative block w-full min-w-0 sm:w-[280px]">
              <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input id="bom-search" aria-label="ค้นหาสินค้า / วัตถุดิบ" placeholder="ค้นหารหัสสินค้า หรือชื่อสินค้า..." value={draft.search} onChange={(e) => {
                const search = e.target.value;
                setDraft((previous) => ({ ...previous, search }));
                setFilters((previous) => ({ ...previous, search }));
                setPage(1);
              }} className="h-12 w-full rounded-xl border border-slate-200 bg-white pl-10 pr-4 text-sm outline-none focus:border-accent focus:ring-4 focus:ring-ring/15" onClick={(event) => event.currentTarget.select()} />
            </div>
            <BOMExcelActions onImported={() => { setPage(1); setMessage("นำเข้าข้อมูลสำเร็จ"); }} />
            <Button className="inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-itech-primary! px-5 text-sm font-bold text-white! shadow-[0_8px_20px_rgba(30,56,104,0.18)] transition hover:-translate-y-0.5 hover:bg-[#143457]! focus:outline-none focus-visible:ring-4 focus-visible:ring-ring/40" disabled={loading || Boolean(error)} onClick={() => setPanel({ type: "masterEdit" })}>
              <Plus />
              เพิ่มรายการหลัก
            </Button>
        </div>
      </section>
      {error && <div><p role="alert">{error}</p><Button onClick={retry}>ลองใหม่</Button></div>}
      <section aria-label="ขั้นตอนการจัดการสูตร" className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5 dark:border-border dark:bg-card">
        <div className="grid items-stretch gap-3 lg:grid-cols-[1fr_54px_1fr_54px_1fr]">
          {[
            { title: "สร้างรายการหลัก", description: "กำหนดสินค้า วัตถุดิบ หรือสินค้ากึ่งสำเร็จรูป", icon: PackagePlus },
            { title: "เพิ่มสูตรการผลิต", description: "สร้างเวอร์ชันและส่วนประกอบของแต่ละสูตร", icon: ClipboardList },
            { title: "ดูและจัดการสูตร", description: "ตรวจสอบ แก้ไข และกำหนดสถานะการใช้งาน", icon: FlaskConical },
          ].map(({ title, description, icon: Icon }, index) => (
            <div key={title} className={`flex gap-4 rounded-2xl border p-4 ${index === 0 ? "lg:col-start-1" : index === 1 ? "lg:col-start-3" : "lg:col-start-5"} ${index === 1 ? "border-teal-200 bg-teal-50/70 text-teal-700 dark:border-teal-900 dark:bg-teal-950/30 dark:text-teal-300" : "border-primary/20 bg-primary/5 text-primary dark:text-foreground"}`}>
              <div className="relative flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-white shadow-sm dark:bg-card">
                <Icon aria-hidden="true" className="h-6 w-6" />
                <span className={`absolute -left-1 -top-1 flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-black text-white ${index === 1 ? "bg-teal-700" : "bg-itech-primary"}`}>{index + 1}</span>
              </div>
              <div><h2 className="font-bold">{title}</h2><p className="mt-1 text-xs leading-5 text-slate-600 dark:text-muted-foreground">{description}</p></div>
            </div>
          ))}
          <div className="hidden items-center justify-center text-slate-300 lg:col-start-2 lg:row-start-1 lg:flex"><ArrowRight aria-hidden="true" className="h-6 w-6" /></div>
          <div className="hidden items-center justify-center text-slate-300 lg:col-start-4 lg:row-start-1 lg:flex"><ArrowRight aria-hidden="true" className="h-6 w-6" /></div>
        </div>
      </section>
      <section aria-label="สรุปข้อมูล BOM" className="grid overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm sm:grid-cols-3 sm:divide-x sm:divide-slate-100 dark:border-border dark:bg-card dark:divide-border">
        {[
          { label: "รายการหลักทั้งหมด", count: state.masters.length, icon: Box, unit: "รายการ", tone: "bg-primary/10 text-primary dark:text-foreground" },
          { label: "สูตร BOM ทั้งหมด", count: state.formulas.length, icon: Beaker, unit: "สูตร", tone: "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300" },
          { label: "รายการที่ยังไม่มีสูตร", count: state.masters.filter((m) => canHaveFormula(m) && !masterFormulas(m).length).length, icon: FilePlus2, unit: "รายการ", tone: "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300" },
        ].map(({ label, count, icon: Icon, unit, tone }) => (
          <div key={label} className="flex items-center gap-4 p-5">
            <span className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl ${tone}`}><Icon aria-hidden="true" className="h-6 w-6" /></span>
            <div><p className="text-sm font-semibold text-slate-500 dark:text-muted-foreground">{label}</p><p className="mt-1 text-2xl font-black tabular-nums text-primary dark:text-foreground">{count.toLocaleString("th-TH")} <span className="text-xs font-medium text-slate-400">{unit}</span></p></div>
          </div>
        ))}
      </section>
      {deleteError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-300"
        >
          <span>{deleteError}</span>

          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setDeleteError("")}
          >
            ปิด
          </Button>
        </div>
      )}
      <section aria-labelledby="bom-table-heading" className="min-w-0 overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm dark:border-border dark:bg-card">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4 dark:border-border">
          <div><h2 id="bom-table-heading" className="text-lg font-bold text-primary dark:text-foreground">รายการสินค้าและวัตถุดิบ</h2><p className="mt-0.5 text-xs text-slate-500 dark:text-muted-foreground" role="status">ทั้งหมด {total.toLocaleString("th-TH")} รายการ{message ? ` · ${message}` : ""}</p></div>
          <div className="flex items-center gap-2">
            <Popover open={advanced} onOpenChange={(open) => { if (open) setDraft(filters); setAdvanced(open); }}>
              <PopoverTrigger asChild><Button type="button" variant="outline" className="h-10 rounded-xl border-slate-200 bg-white px-4 font-bold text-primary shadow-none hover:border-primary hover:bg-primary/5 dark:bg-card dark:text-foreground"><Filter aria-hidden="true" />ตัวกรอง{Object.entries(filters).filter(([key,value]) => key !== "search" && value !== "all").length > 0 && <span>({Object.entries(filters).filter(([key,value]) => key !== "search" && value !== "all").length})</span>}</Button></PopoverTrigger>
              <PopoverContent align="end" className="max-h-[75dvh] w-[min(560px,calc(100vw-32px))] overflow-y-auto rounded-2xl p-5">
                <h3 className="mb-4 font-bold text-primary dark:text-foreground">ตัวกรองรายการสินค้าและวัตถุดิบ</h3>
                <form onSubmit={(e) => { e.preventDefault(); setFilters(draft); setPage(1); setAdvanced(false); }}>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <SelectField
            label="ประเภทสินค้า"
            value={draft.type}
            onChange={(type) => setDraft({ ...draft, type })}
            options={[
              { value: "all", label: "ทุกประเภท" },
              ...Object.entries(productTypes).map(([value, label]) => ({
                value,
                label,
              })),
            ]}
          />

                {(Object.keys(metadata) as (keyof typeof metadata)[]).map(
                  (key) => (
                    <SelectField
                      key={key}
                      label={metadata[key]}
                      value={draft[key]}
                      onChange={(v) => setDraft({ ...draft, [key]: v })}
                      options={[
                        { value: "all", label: "ทั้งหมด" },
                        ...[
                          ...new Set(
                            state.masters.map((m) => m[key]).filter(Boolean),
                          ),
                        ].map((v) => ({ value: v, label: v })),
                      ]}
                    />
                  ),
                )}
                <SelectField
                  label="สถานะสูตรที่มี"
                  value={draft.status}
                  onChange={(status) => setDraft({ ...draft, status })}
                  options={[
                    { value: "all", label: "ทั้งหมด" },
                    ...Object.entries(formulaStatuses).map(([value, label]) => ({
                      value,
                      label,
                    })),
                  ]}
                />
                <SelectField
                  label="การมีสูตร"
                  value={draft.availability}
                  onChange={(availability) =>
                    setDraft({ ...draft, availability })
                  }
                  options={[
                    { value: "all", label: "ทั้งหมด" },
                    { value: "has", label: "มีสูตร" },
                    { value: "none", label: "ไม่มีสูตร" },
                  ]}
                />

                  </div>
                  <div className="mt-5 flex justify-end gap-2 border-t pt-4">
                    <Button type="button" variant="outline" onClick={() => { const next = {...initialFilters, search: filters.search}; setDraft(next); setFilters(next); setPage(1); setAdvanced(false); }}>ล้างตัวกรอง</Button>
                    <Button type="submit" className="factory-itech-button-primary">ใช้ตัวกรอง</Button>
                  </div>
                </form>
              </PopoverContent>
            </Popover>
            <Popover>
              <PopoverTrigger asChild><Button type="button" variant="outline" size="icon" className="size-10 rounded-xl border-slate-200 bg-white text-slate-500 shadow-none hover:border-primary hover:bg-primary/5 dark:bg-card" aria-label="ตั้งค่าตาราง" title="ตั้งค่าตาราง"><Settings2 aria-hidden="true" /></Button></PopoverTrigger>
              <PopoverContent align="end" className="w-48 rounded-xl"><SelectField label="จำนวนต่อหน้า" value={pageSize} onChange={(value) => { setPageSize(value); setPage(1); }} options={[5,10,25,50].map(n => ({value:String(n),label:`${n} รายการ`}))} /></PopoverContent>
            </Popover>
          </div>
        </div>
        <div className="min-w-0 [&>.factory-table]:rounded-none [&>.factory-table]:border-0 [&>.factory-table]:shadow-none [&>.factory-table>div:first-child]:border-slate-100 [&>.factory-table>div:first-child]:bg-white [&>.factory-table>div:first-child]:px-4 [&>.factory-table>div:first-child]:py-4 [&>.factory-table>div:first-child_button]:rounded-xl [&>.factory-table>div:first-child_button]:shadow-none [&_tbody_tr]:h-16 [&_tbody_tr]:bg-white! [&_tbody_tr]:border-slate-200 [&_tbody_tr:hover]:bg-history-hover! [&_tbody_tr[data-state=selected]]:bg-history-hover! [&_tbody_tr[data-state=selected]]:shadow-[inset_3px_0_0_var(--primary)] [&_td]:py-3 [&_td]:text-sm [&_th[data-column-key=count]]:text-center [&_th[data-column-key=actions]]:text-right [&_.factory-history-pagination]:bg-white [&_.factory-history-pagination]:px-5 [&_.factory-history-pagination]:py-3 dark:[&>.factory-table>div:first-child]:bg-card dark:[&_tbody_tr]:bg-card! dark:[&_tbody_tr:hover]:bg-muted! dark:[&_tbody_tr[data-state=selected]]:bg-muted! dark:[&_.factory-history-pagination]:bg-card">
          <FactoryDataTable variant="history"
            columns={columns}
            rows={rows}
            rowKey={(m) => m.id}
            rowState={(m) => m.id === selectedMasterId ? "selected" : undefined}
            minWidth={1500}
            state={loading ? "loading" : "normal"}
            pagination={
              <Pagination
                variant="history"
                page={current}
                pageSize={Number(pageSize)}
                total={total}
                onChange={setPage}
                summary={<>แสดง {rows.length} จาก {total.toLocaleString("th-TH")} รายการ · {pageSize} รายการต่อหน้า</>}
              />
            }
          />
        </div>
      </section>
      <Dialog
        open={!!panel}
        onOpenChange={(open) => {
          if (!open) setPanel(null);
        }}
      >
        <DialogContent showCloseButton={false} className={`factory-itech-theme flex max-h-[92vh] w-[calc(100%-2rem)] flex-col gap-0 overflow-hidden rounded-3xl border-0 bg-white p-0 shadow-2xl ${panel?.type === "masterEdit" ? "sm:max-w-3xl" : panel?.type === "formula" ? "sm:max-w-5xl" : panel?.type === "formulaNew" || panel?.type === "formulaEdit" ? "sm:max-w-6xl" : "sm:max-w-[1680px]"}`}>
          <DialogHeader className="relative shrink-0 gap-0 border-b border-slate-100 bg-white px-6 py-5 pr-16 text-left">
            <DialogTitle className="text-xl font-bold leading-normal text-primary">
              {panel?.type === "masterEdit"
                  ? panel.id ? "แก้ไขข้อมูลรายการหลัก" : "เพิ่มรายการหลัก"
                  : panel?.type === "master"
                    ? (() => { const item = state.masters.find((m) => m.id === panel.id); return item && !canHaveFormula(item) ? "ข้อมูลวัตถุดิบ" : "สูตรการผลิตภายใต้รายการนี้"; })()
                    : panel?.type === "formulaNew"
                      ? "เพิ่มสูตรการผลิต"
                      : panel?.type === "formulaEdit"
                        ? "แก้ไขสูตรการผลิต"
                        : state.formulas.find((f) => f.id === panel?.id)?.name ?? "รายละเอียดสูตร BOM"}
            </DialogTitle>
            <DialogDescription className="mt-1 text-sm text-slate-500">
              {(() => {
                if (!panel) return "";
                if (panel.type === "masterEdit" && !panel.id) return "สร้างสินค้า วัตถุดิบ หรือสินค้ากึ่งสำเร็จรูปสำหรับผูกสูตร";
                if (panel.type === "formula" || panel.type === "formulaEdit") {
                  const formula = state.formulas.find((f) => f.id === panel.id);
                  return formula ? `${formula.code} · ${formula.version}` : "";
                }
                const id = panel.type === "formulaNew" ? panel.masterId : panel.id;
                const item = state.masters.find((m) => m.id === id);
                return item ? `${item.code} · ${item.name}` : "";
              })()}
            </DialogDescription>
            <DialogClose asChild><button type="button" className="absolute right-6 top-5 rounded-xl p-2 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label="ปิดหน้าต่าง"><X className="h-5 w-5" /></button></DialogClose>
          </DialogHeader>
          <div
            className={panel?.type === "masterEdit" || panel?.type === "formulaNew" || panel?.type === "formulaEdit" ? "min-h-0 overflow-y-auto overscroll-contain bg-white" : panel?.type === "master" && state.masters.some((item) => item.id === panel.id && canHaveFormula(item)) ? "min-h-0 overflow-y-auto overscroll-contain bg-primary/5 p-4 sm:p-5" : "min-h-0 overflow-y-auto overscroll-contain p-5"}
            tabIndex={0}
            role="region"
            aria-label="รายละเอียด BOM เลื่อนเพื่อดูข้อมูลเพิ่มเติม"
          >
            <div key={panel ? JSON.stringify(panel) : "closed"}>
              {renderPanel()}
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

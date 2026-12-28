"use client";
import { useState } from "react";
import { Plus, Pencil, Star, Trash2, Box, CheckCircle2, XCircle, Eye, FilePlus2, ChevronDown, X } from "lucide-react";
import { Button } from "@/src/components/ui/button";
import { ConfirmDialog } from "@/src/components/factory/confirm-dialog";
import {
  SectionCard,
  InfoGrid,
  InfoRow,
  StatusBadge,
  FactoryDataTable,
  type Column,
} from "@/src/components/factory/patterns";
import { dateTime } from "@/src/lib/formatters";
import { useBOM } from "./bom-provider";
import { BOMExcelActions } from "./bom-excel-import";
import { formatThaiDate } from "@/src/lib/date/thai-date";
import {
  productTypes,
  formulaStatuses,
  canHaveFormula,
  isStockIngredientComponent,
  type Master,
  type Formula,
  type Component,
} from "./bom-domain";
export const formulaTone = (status: Formula["status"]) =>
  status === "ACTIVE"
    ? ("success" as const)
    : status === "DRAFT"
      ? ("warning" as const)
      : ("neutral" as const);

type BOMMasterDetailProps = {
  master: Master;
  onEdit: () => void;
  onNewFormula: () => void;
  onViewFormula: (id: string) => void;
  onEditFormula: (id: string) => void;
  onDeleted: () => void;
};

export function BOMMasterDetail(props: BOMMasterDetailProps) {
  // Preserve the existing stock-only screen; stock movement parity is a separate task.
  if (!canHaveFormula(props.master)) return <BOMStockFallback {...props} />;
  return <BOMManufacturedFormulaList {...props} />;
}

const formulaActionClass = "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-primary transition hover:border-primary hover:bg-primary/5 focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50";

function BOMManufacturedFormulaList({ master, onNewFormula, onViewFormula, onEditFormula }: BOMMasterDetailProps) {
  const { state, setDefault, removeFormula } = useBOM();
  const [showAll, setShowAll] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const formulas = state.formulas.filter((formula) => formula.masterId === master.id);
  const visibleFormulas = showAll ? formulas : formulas.slice(0, 5);
  const defaultFormula = formulas.find((formula) => formula.id === master.defaultFormulaId);

  async function run(action: () => Promise<unknown>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "ทำรายการไม่ได้");
    } finally {
      setBusy(false);
    }
  }

  const columns: Column<Formula>[] = [
    {
      key: "code", label: "รหัสสูตร", width: 180,
      render: (formula) => <div className="font-bold text-primary">{formula.code}{master.defaultFormulaId === formula.id ? <span className="ml-2 inline-flex rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-bold text-white">ค่าเริ่มต้น</span> : null}</div>,
    },
    { key: "version", label: "เวอร์ชัน", width: 180, render: (formula) => formula.version },
    { key: "name", label: "ใช้สำหรับการผลิต", width: 256, render: (formula) => formula.name },
    { key: "date", label: "วันที่เริ่มใช้", width: 180, render: (formula) => <div className="whitespace-nowrap text-slate-500">{formatThaiDate(formula.effectiveDate) || "-"}</div> },
    {
      key: "status", label: "สถานะ", width: 180,
      render: (formula) => {
        const tone = formula.status === "ACTIVE" ? "border-emerald-200 bg-emerald-50 text-emerald-700" : formula.status === "DRAFT" ? "border-amber-200 bg-amber-50 text-amber-700" : "border-rose-200 bg-rose-50 text-rose-700";
        return <span className={`inline-flex whitespace-nowrap rounded-full border px-2.5 py-1 text-xs font-semibold ${tone}`}>{formulaStatuses[formula.status]}</span>;
      },
    },
    {
      key: "actions", label: "การทำงาน", width: 200, hideable: false,
      render: (formula) => {
        const isDefault = master.defaultFormulaId === formula.id;
        const defaultLabel = isDefault ? "ยกเลิกค่าเริ่มต้น" : "ตั้งเป็นค่าเริ่มต้น";
        return <div className="flex justify-end gap-2">
          <button type="button" disabled={busy || (!isDefault && formula.status !== "ACTIVE")} onClick={() => void run(() => setDefault(master.id, isDefault ? null : formula.id))} className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border transition disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-primary ${isDefault ? "border-amber-200 bg-amber-50 text-amber-700 hover:bg-amber-100" : "border-emerald-200 bg-white text-emerald-700 hover:bg-emerald-50"}`} aria-label={`${defaultLabel} ${formula.code}`} title={defaultLabel}>{isDefault ? <XCircle className="h-3.5 w-3.5" /> : <CheckCircle2 className="h-3.5 w-3.5" />}</button>
          <button type="button" disabled={busy} onClick={() => onViewFormula(formula.id)} className={formulaActionClass} aria-label={`ดูรายละเอียดสูตร ${formula.code}`} title="ดูรายละเอียด"><Eye className="h-3.5 w-3.5" /></button>
          <button type="button" disabled={busy} onClick={() => onEditFormula(formula.id)} className={formulaActionClass} aria-label={`แก้ไขสูตร ${formula.code}`} title="แก้ไขสูตร"><Pencil className="h-3.5 w-3.5" /></button>
          <ConfirmDialog live title="ยืนยันการลบสูตรการผลิต" description={`ต้องการลบสูตร ${formula.code} · ${formula.version} ใช่หรือไม่?`} trigger={<button type="button" disabled={busy || isDefault} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-rose-200 bg-white text-rose-600 transition hover:bg-rose-50 focus-visible:outline-2 focus-visible:outline-rose-600 disabled:cursor-not-allowed disabled:opacity-50" aria-label={`ลบสูตร ${formula.code}`} title={isDefault ? "กรุณายกเลิกค่าเริ่มต้นก่อนลบ" : "ลบสูตร"}><Trash2 className="h-3.5 w-3.5" /></button>} onConfirm={() => void run(() => removeFormula(formula.id))} />
        </div>;
      },
    },
  ];

  return (
    <div className="grid min-w-0 items-stretch gap-4 xl:grid-cols-[280px_minmax(0,1fr)]">
      <aside className="min-w-0 rounded-2xl border border-slate-200 bg-white p-5">
        <div className="flex items-start justify-between"><span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-700"><Box className="h-6 w-6" /></span></div>
        <p className="mt-4 text-xs font-semibold uppercase tracking-wider text-slate-400">สูตรของสินค้า</p>
        <h3 className="mt-1 wrap-break-word text-lg font-black text-primary">{master.name}</h3>
        <div className="mt-4 space-y-2.5 text-sm">
          {[
            ["รหัสสินค้า", master.code],
            ["ประเภท", productTypes[master.type]],
            ["ประเภทการใช้งาน", master.usageType || "-"],
            ["หน่วยหลัก", master.unit],
            ["จำนวนสูตร", `${formulas.length} สูตร`],
            ["สูตรค่าเริ่มต้น", defaultFormula?.code || "ยังไม่กำหนด"],
            ["ผู้แก้ไขล่าสุด", master.updatedBy || "-"],
          ].map(([label, value]) => <div key={label} className="grid grid-cols-[104px_minmax(0,1fr)] gap-2"><span className="text-slate-400">{label}</span><span className="min-w-0 wrap-break-word font-medium text-slate-700">{value}</span></div>)}
        </div>
      </aside>
      <section className="min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <div><h3 className="font-bold text-primary">สูตรการผลิตภายใต้รายการนี้</h3><p className="mt-1 text-xs text-slate-500">{formulas.length} สูตร</p></div>
          <div className="flex flex-wrap gap-2">
            <BOMExcelActions masterId={master.id} onImported={() => setError("")} />
            <button type="button" disabled={busy} onClick={onNewFormula} className="inline-flex items-center gap-2 rounded-xl bg-primary/20 px-3.5 py-2 text-sm font-bold text-primary hover:bg-primary/30 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-primary"><Plus className="h-4 w-4" /> เพิ่มสูตรใหม่</button>
          </div>
        </div>
        {error ? <div role="alert" className="flex items-center justify-between gap-3 border-b border-rose-100 bg-rose-50 px-5 py-3 text-xs font-semibold text-rose-700"><span>{error}</span><button type="button" onClick={() => setError("")} aria-label="ปิดข้อผิดพลาด"><X className="h-4 w-4" /></button></div> : null}
        {formulas.length ? (
          <div className="min-w-0 [&>.factory-table]:rounded-none [&>.factory-table]:border-0 [&>.factory-table]:shadow-none [&>.factory-table>div:first-child]:border-slate-100 [&>.factory-table>div:first-child]:bg-white [&>.factory-table>div:first-child]:px-4 [&>.factory-table>div:first-child]:py-3 [&>.factory-table>div:first-child_button]:rounded-xl [&>.factory-table>div:first-child_button]:shadow-none **:data-[slot=table-container]:max-h-97.5 **:data-[slot=table-container]:overflow-auto [&_thead]:sticky [&_thead]:top-0 [&_thead]:z-10 [&_tbody_tr]:h-16 [&_tbody_tr]:bg-white! [&_tbody_tr:hover]:bg-slate-50! [&_tbody_tr[data-state=selected]]:bg-emerald-50! [&_tbody_tr[data-state=selected]]:shadow-[inset_4px_0_0_#10b981] [&_td]:py-3 [&_td]:text-sm [&_th[data-column-key=actions]]:text-right">
            <FactoryDataTable variant="history" columns={columns} rows={visibleFormulas} rowKey={(formula) => formula.id} rowState={(formula) => formula.id === master.defaultFormulaId ? "selected" : undefined} minWidth={1176} />
          </div>
        ) : <div className="flex flex-col items-center px-5 py-12 text-center"><span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-50 text-amber-600"><FilePlus2 className="h-6 w-6" /></span><h4 className="mt-4 font-bold text-primary">รายการนี้ยังไม่มีสูตร</h4><p className="mt-1 text-sm text-slate-500">เพิ่มสูตรแรกเพื่อกำหนดส่วนประกอบการผลิต</p></div>}
        {formulas.length > 5 ? <button type="button" onClick={() => setShowAll((current) => !current)} className="flex w-full items-center justify-center gap-2 border-t border-slate-100 py-3 text-sm font-semibold text-primary hover:bg-slate-50">{showAll ? "ย่อเหลือ 5 สูตร" : `ดูสูตรทั้งหมด ${formulas.length} สูตร`}<ChevronDown className={`h-4 w-4 transition ${showAll ? "rotate-180" : ""}`} /></button> : <div className="border-t border-slate-100 py-3 text-center text-xs text-slate-400">แสดงทั้งหมด {formulas.length} สูตร</div>}
      </section>
    </div>
  );
}

function BOMStockFallback({
  master,
  onEdit,
  onNewFormula,
  onViewFormula,
  onDeleted,
}: {
  master: Master;
  onEdit: () => void;
  onNewFormula: () => void;
  onViewFormula: (id: string) => void;
  onDeleted: () => void;
}) {
  const { state, removeMaster } = useBOM();
  const [error, setError] = useState("");
  const formulas = state.formulas.filter((f) => f.masterId === master.id);
  const fromSettings = master.id.startsWith("settings-");
  const columns: Column<Formula>[] = [
    {
      key: "code",
      label: "รหัส / ชื่อสูตร",
      render: (f) => (
        <Button variant="link" onClick={() => onViewFormula(f.id)}>
          {f.code} · {f.name}
        </Button>
      ),
    },
    { key: "version", label: "เวอร์ชัน", render: (f) => f.version },
    {
      key: "status",
      label: "สถานะ",
      render: (f) => (
        <StatusBadge tone={formulaTone(f.status)}>
          {formulaStatuses[f.status]}
        </StatusBadge>
      ),
    },
    {
      key: "default",
      label: "สูตรเริ่มต้น",
      render: (f) =>
        f.id === master.defaultFormulaId ? (
          <StatusBadge tone="info">ค่าเริ่มต้น</StatusBadge>
        ) : (
          "—"
        ),
    },
    {
      key: "batch",
      label: "ปริมาณ / รอบ",
      render: (f) => `${f.batchSize.toLocaleString("th-TH")} ${f.unit}`,
    },
    {
      key: "date",
      label: "เริ่มใช้",
      render: (f) => (formatThaiDate(f.effectiveDate) || "—"),
    },
  ];
  return (
    <div className="grid min-w-0 gap-4 xl:grid-cols-[280px_minmax(0,1fr)]">
      <div className="min-w-0 [&_[data-slot=card-content]>div]:grid-cols-1">
      <SectionCard
        title={`${master.code} · ${master.name}`}
        action={fromSettings ? undefined : (
          <Button variant="outline" onClick={onEdit}>
            <Pencil />
            แก้ไขข้อมูลหลัก
          </Button>
        )}
      >
        <InfoGrid>
          {[
            ["ประเภท", productTypes[master.type]],
            ["หน่วยหลัก", master.unit],
            ["การใช้งาน", master.usageType],
            ["บริษัท", master.company],
            ["กระบวนการ", master.process],
            ["หมวดสินค้า", master.category],
            ["แบรนด์", master.brand],
            ["แผนก", master.department],
            ["สร้างเมื่อ", dateTime(master.createdAt)],
            ["อัปเดตเมื่อ", dateTime(master.updatedAt)],
            ["อัปเดตโดย", master.updatedBy],
          ].map(([label, value]) => (
            <InfoRow key={label} label={label}>
              {value || "—"}
            </InfoRow>
          ))}
        </InfoGrid>
        <p className="mt-5 text-sm whitespace-pre-wrap">
          หมายเหตุ: {master.notes || "—"}
        </p>
        {fromSettings && <p className="mt-2 text-sm text-muted-foreground">แก้ไขวัตถุดิบนี้ได้ที่ทะเบียนวัตถุดิบในตั้งค่าระบบ</p>}
      </SectionCard>
      </div>
      <div className="min-w-0 space-y-4">
      <SectionCard
        title={`สูตรการผลิตภายใต้รายการนี้ (${formulas.length})`}
        subtitle={
          canHaveFormula(master)
            ? "ทุกเวอร์ชันยังคงแสดงอยู่ ไม่เขียนทับเวอร์ชันเก่า"
            : "ประเภทวัตถุดิบ/วัสดุย่อยใช้เป็นส่วนประกอบ ไม่สร้างสูตรของตัวเอง"
        }
        action={
          canHaveFormula(master) ? (
            <div className="flex flex-wrap gap-2">
              <BOMExcelActions masterId={master.id} onImported={() => setError("")} />
              <Button className="factory-itech-button-primary" onClick={onNewFormula}><Plus />เพิ่มสูตรใหม่</Button>
            </div>
          ) : undefined
        }
      >
        <FactoryDataTable
          columns={columns}
          rows={formulas}
          rowKey={(f) => f.id}
          minWidth={900}
        />
      </SectionCard>
      {error && (
        <p role="alert" className="text-danger">
          {error}
        </p>
      )}
      {!fromSettings && <ConfirmDialog
        title="ลบข้อมูลหลักนี้?"
        description="จะลบได้เฉพาะรายการที่ไม่มีสูตรและไม่ถูกใช้เป็นส่วนประกอบ ไม่มีการลบสูตรแบบต่อเนื่อง"
        trigger={
          <Button variant="outline" className="text-danger">
            <Trash2 />
            ลบข้อมูลหลัก
          </Button>
        }
        onConfirm={async () => {
          try {
            await removeMaster(master.id);
            onDeleted();
          } catch (e) {
            setError(e instanceof Error ? e.message : "ลบไม่ได้");
          }
        }}
      />}
      </div>
    </div>
  );
}

export function BOMFormulaDetail({
  formula,
  master,
  onEdit,
  onBack,
}: {
  formula: Formula;
  master: Master;
  onEdit: () => void;
  onBack: () => void;
}) {
  const { state, setDefault, removeFormula } = useBOM();
  const [error, setError] = useState("");
  async function run(action: () => Promise<unknown>) {
    try {
      await action();
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "ทำรายการไม่ได้");
    }
  }
  function materials(rows: Component[], title: string) {
    const columns: Column<Component>[] = [
      {
        key: "code",
        label: "รหัสวัสดุ",
        render: (r) =>
          state.masters.find((m) => m.id === r.materialId)?.code ??
          (isStockIngredientComponent(r)
            ? r.materialCode || "—"
            : "ไม่พบวัสดุ"),
      },
      {
        key: "name",
        label: "ชื่อวัสดุ",
        render: (r) =>
          state.masters.find((m) => m.id === r.materialId)?.name ??
          (isStockIngredientComponent(r)
            ? r.materialName || "—"
            : "อ้างอิงไม่ถูกต้อง"),
      },
      {
        key: "quantity",
        label: "จำนวน",
        numeric: true,
        render: (r) =>
          r.quantity.toLocaleString("th-TH", { maximumFractionDigits: 6 }),
      },
      { key: "unit", label: "หน่วย", render: (r) => r.unit },
      { key: "note", label: "หมายเหตุ", render: (r) => r.remarks || "—" },
    ];
    return (
      <SectionCard title={title}>
        {rows.length ? (
          <FactoryDataTable
            rows={rows}
            columns={columns}
            rowKey={(r) => r.materialId}
            minWidth={800}
          />
        ) : (
          <p className="text-sm text-muted-foreground">
            สูตรนี้ไม่มีบรรจุภัณฑ์
          </p>
        )}
      </SectionCard>
    );
  }
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge tone={formulaTone(formula.status)}>
          {formulaStatuses[formula.status]}
        </StatusBadge>
        {master.defaultFormulaId === formula.id && (
          <StatusBadge tone="info">สูตรเริ่มต้น</StatusBadge>
        )}
        <span className="text-sm text-muted-foreground">
          {master.code} · {master.name}
        </span>
      </div>
      <SectionCard
        title={formula.name}
        action={
          <Button variant="outline" onClick={onEdit}>
            <Pencil />
            แก้ไขสูตร
          </Button>
        }
      >
        <InfoGrid>
          {[
            ["รหัสสูตร", formula.code],
            ["เวอร์ชัน", formula.version],
            ["ประเภทสินค้า", productTypes[master.type]],
            [
              "ปริมาณผลิต / รอบ",
              `${formula.batchSize.toLocaleString("th-TH")} ${formula.unit}`,
            ],
            [
              "วันที่เริ่มใช้",
              formatThaiDate(formula.effectiveDate) || "—",
            ],
            ["สร้างเมื่อ", dateTime(formula.createdAt)],
            ["อัปเดตล่าสุด", dateTime(formula.updatedAt)],
          ].map(([label, value]) => (
            <InfoRow key={label} label={label}>
              {value}
            </InfoRow>
          ))}
        </InfoGrid>
        <p className="mt-4 text-sm whitespace-pre-wrap">
          หมายเหตุ: {formula.notes || "—"}
        </p>
      </SectionCard>
      {materials(formula.ingredients, "ส่วนประกอบวัตถุดิบ")}
      {materials(formula.packaging, "ส่วนประกอบบรรจุภัณฑ์")}
      <SectionCard title="ประวัติการเปลี่ยนแปลง">
        <ol className="space-y-3">
          {formula.history.map((event, i) => (
            <li
              key={`${event.at}-${i}`}
              className="border-l-2 border-primary/30 pl-4"
            >
              <p className="font-medium">{event.action}</p>
              <p className="text-xs text-muted-foreground">
                {dateTime(event.at)} · {event.actor}
              </p>
            </li>
          ))}
        </ol>
      </SectionCard>
      {error && (
        <p role="alert" className="text-danger">
          {error}
        </p>
      )}
      <div className="sticky -bottom-5 flex flex-wrap items-center justify-between gap-2 border-t bg-background py-4">
        <Button variant="outline" onClick={onBack}>
          กลับข้อมูลสินค้า
        </Button>
        <div className="flex flex-wrap gap-2">
          {master.defaultFormulaId === formula.id ? (
            <Button
              variant="outline"
              onClick={() => run(() => setDefault(master.id, null))}
            >
              ยกเลิกสูตรเริ่มต้น
            </Button>
          ) : (
            <Button
              variant="outline"
              disabled={formula.status !== "ACTIVE"}
              onClick={() => run(() => setDefault(master.id, formula.id))}
            >
              <Star />
              ใช้เป็นสูตรเริ่มต้น
            </Button>
          )}
          <ConfirmDialog
            title="ลบสูตรนี้?"
            description={`สูตร ${formula.code} ${formula.version} จะถูกลบ หากเป็นค่าเริ่มต้นต้องยกเลิกค่าเริ่มต้นก่อน`}
            trigger={
              <Button variant="outline" className="text-danger">
                <Trash2 />
                ลบสูตร
              </Button>
            }
            onConfirm={() =>
              run(async () => {
                await removeFormula(formula.id);
                onBack();
              })
            }
          />
        </div>
      </div>
    </div>
  );
}
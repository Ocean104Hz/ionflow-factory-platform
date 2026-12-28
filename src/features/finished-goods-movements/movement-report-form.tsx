"use client";
import { useDocumentHeading } from "@/src/components/factory/branding-provider";

import { useEffect, useRef, useState } from "react";
import { PackageSearch, Plus, Search, Trash2 } from "lucide-react";
import { ConfirmDialog } from "@/src/components/factory/confirm-dialog";
import { DocumentNumberGeneratorDialog } from "@/src/components/factory/document-number-generator";
import { SectionCard } from "@/src/components/factory/patterns";
import { useSettingsPostgres } from "@/src/components/factory/use-settings-postgres";
import { Button } from "@/src/components/ui/button";
import { Input } from "@/src/components/ui/input";
import { Label } from "@/src/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/src/components/ui/radio-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/src/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/src/components/ui/table";
import ThaiBuddhistDatePicker from "@/src/components/ui/thai-buddhist-date-picker";
import { MasterSelect } from "@/src/features/master-data/master-select";
import { canApplyNumberDate, numberMatchesDraft, type NumberReservation } from "@/src/lib/document-number/contract";
import { todayInBangkok } from "@/src/lib/date/thai-date";
import { MovementProductPicker } from "./movement-product-picker";
import { loadProducts, saveReport } from "./movement-report-client";
import {
  formatQuantity, groupLines, lineError, maxLines, productTypes, remainingOf,
  type MovementReport, type MovementReportInput, type ProductOption, type ProductType,
} from "./movement-report-domain";

type Line = MovementReportInput["lines"][number];
type Row = Omit<Line, "group" | "groupCode"> & { id: string };
type Group = { id: string; name: string; code: string; rows: Row[] };
type Field = Exclude<keyof Row, "id">;

const blankRow = (patch: Partial<Row> = {}): Row => ({ code: "", name: "", unit: "", opening: "", produced: "", issued: "", remark: "", ...patch, id: crypto.randomUUID() });
const blankGroup = (): Group => ({ id: crypto.randomUUID(), name: "", code: "", rows: Array.from({ length: 5 }, () => blankRow()) });
const isBlank = ({ id, ...values }: Row) => Boolean(id) && Object.values(values).every((value) => !value.trim());
const toGroups = (lines: Line[]): Group[] => groupLines(lines).map(({ name, code: groupCode, lines: rows }) => ({
  id: crypto.randomUUID(), name, code: groupCode,
  rows: rows.map(({ code, name: product, unit, opening, produced, issued, remark }) => blankRow({ code, name: product, unit, opening, produced, issued, remark })),
}));
const isUsable = (value: NumberReservation | null, date: string) => numberMatchesDraft(value, value?.documentNo ?? "", date, value?.warehouseCode ?? "");
const quantities = [["opening", "ยอดยกมา"], ["produced", "ผลิต (+)"], ["issued", "จ่าย (-)"]] as const;
const headings = ["NO.", "รหัส", "รายการ", "หน่วย", "ยอดยกมา", "ผลิต (+)", "จ่าย (-)", "คงเหลือ", "หมายเหตุ", "ลบ"];
const widths = ["w-14", "w-48", "", "w-32", "w-28", "w-28", "w-28", "w-28", "w-44", "w-14"];

export function MovementReportForm({ editing, onSaved, onDirty }: {
  editing: MovementReport | null; onSaved: (report: MovementReport) => void; onDirty: () => void;
}) {
  const { company, factoryName } = useDocumentHeading();
  const [date, setDate] = useState(() => editing?.date ?? todayInBangkok());
  const [reservation, setReservation] = useState<NumberReservation | null>(null);
  const [numberOpen, setNumberOpen] = useState(false);
  const [productType, setProductType] = useState<ProductType>(editing?.productType ?? "FACTORY");
  const [groups, setGroups] = useState<Group[]>(() => editing ? toGroups(editing.lines) : [blankGroup()]);
  const [preparedBy, setPreparedBy] = useState(editing?.preparedBy ?? "");
  const [checkedBy, setCheckedBy] = useState(editing?.checkedBy ?? "");
  const [picker, setPicker] = useState<{ groupId: string; rowId?: string } | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);
  const [products, setProducts] = useState<ProductOption[] | null>(null);
  const [productsError, setProductsError] = useState("");
  const [productsAttempt, setProductsAttempt] = useState(0);
  const { state, loadError, retry } = useSettingsPostgres();
  const unitNames = [...new Set(state.rows.filter((row) => row.kind === "units" && row.active).map((row) => row.name))];
  const brands = state.rows.filter((row) => row.kind === "brands" && row.active);
  /** The stock heading fills the group only when it is a brand from the settings. */
  const brandFor = (heading: string) => {
    const key = heading.trim().toLowerCase();
    const brand = key ? brands.find((row) => row.name.trim().toLowerCase() === key || row.code.trim().toLowerCase() === key) : undefined;
    return { name: brand?.name ?? "", code: brand?.code ?? "" };
  };
  const starts = groups.map((_, index) => groups.slice(0, index).reduce((sum, group) => sum + group.rows.length, 0));

  useEffect(() => {
    const controller = new AbortController();
    loadProducts(controller.signal).then(setProducts).catch((reason: unknown) => {
      if (!controller.signal.aborted) setProductsError(reason instanceof Error ? reason.message : "โหลดสต็อกสินค้าไม่สำเร็จ");
    });
    return () => controller.abort();
  }, [productsAttempt]);

  function retryProducts() { setProductsError(""); setProductsAttempt((value) => value + 1); }

  function changeGroups(update: (current: Group[]) => Group[]) { setGroups(update); setError(""); onDirty(); }
  function changeGroup(id: string, update: (group: Group) => Group) { changeGroups((current) => current.map((group) => group.id === id ? update(group) : group)); }
  function changeRow(groupId: string, rowId: string, field: Field, value: string) {
    changeGroup(groupId, (group) => ({ ...group, rows: group.rows.map((row) => row.id === rowId ? { ...row, [field]: value } : row) }));
  }
  /** Opened from a row, that row is filled first, then the blank rows, then new rows at the end. */
  function addProducts(products: ProductOption[]) {
    const { groupId, rowId } = picker!;
    const picked = products.map(({ code, name, unit, balance }) => ({ code, name, unit, opening: balance }));
    const heading = products.every((item) => item.group === products[0].group) ? products[0].group : "";
    changeGroup(groupId, (group) => {
      let rows = group.rows.filter((row) => !isBlank(row));
      const queue = [...picked];
      if (rowId) {
        const first = queue.shift()!;
        rows = group.rows.map((row) => row.id === rowId ? { ...row, ...first } : row)
          .map((row) => row.id !== rowId && isBlank(row) && queue.length ? { ...row, ...queue.shift()! } : row);
      }
      return { ...group, ...(group.name ? {} : brandFor(heading)), rows: [...rows, ...queue.map((item) => blankRow(item))] };
    });
    setPicker(null);
  }

  async function save() {
    if (busy.current) return;
    if (!date) { setError("กรุณาระบุวันที่"); return; }
    if (!editing && !isUsable(reservation, date)) {
      setError(reservation ? "เลขที่เอกสารหมดอายุ กรุณาสร้างเลขใหม่" : "กรุณาสร้างเลขที่เอกสาร");
      setReservation(null);
      return;
    }
    const lines: Line[] = [];
    let position = 0;
    for (const group of groups) for (const { id, ...row } of group.rows) {
      position += 1;
      if (isBlank({ id, ...row })) continue;
      const line = { ...row, group: group.name.trim(), groupCode: group.code || brandFor(group.name).code };
      const issue = lineError(line, position);
      if (issue) { setError(issue); return; }
      lines.push(line);
    }
    if (!lines.length) { setError("กรุณาเพิ่มสินค้าอย่างน้อย 1 รายการ"); return; }
    if (lines.length > maxLines) { setError(`เพิ่มสินค้าได้ไม่เกิน ${maxLines} รายการ`); return; }
    busy.current = true; setSaving(true); setError("");
    try { onSaved(await saveReport({ documentNumber: editing?.documentNumber ?? reservation!.documentNo, date, productType, preparedBy, checkedBy, lines }, editing, reservation?.id)); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "บันทึกใบรายงานไม่สำเร็จ"); }
    finally { busy.current = false; setSaving(false); }
  }

  return (
    <fieldset disabled={saving} className="min-w-0 space-y-5">
      <SectionCard title="ข้อมูลใบรายงาน" subtitle={[company, factoryName].filter(Boolean).join(" · ")}>
        <div className="grid items-end gap-4 md:grid-cols-3">
          <div className="min-w-0 space-y-2">
            <Label htmlFor="fgm-number">เลขที่เอกสาร</Label>
            <div className="flex gap-2">
              <Input id="fgm-number" readOnly className="min-w-0 flex-1 bg-muted/40" placeholder="กรุณาสร้างเลขเอกสาร" value={editing?.documentNumber ?? reservation?.documentNo ?? ""} />
              {!editing && <Button type="button" variant="outline" className="factory-itech-button-outline shrink-0"
                onClick={() => { setError(""); if (reservation) setReservation(null); else setNumberOpen(true); }}>{reservation ? "ล้างเลข" : "สร้างเลข"}</Button>}
            </div>
          </div>
          <ThaiBuddhistDatePicker labelClassName="leading-none" label="วันที่" value={date} disabled={editing !== null} onChange={(value) => { setDate(value); if (value !== reservation?.documentDate) setReservation(null); setError(""); onDirty(); }} />
          <div className="space-y-2">
            <Label id="fgm-type">ประเภทสินค้า</Label>
            <RadioGroup aria-labelledby="fgm-type" className="flex h-9 items-center gap-6" value={productType} onValueChange={(value) => { setProductType(value as ProductType); setError(""); onDirty(); }}>
              {(Object.keys(productTypes) as ProductType[]).map((type) => (
                <div key={type} className="flex items-center gap-2"><RadioGroupItem id={`fgm-${type}`} value={type} /><Label htmlFor={`fgm-${type}`}>{productTypes[type]}</Label></div>
              ))}
            </RadioGroup>
          </div>
        </div>
      </SectionCard>

      {loadError && <div role="alert" className="flex items-center gap-2 text-sm text-danger">โหลดหน่วยนับและแบรนด์ไม่สำเร็จ: {loadError}<Button type="button" variant="outline" onClick={retry}>ลองใหม่</Button></div>}

      {groups.map((group, groupIndex) => (
        <SectionCard key={group.id} title={`กลุ่มสินค้า ${groupIndex + 1}`} action={
          <ConfirmDialog live variant="destructive" title={`ลบกลุ่มสินค้า ${groupIndex + 1}${group.name.trim() ? ` (${group.name.trim()})` : ""}?`}
            description={group.rows.every(isBlank) ? "กลุ่มนี้ยังไม่ได้กรอกสินค้า" : `สินค้าที่กรอกไว้ ${group.rows.filter((row) => !isBlank(row)).length} รายการในกลุ่มนี้จะถูกลบออกจากใบรายงาน`} confirmLabel="ลบกลุ่ม"
            onConfirm={() => changeGroups((current) => current.filter((item) => item.id !== group.id))}
            trigger={<Button type="button" variant="ghost" className="text-danger" disabled={groups.length === 1}><Trash2 />ลบกลุ่ม</Button>} />}>
          <div className="space-y-3">
            <div className="max-w-sm">
              <MasterSelect kind="brands" label="ชื่อกลุ่ม / ลูกค้า" showCode={false} value={group.name}
                onChange={(name, brand) => changeGroup(group.id, (item) => ({ ...item, name, code: brand?.code ?? "" }))} />
            </div>
            <Table className="min-w-325 table-fixed" containerProps={{ role: "region", "aria-label": `รายการสินค้ากลุ่ม ${groupIndex + 1} เลื่อนแนวนอนได้`, tabIndex: 0 }}>
              <TableHeader variant="history"><TableRow>{headings.map((label, index) => <TableHead key={label} scope="col" className={`${widths[index]} text-center`}>{label}</TableHead>)}</TableRow></TableHeader>
              <TableBody>
                {group.rows.map((row, index) => {
                  const no = starts[groupIndex] + index + 1;
                  const remaining = remainingOf(row);
                  const input = (field: Field, label: string, numeric = false) => (
                    <Input aria-label={`${label} แถว ${no}`} inputMode={numeric ? "decimal" : undefined} className={numeric ? "text-right tabular-nums" : undefined}
                      value={row[field]} onChange={(event) => changeRow(group.id, row.id, field, event.currentTarget.value)} />
                  );
                  const productInput = (field: "code" | "name", label: string, placeholder: string) => (
                    <Button type="button" variant="outline" aria-haspopup="dialog" aria-label={`${label} แถว ${no}: ${row[field] || "ยังไม่ได้เลือก"}`} title={row[field] || undefined}
                      className="h-9 w-full min-w-0 justify-between gap-2 px-3 font-normal" onClick={() => setPicker({ groupId: group.id, rowId: row.id })}>
                      <span className={`min-w-0 flex-1 truncate text-left ${row[field] ? "text-foreground" : "text-muted-foreground"}`}>{row[field] || (row.name ? "-" : placeholder)}</span>
                      <span aria-hidden className="flex h-5 shrink-0 items-center border-l pl-2 text-muted-foreground"><Search className="size-4" /></span>
                    </Button>
                  );
                  return (
                    <TableRow key={row.id}>
                      <TableCell className="text-center tabular-nums">{no}</TableCell>
                      <TableCell className="p-1.5">{productInput("code", "รหัส", "เลือกรหัส")}</TableCell>
                      <TableCell className="p-1.5">{productInput("name", "รายการ", "เลือกรายการสินค้า")}</TableCell>
                      <TableCell className="p-1.5">
                        <Select value={row.unit} onValueChange={(value) => changeRow(group.id, row.id, "unit", value)}>
                          <SelectTrigger aria-label={`หน่วย แถว ${no}`} className="w-full min-w-0"><SelectValue placeholder="เลือก" /></SelectTrigger>
                          <SelectContent>{[...new Set([...unitNames, ...(row.unit ? [row.unit] : [])])].map((unit) => <SelectItem key={unit} value={unit}>{unit}</SelectItem>)}</SelectContent>
                        </Select>
                      </TableCell>
                      {quantities.map(([field, label]) => <TableCell key={field} className="p-1.5">{input(field, label, true)}</TableCell>)}
                      <TableCell aria-label={`คงเหลือ แถว ${no}`} className={`text-right font-medium tabular-nums ${remaining?.startsWith("-") ? "text-danger" : ""}`}>{remaining === null ? "—" : formatQuantity(remaining)}</TableCell>
                      <TableCell className="p-1.5">{input("remark", "หมายเหตุ")}</TableCell>
                      <TableCell className="text-center"><Button type="button" size="icon-sm" variant="ghost" className="text-danger" aria-label={`ลบแถว ${no}`} disabled={group.rows.length === 1}
                        onClick={() => changeGroup(group.id, (item) => ({ ...item, rows: item.rows.filter((entry) => entry.id !== row.id) }))}><Trash2 /></Button></TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" className="factory-itech-button-outline" onClick={() => setPicker({ groupId: group.id })}><PackageSearch />เลือกจากสต็อก</Button>
              <Button type="button" variant="outline" onClick={() => changeGroup(group.id, (item) => ({ ...item, rows: [...item.rows, blankRow()] }))}><Plus />เพิ่มแถว</Button>
            </div>
          </div>
        </SectionCard>
      ))}
      <Button type="button" variant="outline" onClick={() => changeGroups((current) => [...current, blankGroup()])}><Plus />เพิ่มกลุ่มสินค้า</Button>

      <SectionCard title="ผู้ลงนาม">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2"><Label htmlFor="fgm-prepared">ผู้จัดทำ</Label><Input id="fgm-prepared" maxLength={200} value={preparedBy} onChange={(event) => { setPreparedBy(event.currentTarget.value); onDirty(); }} /></div>
          <div className="space-y-2"><Label htmlFor="fgm-checked">ผู้ตรวจสอบ</Label><Input id="fgm-checked" maxLength={200} value={checkedBy} onChange={(event) => { setCheckedBy(event.currentTarget.value); onDirty(); }} /></div>
        </div>
      </SectionCard>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-surface p-4">
        <div className="min-w-0 text-sm">{error ? <p role="alert" className="text-danger">{error}</p> : <p className="text-muted-foreground">คงเหลือ = ยอดยกมา + ผลิต − จ่าย (คำนวณให้อัตโนมัติ)</p>}</div>
        <Button type="button" className="factory-itech-button-primary" onClick={() => void save()}>{saving ? "กำลังบันทึก..." : editing ? "บันทึกการแก้ไข" : "บันทึก"}</Button>
      </div>
      <DocumentNumberGeneratorDialog type="finished_goods_movements" date={date} open={numberOpen} onOpenChange={setNumberOpen} onApply={(value) => {
        if (busy.current || !canApplyNumberDate(date, value.documentDate) || !isUsable(value, value.documentDate)) throw new Error("เลขที่จองไม่ตรงกับวันที่เอกสารหรือหมดอายุ");
        setDate(value.documentDate); setReservation(value); setError(""); onDirty(); setNumberOpen(false);
      }} />
      {picker && <MovementProductPicker products={products} loadError={productsError} onRetry={retryProducts} onClose={() => setPicker(null)} onConfirm={addProducts} />}
    </fieldset>
  );
}

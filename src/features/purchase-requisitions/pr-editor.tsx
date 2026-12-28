"use client";
import { DocumentEditBanner } from "@/src/components/factory/document-edit-banner";
import { ThaiDateInput } from "@/src/components/ui/thai-date-input";
import { useState } from "react";
import { DocumentNumberGenerator } from "@/src/components/factory/document-number-generator";
import { canApplyNumberDate, numberMatchesDraft, type NumberReservation } from "@/src/lib/document-number/contract";
import { useBusinessRouter as useRouter } from "@/src/components/factory/business-navigation";
import { Button } from "@/src/components/ui/button";
import { Input } from "@/src/components/ui/input";
import { Textarea } from "@/src/components/ui/textarea";
import { Label } from "@/src/components/ui/label";
import {
  PageHeader,
  SectionCard,
  SelectField,
} from "@/src/components/factory/patterns";
import { usePR } from "./pr-provider";
import {
  newPR,
  newPRItem,
  priorityLabel,
  validatePR,
  type PR,
} from "./pr-domain";
import { PRTotals } from "./pr-components";
import { PRItemsEditor } from "./pr-items-editor";
import { PurchasingMasterPicker as MasterSelect } from "../purchasing/purchasing-master-picker";
import { purchasingHeaderClass } from "../purchasing/purchasing-ui";
import { todayInBangkok } from "@/src/lib/date/thai-date";
import { useMasterData } from "@/src/features/master-data/master-provider";

export function PREditor({
  original,
  onSaved,
  onCancel,
}: {
  original?: PR;
  onSaved?: (id: string) => void;
  onCancel?: () => void;
}) {
  const router = useRouter();
  const { create, save, user } = usePR();
  const masters = useMasterData();
  const [form, setForm] = useState<PR>(() =>
    original ? structuredClone(original) : {
      ...newPR(), date: todayInBangkok(), requester: user.displayName,
      masterRefs: { requester: { id: user.id, code: user.id, kind: "personnel", name: user.displayName, value: user.displayName } },
    },
  );
  const [error, setError] = useState("");
  const [reservation, setReservation] = useState<NumberReservation | null>(null);
  const embedded = Boolean(onSaved);
  const update = <K extends keyof PR>(key: K, value: PR[K]) =>
    setForm((current) => ({ ...current, [key]: value }));
  const [saving, setSaving] = useState(false);
  function applyNumber(value: NumberReservation) {
    if (!canApplyNumberDate(form.date, value.documentDate)) throw new Error("วันที่เอกสารไม่ตรงกับเลขที่จอง");
    const warehouse = value.warehouseCode ? masters.state.rows.find(row => row.kind === "warehouses" && row.active && row.code === value.warehouseCode) : undefined;
    if (value.warehouseCode && !warehouse) throw new Error("ไม่พบคลังที่เปิดใช้งาน กรุณาโหลดข้อมูลใหม่");
    setForm(current => ({ ...current, number: value.documentNo, date: value.documentDate,
      ...(warehouse ? { warehouseCode: warehouse.code, warehouseName: warehouse.name,
        masterRefs: { ...current.masterRefs, warehouse: { id: warehouse.id, kind: "warehouses" as const, code: warehouse.code, name: warehouse.name, value: warehouse.code } } } : {}),
    }));
    setReservation(value);
    setError("");
  }
  async function persist(submit: boolean) {
    if (saving) return;
    setSaving(true);
    setError("");
    try {
      const issue = validatePR(form, submit);
      if (issue) throw new Error(issue);
      if (original) {
        await save(form, submit);
        if (onSaved) onSaved(original.id);
        else router.push(`/pr/${original.id}`);
      } else {
        if (!reservation || !numberMatchesDraft(reservation, form.number, form.date, form.warehouseCode))
          throw new Error("กรุณาจองเลขที่ PR ใหม่ให้ตรงกับวันที่และคลังสินค้าก่อนบันทึก");
        const id = await create(form, submit, reservation.id);
        if (onSaved) onSaved(id);
        else router.push(`/pr/${id}`);
      }
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : "บันทึกไม่สำเร็จ");
    } finally {
      setSaving(false);
    }
  }
  if (original && !["draft", "rejected"].includes(original.status))
    return <p role="alert">เอกสารนี้ไม่อนุญาตให้แก้ไข</p>;
  return (
    <div
      className={
        embedded ? "flex min-h-0 min-w-0 flex-1 flex-col" : "space-y-5"
      }
    >
      {!embedded && (
        <PageHeader
          title={original ? `แก้ไข ${original.number}` : "สร้างใบขอซื้อ (PR)"}
          description="ฉบับร่างกรอกไม่ครบได้ แต่จำนวนและราคาต้องถูกต้อง"
          parent={{ title: "ใบขอซื้อ", href: "/pr" }}
        />
      )}
      <div
        className={
          embedded
            ? "min-h-0 min-w-0 flex-1 space-y-5 overflow-x-hidden overflow-y-auto pr-1 pb-5"
            : "space-y-5"
        }
      >
      {original && (
        <DocumentEditBanner
          documentNumber={original.number}
          unsaved={JSON.stringify(form) !== JSON.stringify(original)}
          disabled={saving}
          onCancel={() => {
            if (onCancel) onCancel();
            else router.push(`/pr/${original.id}`);
          }}
        />
      )}
      <SectionCard
        title="ข้อมูลหัวเอกสาร"
        subtitle={
          embedded
            ? "ฉบับร่างกรอกไม่ครบได้ แต่จำนวนและราคาต้องถูกต้อง"
            : undefined
        }
        contentClassName={embedded ? "min-w-0" : undefined}
      >
        <div className={purchasingHeaderClass}>
          <div className="grid gap-2">
            <Label htmlFor="pr-number">เลขที่ PR</Label>
            <div className="flex min-w-0 flex-wrap items-start gap-2 sm:flex-nowrap">
              <Input id="pr-number" value={form.number} readOnly className="min-w-0 flex-1" placeholder="สร้างเลขที่ PR" />
              {!original && <DocumentNumberGenerator type="pr" date={form.date} initialWarehouseCode={form.warehouseCode} disabled={saving || masters.loading || !!masters.loadError} onApply={applyNumber} />}
            </div>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="pr-date">วันที่เอกสาร *</Label>
            <ThaiDateInput id="pr-date" type="date" value={form.date} onValueChange={(nanDateValue) => update("date", nanDateValue)} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="pr-requester">ผู้ขอซื้อ</Label>
            <Input id="pr-requester" value={form.requester} readOnly />
          </div>
          <MasterSelect kind="departments" label="ฝ่าย/แผนก *" value={form.department}
            onChange={(department) => update("department", department)} />
          <MasterSelect
            kind="warehouses"
            code
            reference={form.masterRefs?.warehouse}
            label="คลัง / Site *"
            value={form.warehouseCode}
            onChange={(value, ref) => {
              setForm((current) => ({
                ...current,
                warehouseCode: value,
                warehouseName: ref?.name ?? "",
                masterRefs: ref
                  ? { ...current.masterRefs, warehouse: ref }
                  : current.masterRefs,
              }));
            }}
          />
          <SelectField
            label="ประเภทคำขอ *"
            value={form.category || "none"}
            onChange={(value) =>
              update("category", value === "none" ? "" : value)
            }
            options={[
              { value: "none", label: "เลือกประเภท" },
              ...["วัตถุดิบ", "วัสดุ", "ซ่อมบำรุง"].map((value) => ({
                value,
                label: value,
              })),
            ]}
          />
          <div className="grid gap-2">
            <Label htmlFor="pr-needed">วันที่ต้องการใช้ *</Label>
            <ThaiDateInput id="pr-needed" type="date" min={form.date} value={form.neededDate} onValueChange={(nanDateValue) => update("neededDate", nanDateValue)} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="pr-reference">เลขที่อ้างอิง</Label>
            <Input
              id="pr-reference"
              value={form.referenceNo}
              onChange={(event) => update("referenceNo", event.target.value)}
            />
          </div>
          <MasterSelect
            kind="personnel"
            reference={form.masterRefs?.approver}
            filter={(id) =>
              masters.state.personnel.some(
                (p) =>
                  p.id === id &&
                  p.role === "ผู้ดูแลโรงงาน",
              )
            }
            label="ผู้อนุมัติที่กำหนด *"
            value={form.approver}
            onChange={(value, ref) =>
              setForm((current) => ({
                ...current,
                approver: value,
                masterRefs: ref
                  ? { ...current.masterRefs, approver: ref }
                  : current.masterRefs,
              }))
            }
          />
          <SelectField
            label="ความเร่งด่วน"
            value={form.priority}
            onChange={(value) => update("priority", value as PR["priority"])}
            options={Object.entries(priorityLabel).map(([value, label]) => ({
              value,
              label,
            }))}
          />
          <SelectField
            label="ประเภทธุรกรรม"
            value={form.transactionType}
            onChange={(value) =>
              update("transactionType", value as PR["transactionType"])
            }
            options={[
              { value: "Non-VAT", label: "Non-VAT" },
              { value: "VAT", label: "VAT · 7% เพิ่มจากราคาก่อนภาษี" },
            ]}
          />
          <div className="grid min-w-0 gap-2 xl:col-span-2">
            <Label htmlFor="pr-purpose">วัตถุประสงค์ *</Label>
            <Textarea
              id="pr-purpose"
              value={form.purpose}
              onChange={(event) => update("purpose", event.target.value)}
            />
          </div>
          <div className="grid min-w-0 gap-2 xl:col-span-2">
            <Label htmlFor="pr-remarks">หมายเหตุ</Label>
            <Textarea
              id="pr-remarks"
              value={form.remarks}
              onChange={(event) => update("remarks", event.target.value)}
            />
          </div>
        </div>
        <p className="mt-4 text-xs text-muted-foreground">
          * จำเป็นเมื่อส่งอนุมัติ · ตัวเลือกอ้างอิงข้อมูลหลักในตั้งค่าระบบ
        </p>
      </SectionCard>
      <SectionCard
        title="รายการสินค้า/วัตถุดิบ"
        action={
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={form.items.length >= 100}
            onClick={() =>
              update("items", [...form.items, newPRItem(crypto.randomUUID())])
            }
          >
            เพิ่มรายการ
          </Button>
        }
      >
        <PRItemsEditor form={form} setForm={setForm} />
        <PRTotals pr={form} />
      </SectionCard>
      </div>
      {error && (
        <p
          role="alert"
          className={embedded ? "shrink-0 py-2 text-sm text-danger" : "text-sm text-danger"}
        >
          {error}
        </p>
      )}
      <div
        className={
          embedded
            ? "flex shrink-0 flex-col-reverse gap-2 border-t bg-background pt-4 sm:flex-row sm:justify-end"
            : "flex flex-wrap justify-end gap-2"
        }
      >
        <Button
          type="button"
          variant="outline"
          onClick={() =>
            onCancel
              ? onCancel()
              : router.push(original ? `/pr/${original.id}` : "/pr")
          }
        >
          ยกเลิก
        </Button>
        <Button type="button" variant="outline" disabled={saving} onClick={() => void persist(false)}>
          บันทึกฉบับร่าง
        </Button>
        <Button type="button" disabled={saving} onClick={() => void persist(true)}>
          ส่งอนุมัติ
        </Button>
      </div>
    </div>
  );
}

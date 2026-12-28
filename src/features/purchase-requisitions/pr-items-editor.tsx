"use client";

import { useId, useState, type Dispatch, type SetStateAction } from "react";
import { Trash2 } from "lucide-react";
import { Button } from "@/src/components/ui/button";
import { Input } from "@/src/components/ui/input";
import { Label } from "@/src/components/ui/label";
import type { MasterSnapshot } from "../master-data/master-domain";
import { useMasterData } from "../master-data/master-provider";
import { PurchasingMasterPicker } from "../purchasing/purchasing-master-picker";
import {
  PurchasingCell,
  PurchasingLineTable,
  PurchasingPickerDialog,
  PurchasingSearchButton,
} from "../purchasing/purchasing-ui";
import { lineAmounts, type PR, type PRCatalogItem, type PRCatalogSource, type PRItem } from "./pr-domain";
import { money } from "./pr-components";
import { usePR } from "./pr-provider";

const columns = [
  { label: "ลำดับ", width: 62 }, { label: "รหัสสินค้า / ค้นหา", width: 235 }, { label: "ชื่อสินค้า", width: 210 },
  { label: "รหัสผู้ขาย / ค้นหา", width: 230 }, { label: "ชื่อผู้ขาย", width: 200 }, { label: "ข้อมูลจำเพาะ", width: 185 },
  { label: "จำนวน", width: 120 }, { label: "ราคา/หน่วย", width: 135 }, { label: "ภาษี", width: 110 }, { label: "จำนวนเงิน", width: 145 },
  { label: "หน่วย", width: 155 }, { label: "หมายเหตุ", width: 185 }, { label: "จัดการ", width: 70 },
];

function findActiveUnit(
  rows: ReturnType<typeof useMasterData>["state"]["rows"],
  unitText?: string,
  unitRefId?: string,
) {
  const activeUnits = rows.filter((row) => row.kind === "units" && row.active);
  if (unitRefId) {
    const byId = activeUnits.find((row) => row.id === unitRefId);
    if (byId) return byId;
  }
  const normalized = unitText?.trim();
  if (!normalized) return undefined;
  return activeUnits.find(
    (row) =>
      row.name === normalized ||
      row.code === normalized ||
      row.aliases.includes(normalized),
  );
}

function PRItemPicker({
  label,
  value,
  reference,
  onSelect,
  onClear,
}: {
  label: string;
  value: string;
  reference?: MasterSnapshot;
  onSelect: (entry: PRCatalogItem) => void;
  onClear: () => void;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [sourceFilter, setSourceFilter] = useState<"all" | PRCatalogSource>("all");
  const { catalog, loading, loadError } = usePR();

  const selected =
    reference && reference.value === value
      ? catalog.find((entry) => entry.id === reference.id)
      : catalog.find((entry) => entry.code === value);
  const stale = Boolean(value && (!selected || selected.code !== value));

  const rmCount = catalog.filter((entry) => entry.source === "stock_raw_material_codes").length;
  const productCount = catalog.filter((entry) => entry.source === "stock_products").length;
  const rows = catalog
    .filter((entry) => sourceFilter === "all" || entry.source === sourceFilter)
    .map((entry) => ({
      id: entry.id,
      code: entry.code,
      name: entry.name,
      detail:
        entry.source === "stock_raw_material_codes"
          ? `วัตถุดิบ RM · ${entry.categoryOrGroup}`
          : `สต็อกสินค้า · ${entry.categoryOrGroup}${entry.unit ? ` · ${entry.unit}` : ""}`,
      entry,
    }));

  return (
    <div className="grid min-w-0 gap-2">
      <Label htmlFor={id}>{label}</Label>
      <div className="flex min-w-0 items-center gap-2">
        <Input
          id={id}
          value={value}
          readOnly
          placeholder={loading ? "กำลังโหลดข้อมูล…" : "เลือกข้อมูล"}
          title={selected ? `${selected.code} · ${selected.name}` : value}
        />
        <PurchasingSearchButton
          label={`ค้นหา${label}`}
          onClick={() => {
            setSourceFilter("all");
            setOpen(true);
          }}
          disabled={loading || Boolean(loadError)}
        />
      </div>
      {loadError && <p role="alert" className="text-xs text-danger">{loadError}</p>}
      {stale && (
        <p className="text-xs text-muted-foreground">
          เก็บค่าเดิมไว้ · หากต้องเปลี่ยน ให้เลือกข้อมูลที่เปิดใช้งาน
        </p>
      )}
      {open && (
        <PurchasingPickerDialog
          title={`เลือก${label}`}
          description="ดึงข้อมูลที่เปิดใช้งานจากทะเบียนรหัสวัตถุดิบ RM และสต็อกสินค้า"
          rows={rows}
          loading={loading}
          error={loadError}
          selectedId={selected?.id}
          onClose={() => setOpen(false)}
          onClear={() => {
            onClear();
            setOpen(false);
          }}
          onSelect={(row) => {
            onSelect(row.entry);
            setOpen(false);
          }}
          extraControls={
            <div className="flex shrink-0 flex-wrap items-center gap-2" role="group" aria-label="แหล่งข้อมูลสินค้า">
              {(
                [
                  { value: "all", label: "ทั้งหมด", count: catalog.length },
                  { value: "stock_raw_material_codes", label: "วัตถุดิบ RM", count: rmCount },
                  { value: "stock_products", label: "สต็อกสินค้า", count: productCount },
                ] as const
              ).map((tab) => (
                <Button
                  key={tab.value}
                  type="button"
                  size="sm"
                  variant={sourceFilter === tab.value ? "default" : "outline"}
                  className="rounded-full"
                  onClick={() => setSourceFilter(tab.value)}
                >
                  {tab.label}
                  <span
                    className={`ml-1.5 rounded-full px-1.5 text-xs tabular-nums ${
                      sourceFilter === tab.value
                        ? "bg-white/20 text-primary-foreground"
                        : "bg-muted text-muted-foreground"
                    }`}
                  >
                    {tab.count.toLocaleString("th-TH")}
                  </span>
                </Button>
              ))}
            </div>
          }
        />
      )}
    </div>
  );
}

export function PRItemsEditor({ form, setForm }: { form: PR; setForm: Dispatch<SetStateAction<PR>> }) {
  const masters = useMasterData();
  const updateItem = (id: string, patch: Partial<PRItem>) =>
    setForm((current) => ({
      ...current,
      items: current.items.map((item) => (item.id === id ? { ...item, ...patch } : item)),
    }));

  return (
    <PurchasingLineTable label="รายการขอซื้อ" columns={columns} minWidth={2042}>
      {form.items.map((item, index) => {
        const amounts = lineAmounts(item, form.transactionType);
        const n = index + 1;
        return (
          <tr key={item.id} className="hover:bg-muted/20">
            <PurchasingCell className="text-center tabular-nums">{n}</PurchasingCell>
            <PurchasingCell>
              <PRItemPicker
                label={`สินค้า รายการ ${n} *`}
                value={item.code}
                reference={form.masterRefs?.[`material:${item.id}`]}
                onSelect={(entry) => {
                  const matchedUnit =
                    entry.source === "stock_products"
                      ? findActiveUnit(masters.state.rows, entry.unit, entry.unitRefId)
                      : undefined;
                  setForm((current) => {
                    const refs = { ...current.masterRefs };
                    refs[`material:${item.id}`] = {
                      id: entry.id,
                      kind: "materials",
                      code: entry.code,
                      name: entry.name,
                      value: entry.code,
                    };
                    if (matchedUnit) {
                      refs[`unit:${item.id}`] = {
                        id: matchedUnit.id,
                        kind: matchedUnit.kind,
                        code: matchedUnit.code,
                        name: matchedUnit.name,
                        value: matchedUnit.name,
                      };
                    } else {
                      delete refs[`unit:${item.id}`];
                    }
                    return {
                      ...current,
                      masterRefs: refs,
                      items: current.items.map((line) =>
                        line.id === item.id
                          ? {
                              ...line,
                              code: entry.code,
                              name: entry.name,
                              unit: matchedUnit?.name ?? "",
                            }
                          : line,
                      ),
                    };
                  });
                }}
                onClear={() =>
                  setForm((current) => {
                    const refs = { ...current.masterRefs };
                    delete refs[`material:${item.id}`];
                    delete refs[`unit:${item.id}`];
                    return {
                      ...current,
                      masterRefs: refs,
                      items: current.items.map((line) =>
                        line.id === item.id ? { ...line, code: "", name: "", unit: "" } : line,
                      ),
                    };
                  })
                }
              />
            </PurchasingCell>
            <PurchasingCell>
              <Input aria-label={`ชื่อสินค้า รายการ ${n}`} value={item.name} readOnly />
            </PurchasingCell>
            <PurchasingCell>
              <PurchasingMasterPicker
                kind="suppliers"
                code
                reference={form.masterRefs?.[`supplier:${item.id}`]}
                label={`ผู้ขาย รายการ ${n}`}
                value={item.supplierCode}
                onChange={(value, ref) =>
                  setForm((current) => {
                    const refs = { ...current.masterRefs };
                    if (ref) refs[`supplier:${item.id}`] = ref;
                    else delete refs[`supplier:${item.id}`];
                    return {
                      ...current,
                      masterRefs: refs,
                      items: current.items.map((r) =>
                        r.id === item.id
                          ? { ...r, supplierCode: value, supplierName: ref?.name ?? "" }
                          : r,
                      ),
                    };
                  })
                }
              />
            </PurchasingCell>
            <PurchasingCell>
              <Input aria-label={`ชื่อผู้ขาย รายการ ${n}`} value={item.supplierName} readOnly />
            </PurchasingCell>
            <PurchasingCell>
              <Input
                id={`${item.id}-spec`}
                aria-label={`สเปก รายการ ${n}`}
                value={item.specification}
                onChange={(event) => updateItem(item.id, { specification: event.target.value })}
              />
            </PurchasingCell>
            <PurchasingCell>
              <Input
                id={`${item.id}-quantity`}
                aria-label={`จำนวน รายการ ${n} *`}
                type="number"
                min="0.0001"
                step="0.0001"
                className="text-right tabular-nums"
                value={Number.isFinite(item.quantity) ? item.quantity : ""}
                onChange={(event) =>
                  updateItem(item.id, {
                    quantity: event.target.value === "" ? NaN : Number(event.target.value),
                  })
                }
              />
            </PurchasingCell>
            <PurchasingCell>
              <Input
                id={`${item.id}-price`}
                aria-label={`ราคา/หน่วย รายการ ${n}`}
                type="number"
                min="0"
                step="0.01"
                className="text-right tabular-nums"
                value={item.price ?? ""}
                onChange={(event) =>
                  updateItem(item.id, {
                    price: event.target.value === "" ? null : Number(event.target.value),
                  })
                }
              />
            </PurchasingCell>
            <PurchasingCell className="text-right tabular-nums">{money(amounts?.tax)}</PurchasingCell>
            <PurchasingCell className="text-right tabular-nums">
              <span className="font-semibold">{money(amounts?.subtotal)}</span>
              <p className="text-xs text-muted-foreground">รวม {money(amounts?.total)}</p>
            </PurchasingCell>
            <PurchasingCell>
              <PurchasingMasterPicker
                kind="units"
                label={`หน่วย รายการ ${n}`}
                value={item.unit}
                reference={form.masterRefs?.[`unit:${item.id}`]}
                onChange={(unit, ref) =>
                  setForm((current) => {
                    const refs = { ...current.masterRefs };
                    if (ref) refs[`unit:${item.id}`] = ref;
                    else delete refs[`unit:${item.id}`];
                    return {
                      ...current,
                      masterRefs: refs,
                      items: current.items.map((r) => (r.id === item.id ? { ...r, unit } : r)),
                    };
                  })
                }
              />
            </PurchasingCell>
            <PurchasingCell>
              <Input
                id={`${item.id}-remarks`}
                aria-label={`หมายเหตุ รายการ ${n}`}
                value={item.remarks}
                onChange={(event) => updateItem(item.id, { remarks: event.target.value })}
              />
            </PurchasingCell>
            <PurchasingCell>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                aria-label={`ลบรายการ ${n}`}
                disabled={form.items.length === 1}
                onClick={() =>
                  setForm((current) => {
                    const refs = { ...current.masterRefs };
                    delete refs[`material:${item.id}`];
                    delete refs[`supplier:${item.id}`];
                    delete refs[`unit:${item.id}`];
                    return {
                      ...current,
                      masterRefs: refs,
                      items: current.items.filter((row) => row.id !== item.id),
                    };
                  })
                }
              >
                <Trash2 aria-hidden="true" />
              </Button>
            </PurchasingCell>
          </tr>
        );
      })}
    </PurchasingLineTable>
  );
}
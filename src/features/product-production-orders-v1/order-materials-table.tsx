"use client";

import { useState, type Dispatch, type SetStateAction } from "react";
import { Plus, Search, Trash2 } from "lucide-react";
import { Button } from "@/src/components/ui/button";
import { Input } from "@/src/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/src/components/ui/table";
import { MasterSelect } from "@/src/features/master-data/master-select";
import { PurchasingPickerDialog } from "@/src/features/purchasing/purchasing-ui";
import type { StockIngredientOption } from "../bom/bom-domain";
import { enterQuantity, insertMaterial, isBlankMaterial, isManualMaterial, manualMaterial, materialQuantity, MIN_MATERIAL_ROWS, padMaterials, stockMaterial, type MaterialRow } from "./order-materials";
import { formatRate, materialRates } from "./order-unit";

const plain = (value: number) => value.toLocaleString("en-US", { useGrouping: false, maximumFractionDigits: 9 });
export function OrderMaterialsTable({ rows, setRows, output, formulaOutput, outputUnit, stock, stockLoading, disabled }: {
  rows: MaterialRow[];
  setRows: Dispatch<SetStateAction<MaterialRow[]>>;
  output: number;
  /** Output of the formula for an amount of 1. */
  formulaOutput: number;
  outputUnit: string;
  stock: StockIngredientOption[];
  stockLoading: boolean;
  disabled: boolean;
}) {
  const [picking, setPicking] = useState(false);
  const rates = materialRates(rows.map((row) => ({ quantity: materialQuantity(row, output), unit: row.unit })), output * formulaOutput, outputUnit);
  const edit = (id: string, change: (row: MaterialRow) => MaterialRow) =>
    setRows((current) => current.map((row) => (row.id === id ? change(row) : row)));
  return (
    <>
      <Table className="min-w-225" containerProps={{ className: "rounded-lg border", role: "region", "aria-label": "รายการเบิกวัตถุดิบ เลื่อนแนวนอนเพื่อดูข้อมูล", tabIndex: 0 }}>
        <TableHeader className="bg-gray-100 text-gray-700">
          <TableRow className="hover:bg-gray-100">
            <TableHead className="w-14 text-center">#</TableHead>
            <TableHead className="w-40">รหัส</TableHead>
            <TableHead>วัตถุดิบ</TableHead>
            <TableHead className="w-24 text-right">อัตรา(%)</TableHead>
            <TableHead className="w-44 text-right">ปริมาณที่ใช้</TableHead>
            <TableHead className="w-44">หน่วย</TableHead>
            <TableHead className="w-16 text-center">ลบ</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row, index) => {
            const manual = isManualMaterial(row.id);
            const quantity = materialQuantity(row, output);
            return (
              <TableRow key={row.id}>
                <TableCell className="text-center tabular-nums">{index + 1}</TableCell>
                <TableCell>
                  {manual
                    ? <Input aria-label={`รหัสวัตถุดิบ ลำดับ ${index + 1}`} value={row.code} maxLength={100} disabled={disabled} placeholder="ถ้ามี" onChange={(event) => edit(row.id, (old) => ({ ...old, code: event.target.value }))} />
                    : row.code || "—"}
                </TableCell>
                <TableCell className="whitespace-normal">
                  {manual
                    ? <Input aria-label={`ชื่อวัตถุดิบ ลำดับ ${index + 1}`} value={row.name} maxLength={300} disabled={disabled} placeholder="เช่น น้ำ" onChange={(event) => edit(row.id, (old) => ({ ...old, name: event.target.value }))} />
                    : row.name || "ตามสูตร"}
                </TableCell>
                <TableCell className="text-right tabular-nums">{formatRate(rates[index])}</TableCell>
                <TableCell>
                  <Input
                    type="number" min="0" step="any" className="text-right tabular-nums"
                    aria-label={`ปริมาณที่ใช้ ลำดับ ${index + 1}`}
                    disabled={disabled}
                    placeholder="0.000"
                    value={row.text ?? (quantity > 0 ? plain(quantity) : "")}
                    onChange={(event) => edit(row.id, (old) => enterQuantity(old, event.target.value, output))}
                  />
                </TableCell>
                <TableCell>
                  <div className="**:data-[slot=label]:sr-only **:data-[slot=select-trigger]:w-full">
                    <MasterSelect kind="units" label={`หน่วย ลำดับ ${index + 1}`} value={row.unit} optional={false} showCode={false} onChange={(unit) => edit(row.id, (old) => ({ ...old, unit }))} />
                  </div>
                </TableCell>
                <TableCell className="text-center">
                  <Button type="button" variant="ghost" size="icon" disabled={disabled || (rows.length <= MIN_MATERIAL_ROWS && isBlankMaterial(row))} aria-label={`ลบวัตถุดิบ ลำดับ ${index + 1}`} onClick={() => setRows((current) => padMaterials(current.filter((item) => item.id !== row.id)))}>
                    <Trash2 className="size-4 text-danger" aria-hidden="true" />
                  </Button>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
      <div className="mt-3 flex flex-wrap gap-2">
        {(stockLoading || stock.length > 0) && (
          <Button type="button" className="factory-itech-button-primary" disabled={disabled || stockLoading || (rows.length >= 100 && !rows.some(isBlankMaterial))} onClick={() => setPicking(true)}>
            <Search className="size-4" aria-hidden="true" />เลือกวัตถุดิบ
          </Button>
        )}
        <Button type="button" variant="outline" className="factory-itech-button-outline" disabled={disabled || rows.length >= 100} onClick={() => setRows((current) => [...current, manualMaterial(crypto.randomUUID())])}>
          <Plus className="size-4" aria-hidden="true" />เพิ่มแถวกรอกเอง
        </Button>
      </div>
      {picking && (
        <PurchasingPickerDialog
          title="เลือกวัตถุดิบ"
          description="ทะเบียนรหัสวัตถุดิบ RM วัสดุคงเหลือลูกค้า และวัสดุคงเหลือ"
          rows={stock.filter((item) => item.source !== "pending_packing" && !rows.some((row) => row.id === item.id)).map((item) => ({ id: item.id, code: item.code || "-", name: item.name || "-", detail: item.detail, option: item }))}
          onClose={() => setPicking(false)}
          onSelect={({ option }) => { setRows((current) => insertMaterial(current, stockMaterial(option))); setPicking(false); }}
        />
      )}
    </>
  );
}

/** Packaging follows the BOM version. It is stored with the order but is not part of the printed FR-P2-34 form. */
export function OrderPackagingTable({ rows, output }: { rows: MaterialRow[]; output: number }) {
  if (!rows.length) return null;
  return (
    <div className="mt-5 space-y-2">
      <h3 className="text-sm font-medium">บรรจุภัณฑ์ตามสูตร</h3>
      <Table className="min-w-150" containerProps={{ className: "rounded-lg border", role: "region", "aria-label": "บรรจุภัณฑ์ตามสูตร เลื่อนแนวนอนเพื่อดูข้อมูล", tabIndex: 0 }}>
        <TableHeader className="bg-gray-100 text-gray-700">
          <TableRow className="hover:bg-gray-100">
            <TableHead className="w-40">รหัส</TableHead><TableHead>บรรจุภัณฑ์</TableHead><TableHead className="w-44 text-right">ปริมาณที่ใช้</TableHead><TableHead className="w-44">หน่วย</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.id}>
              <TableCell>{row.code || "—"}</TableCell><TableCell className="whitespace-normal">{row.name || "—"}</TableCell>
              <TableCell className="text-right tabular-nums">{plain(materialQuantity(row, output))}</TableCell><TableCell>{row.unit}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

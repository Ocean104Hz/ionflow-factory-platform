
"use client";

import { Plus, Trash2, Database } from "lucide-react";
import { Button } from "@/src/components/ui/button";
import { Input } from "@/src/components/ui/input";
import type { ReceiptItemV1 } from "./production-receipt-v1-types";

type Props = {
  title: string;
  items: ReceiptItemV1[];
  unitOptions: {
    value: string;
    label: string;
  }[];
  sourceLabel?: string;
  onSelectSource?: () => void;
  onAdd: () => void;
  onRemove: (id: string) => void;
  onUpdate: (
    id: string,
    patch: Partial<ReceiptItemV1>,
  ) => void;
};

export function ProductionReceiptV1Table({
  title,
  items,
  unitOptions,
  sourceLabel = "เลือกจากใบแพ็คสินค้า",
  onSelectSource,
  onAdd,
  onRemove,
  onUpdate,
}: Props) {
  const total = items.reduce((sum, item) => {
    const quantity = Number(item.quantity);

    return sum + (
      Number.isFinite(quantity) && quantity > 0
        ? quantity
        : 0
    );
  }, 0);

  return (
    <section className="min-w-0 overflow-hidden rounded-xl border border-border bg-card shadow-sm">

      {/* Section header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
        <div>
          <h2 className="text-sm font-semibold text-primary dark:text-foreground">
            {title}
          </h2>

          <p className="mt-1 text-xs text-muted-foreground">
            จำนวนรายการ {items.length} รายการ
          </p>
        </div>

        <Button
          type="button"
          size="sm"
          className="factory-itech-button-primary"
          disabled={!onSelectSource}
          onClick={onSelectSource}
          title={
            !onSelectSource
              ? "ยังไม่ได้เชื่อมระบบดึงข้อมูล"
              : undefined
          }
        >
          <Database className="size-4" />
          {sourceLabel}
        </Button>
      </div>

      {/* Editable table */}
      <div
        role="region"
        aria-label={title}
        tabIndex={0}
        className="w-full overflow-x-auto"
      >
        <table className="w-full min-w-262.5 border-collapse text-sm">
          <thead className="bg-muted/40 text-muted-foreground">
            <tr className="border-b border-border">
              <th
                rowSpan={2}
                className="w-14 px-3 py-2 text-center font-medium"
              >
                No.
              </th>

              <th
                colSpan={2}
                className="px-3 py-2 text-center font-medium"
              >
                รายละเอียดวัสดุ
              </th>

              {["จำนวน", "หน่วยนับ", "Lot", "หมายเหตุ", "จัดการ"].map(
                (label) => (
                  <th
                    key={label}
                    rowSpan={2}
                    className="px-3 py-2 text-center font-medium"
                  >
                    {label}
                  </th>
                ),
              )}
            </tr>

            <tr className="border-b border-border">
              <th className="px-3 py-2 text-center font-medium">
                รายการ
              </th>

              <th className="px-3 py-2 text-center font-medium">
                ขนาด (kg)
              </th>
            </tr>
          </thead>

          <tbody>
            {items.map((item, index) => (
              <tr
                key={item.id}
                className="border-b border-border/60"
              >
                <td className="p-2 text-center">
                  {index + 1}
                </td>

                <td className="min-w-52 p-2">
                  <Input
                    aria-label={`${title} รายการ ${index + 1}`}
                    value={item.name}
                    placeholder="พิมพ์รายละเอียดของรายการ"
                    onChange={(event) =>
                      onUpdate(item.id, {
                        name: event.target.value,
                      })
                    }
                  />
                </td>

                <td className="min-w-28 p-2">
                  <Input
                    type="number"
                    min="0"
                    step="any"
                    placeholder="kg"
                    aria-label={`${title} ขนาด ${index + 1}`}
                    value={item.sizeKg}
                    onChange={(event) =>
                      onUpdate(item.id, {
                        sizeKg: event.target.value,
                      })
                    }
                  />
                </td>

                <td className="min-w-28 p-2">
                  <Input
                    type="number"
                    min="0"
                    step="any"
                    placeholder="จำนวน"
                    aria-label={`${title} จำนวน ${index + 1}`}
                    value={item.quantity}
                    onChange={(event) =>
                      onUpdate(item.id, {
                        quantity: event.target.value,
                      })
                    }
                  />
                </td>

                <td className="min-w-36 p-2">
                  <select
                    aria-label={`${title} หน่วยนับ ${index + 1}`}
                    value={item.unit}
                    onChange={(event) =>
                      onUpdate(item.id, {
                        unit: event.target.value,
                      })
                    }
                    className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <option value="">
                      เลือกหน่วยนับ
                    </option>

                    {item.unit &&
                      !unitOptions.some(
                        (option) => option.value === item.unit,
                      ) && (
                        <option value={item.unit}>
                          {item.unit} (ค่าเดิม)
                        </option>
                      )}

                    {unitOptions.map((option) => (
                      <option
                        key={option.value}
                        value={option.value}
                      >
                        {option.label}
                      </option>
                    ))}
                  </select>
                </td>

                <td className="min-w-28 p-2">
                  <Input
                    aria-label={`${title} Lot ${index + 1}`}
                    value={item.lot}
                    placeholder="Lot"
                    onChange={(event) =>
                      onUpdate(item.id, {
                        lot: event.target.value,
                      })
                    }
                  />
                </td>

                <td className="min-w-40 p-2">
                  <Input
                    aria-label={`${title} หมายเหตุ ${index + 1}`}
                    value={item.note}
                    placeholder="หมายเหตุ"
                    onChange={(event) =>
                      onUpdate(item.id, {
                        note: event.target.value,
                      })
                    }
                  />
                </td>

                <td className="w-14 p-2 text-center">
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                    disabled={items.length === 1}
                    aria-label={`ลบ ${title} รายการ ${index + 1}`}
                    onClick={() => onRemove(item.id)}
                  >
                    <Trash2 className="size-4" />
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Footer actions */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-4">
        <Button
          type="button"
          size="sm"
          className="factory-itech-button-primary"
          onClick={onAdd}
        >
          <Plus className="size-4" />
          เพิ่มแถว
        </Button>

        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          รวมจำนวน
          <span className="font-semibold tabular-nums text-foreground">
            {total.toLocaleString("th-TH")}
          </span>
        </div>
      </div>
    </section>
  );
}

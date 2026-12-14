"use client";

import { Badge } from "@/src/components/ui/badge";

import { Pencil, Trash2 } from "lucide-react";

import {
  RowActionItem,
  RowActionMenu,
} from "@/src/components/factory/row-action-menu";

import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/src/components/ui/table";

import type { StockRawMaterialCode } from "./stock_raw_material_codes_domain";

/* ---------------- Types ---------------- */

type Props = {
  rows: readonly StockRawMaterialCode[];
  startIndex: number;
  loading?: boolean;
  emptyMessage?: string;
  disabled?: boolean;
  onEdit?: (material: StockRawMaterialCode) => void;
  onDelete?: (material: StockRawMaterialCode) => void;
};

/* ---------------- Constants ---------------- */

const COPY = {
  index: "ลำดับ",
  code: "รหัสวัตถุดิบ",
  name: "ชื่อวัตถุดิบ",
  categoryCode: "รหัสกลุ่ม",
  categoryName: "ชื่อกลุ่ม",
  status: "สถานะ",
  actions: "จัดการ",

  active: "เปิดใช้งาน",
  inactive: "ปิดใช้งาน",

  edit: "แก้ไขข้อมูล",
  delete: "ลบข้อมูล",

  loading: "กำลังโหลดข้อมูล...",
  empty: "ไม่พบรายการวัตถุดิบ",
} as const;

/* ---------------- Status ---------------- */

function MaterialStatus({ active }: { active: boolean }) {
  return (
    <Badge
      variant="outline"
      className={
        active
          ? "inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border-0 bg-success/10 px-2 py-1 text-xs font-medium text-success"
          : "inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border-0 bg-muted px-2 py-1 text-xs font-medium text-muted-foreground"
      }
    >
      <span
        aria-hidden="true"
        className={
          active
            ? "size-1.5 rounded-full bg-success"
            : "size-1.5 rounded-full bg-muted-foreground"
        }
      />

      {active ? COPY.active : COPY.inactive}
    </Badge>
  );
}

/* ---------------- Table ---------------- */

export function StockRawMaterialCodesTable({
  rows,
  startIndex,
  loading = false,
  emptyMessage = COPY.empty,
  disabled = false,
  onEdit,
  onDelete,
}: Props) {
  const showActions = onEdit !== undefined || onDelete !== undefined;

  const columnCount = showActions ? 7 : 6;

  return (
    <Table
      className="min-w-180 text-sm"
      containerProps={{
        className: "min-w-0 max-w-full border-t border-border",
        tabIndex: 0,
        role: "region",
        "aria-label": "ทะเบียนรหัสวัตถุดิบ",
      }}
    >
      <TableHeader variant="history">
        <TableRow>
          <TableHead className="w-16 text-center">{COPY.index}</TableHead>

          <TableHead className="min-w-32">{COPY.code}</TableHead>

          <TableHead className="min-w-60">{COPY.name}</TableHead>

          <TableHead className="min-w-24">{COPY.categoryCode}</TableHead>

          <TableHead className="min-w-44">{COPY.categoryName}</TableHead>

          <TableHead className="min-w-28 text-center">
            {COPY.status}
          </TableHead>

          {showActions && (
            <TableHead className="w-20 text-center">
              {COPY.actions}
            </TableHead>
          )}
        </TableRow>
      </TableHeader>

      <TableBody>
        {loading || rows.length === 0 ? (
          <TableRow>
            <TableCell
              colSpan={columnCount}
              className="py-12 text-center text-muted-foreground"
            >
              {loading ? COPY.loading : emptyMessage}
            </TableCell>
          </TableRow>
        ) : (
          rows.map((material, index) => (
            <TableRow key={material.code}>
              {/* Index */}

              <TableCell className="text-center tabular-nums text-muted-foreground">
                {startIndex + index + 1}
              </TableCell>

              {/* Material code */}

              <TableCell className="font-medium whitespace-nowrap">
                {material.code}
              </TableCell>

              {/* Material name */}

              <TableCell className="font-medium">
                {material.name}
              </TableCell>

              {/* Category code */}

              <TableCell className="whitespace-nowrap tabular-nums">
                {material.category_code}
              </TableCell>

              {/* Category name */}

              <TableCell>{material.category_name}</TableCell>

              {/* Status */}

              <TableCell className="text-center">
                <MaterialStatus active={material.is_active} />
              </TableCell>

              {/* Actions */}

              {showActions && (
                <TableCell className="text-center">
                  <RowActionMenu label={`${COPY.actions} ${material.code}`} contentClassName="factory-itech-theme">
                    {onEdit && (
                      <RowActionItem
                        type="button"
                        disabled={disabled}
                        onClick={() => onEdit(material)}
                      >
                        <Pencil aria-hidden="true" />
                        {COPY.edit}
                      </RowActionItem>
                    )}

                    {onDelete && (
                      <RowActionItem
                        type="button"
                        disabled={disabled}
                        className="w-full justify-start text-destructive hover:text-destructive focus-visible:text-destructive"
                        onClick={() => onDelete(material)}
                      >
                        <Trash2 aria-hidden="true" />
                        {COPY.delete}
                      </RowActionItem>
                    )}
                  </RowActionMenu>
                </TableCell>
              )}
            </TableRow>
          ))
        )}
      </TableBody>
    </Table>
  );
}

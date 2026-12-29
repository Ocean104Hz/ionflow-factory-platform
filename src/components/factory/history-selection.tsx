"use client";

import { useState, type ReactNode } from "react";
import { FileSpreadsheet } from "lucide-react";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import { cn } from "@/src/lib/utils";
import { downloadHistoryExcel, historyFileName, type HistoryExport } from "./history-export";

export interface HistorySelection<T> extends HistoryExport<T> {
  /** Every row that passes the filters, on all pages: numbers and ticks carry over between pages. */
  allRows: readonly T[];
  /** For pages that act on the ticked rows themselves. */
  selectedIds?: string[];
  onSelectedIdsChange?: (ids: string[]) => void;
  /** False when the page shows its own bar for the ticked rows. */
  bar?: boolean;
  barClassName?: string;
}

/** Fixed 40px columns, as on /qc_raw_material. */
export const selectionColumnLayout = {
  width: 40,
  minWidth: 40,
  fixedWidth: true,
  headerClassName: "pl-2 pr-3",
} as const;

export async function exportHistoryRows<T>(selection: HistoryExport<T>, rows: readonly T[]) {
  if (!rows.length) return;
  await downloadHistoryExcel(
    historyFileName(selection.fileName, rows.length === 1 ? (selection.documentNo(rows[0]) ?? "") : ""),
    rows.flatMap(selection.exportRows),
  );
}

export function useHistorySelection<T>(
  selection: HistorySelection<T> | undefined,
  visibleRows: readonly T[],
  rowKey: (row: T) => string,
): {
  isSelected: (row: T) => boolean;
  rowNumber: (row: T) => number;
  headerCheckbox: ReactNode;
  rowCheckbox: (row: T) => ReactNode;
  bar: ReactNode;
} {
  const [ownIds, setOwnIds] = useState<string[]>([]);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState("");
  const ids = selection?.selectedIds ?? ownIds;
  const setIds = selection?.onSelectedIdsChange ?? setOwnIds;
  const chosen = new Set(ids);
  const allRows = selection?.allRows ?? [];
  const numbers = new Map(allRows.map((row, index) => [rowKey(row), index + 1]));
  // Rows that a filter hides or that were deleted are not counted or exported.
  const selectedRows = allRows.filter((row) => chosen.has(rowKey(row)));
  const visibleIds = visibleRows.map(rowKey);
  const ticked = visibleIds.filter((id) => chosen.has(id)).length;

  async function exportSelected() {
    if (!selection || exporting) return;
    setExporting(true);
    setError("");
    try {
      await exportHistoryRows(selection, selectedRows);
    } catch {
      setError("ไม่สามารถนำออก Excel ได้ กรุณาลองใหม่");
    } finally {
      setExporting(false);
    }
  }

  return {
    isSelected: (row) => chosen.has(rowKey(row)),
    rowNumber: (row) => numbers.get(rowKey(row)) ?? 0,
    headerCheckbox: (
      <Checkbox
        aria-label="เลือกเอกสารทั้งหมดในหน้านี้"
        disabled={!visibleIds.length}
        checked={ticked === 0 ? false : ticked === visibleIds.length ? true : "indeterminate"}
        onCheckedChange={(value) =>
          setIds(value === true ? [...new Set([...ids, ...visibleIds])] : ids.filter((id) => !visibleIds.includes(id)))
        }
        className="rounded-sm border-white bg-white text-[#173b63]"
      />
    ),
    rowCheckbox: (row) => {
      const id = rowKey(row);
      return (
        <Checkbox
          aria-label={`เลือกเอกสาร ${selection?.documentNo(row) || id}`}
          checked={chosen.has(id)}
          onCheckedChange={(value) =>
            setIds(value === true ? [...new Set([...ids, id])] : ids.filter((other) => other !== id))
          }
          className="rounded-sm"
        />
      );
    },
    bar: selection && selection.bar !== false && selectedRows.length > 0 && (
      <div className={cn("mb-3 flex flex-wrap items-center justify-between gap-2 text-xs", selection.barClassName)}>
        <span role="status">เลือก {selectedRows.length} รายการ</span>
        {error && <span role="alert" className="text-danger">{error}</span>}
        <div className="flex gap-2">
          <Button size="sm" type="button" variant="outline" disabled={exporting} onClick={() => void exportSelected()}>
            <FileSpreadsheet aria-hidden="true" />
            {exporting ? "กำลังนำออก..." : "นำออก Excel"}
          </Button>
          <Button size="sm" type="button" variant="ghost" onClick={() => setIds([])}>
            ล้างการเลือก
          </Button>
        </div>
      </div>
    ),
  };
}

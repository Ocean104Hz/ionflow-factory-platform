"use client";

import {
  // ClipboardCheck,
  Download,
  FileText,
  Pencil,
  Printer,
  Trash2,
} from "lucide-react";

import {
  RowActionItem,
  RowActionMenu,
} from "@/src/components/factory/row-action-menu";

type Props = {
  documentNo: string;
  busy: boolean;
  exporting: boolean;
  onView: () => void;
  onPrint: () => void;
  onEdit: () => void;
  onViewReports: () => void;
  onExport: () => void;
  onDelete: () => void;
};

/** Same actions, wording and order as the i-Tech packing summary history. */
export function PackingSummaryRowActions({
  documentNo,
  busy,
  exporting,
  onView,
  onPrint,
  onEdit,
  // onViewReports,
  onExport,
  onDelete,
}: Props) {
  return (
    <RowActionMenu appearance="itech" label={`จัดการ ${documentNo}`}>
      <RowActionItem onClick={onView}>
        <FileText className="size-4" aria-hidden="true" />
        ดูรายงาน
      </RowActionItem>
      <RowActionItem onClick={onPrint}>
        <Printer className="size-4" aria-hidden="true" />
        พิมพ์เอกสาร
      </RowActionItem>
      <RowActionItem disabled={busy} onClick={onEdit}>
        <Pencil className="size-4" aria-hidden="true" />
        แก้ไข
      </RowActionItem>
      {/* <RowActionItem
        className="h-auto w-full justify-start text-left whitespace-normal"
        onClick={onViewReports}
      >
        <ClipboardCheck className="size-4" aria-hidden="true" />
        ดูใบรายงานการบรรจุปุ๋ยอินทรีย์ที่ผูกไว้
      </RowActionItem> */}
      <RowActionItem disabled={exporting} onClick={onExport}>
        <Download className="size-4" aria-hidden="true" />
        นำออก Excel
      </RowActionItem>
      <RowActionItem
        className="w-full justify-start text-destructive"
        disabled={busy}
        onClick={onDelete}
      >
        <Trash2 className="size-4" aria-hidden="true" />
        ลบเอกสาร
      </RowActionItem>
    </RowActionMenu>
  );
}

import type { PackagingReport } from "../packaging-reports/packaging-domain.ts";
// ถ้าตัวรัน Node/เทสต์บังคับพาธสัมพัทธ์และ .ts แบบบรรทัดบน ให้ปรับเป็นพาธไปหา stock_products_domain.ts ให้ตรงโครงสร้างโฟลเดอร์
import type { StockProductsUnitReference } from "@/src/features/stock_products/stock_products_domain";

export type PackingItem = {
  id: string;
  productName: string;
  sizeKg: string;
  quantity: string;
  unit: string;
  remark: string;
  // Soft reference กลับไปหา stock_products (ไม่ผูก FK RESTRICT เพราะ re-import Excel สร้าง item_id ใหม่ทุกครั้ง)
  stockItemId?: string | null;
  productCode?: string | null;
  stockPeriod?: string | null; // รูปแบบ "YYYY-MM-01"
  unitRef?: StockProductsUnitReference | null;
};

export type PackingStockProductOption = {
  itemId: string;
  code: string | null;
  name: string;
  group: string | null;
  unit: string | null;
  unitRef?: StockProductsUnitReference;
  remainingQuantity: string;
  period: { year_be: number; month: number };
  periodDate: string; // รูปแบบ "YYYY-MM-01"
  remark: string;
};

export type PackingSummary = {
  id: string;
  location: string;
  date: string;
  documentNo: string;
  items: PackingItem[];
  signers: { packer: string; supervisor: string; packingHead: string; approver: string };
  reportIds: string[];
  createdAt: string;
  updatedAt: string;
};

export type PackingReportOption = Pick<PackagingReport, "id" | "documentNumber" | "status" | "documentDate"> & {
  linkedSummaryId: string | null;
};

export type PackingSummaryData = { records: PackingSummary[]; reports: PackingReportOption[] };
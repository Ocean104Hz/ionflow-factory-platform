"use client";

import { useEffect, useId, useMemo, useState } from "react";
import { Download } from "lucide-react";
import { Button } from "@/src/components/ui/button";
import { Card, CardContent } from "@/src/components/ui/card";
import { Label } from "@/src/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/src/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/src/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/src/components/ui/table";
import type { SourceCell } from "./stock_products_bio_domain";
import { fetchBioYear } from "./stock_products_bio_client";
import { formatStockTotal } from "./stock_products_bio_totals";
import { downloadBioYearExcel } from "./stock_products_bio_year_excel";
import { THAI_MONTHS_SHORT, YEAR_AMOUNT_FIELDS, YEAR_LABELS, aggregateYear, sumCells, summarizeMonths, type MonthRows } from "./stock_products_bio_year";

// Rows per page. "all" shows every row on one page. Default is 10.
export const PAGE_SIZE_OPTIONS = ["5", "10", "15", "20", "25", "50", "100", "all"] as const;
export const DEFAULT_PAGE_SIZE = "10";
export function pageSizeNumber(value: string): number { return value === "all" ? Number.POSITIVE_INFINITY : Number(value); }
export function BioPageSizeSelect({ value, onChange, disabled }: { value: string; onChange: (value: string) => void; disabled?: boolean }) {
  const id = useId();
  return (
    <div className="min-w-0 space-y-2">
      <Label htmlFor={id}>แสดงต่อหน้า</Label>
      <Select value={value} onValueChange={onChange} disabled={disabled}>
        <SelectTrigger id={id} className="w-full bg-surface sm:w-36"><SelectValue /></SelectTrigger>
        <SelectContent>{PAGE_SIZE_OPTIONS.map(option => <SelectItem key={option} value={option}>{option === "all" ? "ทั้งหมด" : `${option} รายการ`}</SelectItem>)}</SelectContent>
      </Select>
    </div>
  );
}
function shown(cell: SourceCell): string {
  if (cell.error !== undefined) return "ตรวจสอบ";
  const raw = cell.text.trim();
  if (raw === "" || /^[-+]?0+(\.0+)?$/.test(raw)) return "-";
  return /^-?\d+(\.\d+)?$/.test(raw) ? formatStockTotal(raw) : raw;
}
const MONTH_LABEL_FIELDS = { ...YEAR_LABELS, balance_quantity: "ยอด", remaining_quantity: "คงเหลือ" } as const;

function Kpi({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <Card className="min-w-0"><CardContent className="space-y-1 text-center">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="text-2xl font-semibold tabular-nums">{value}</p>
      <p className="text-xs text-muted-foreground">{hint}</p>
    </CardContent></Card>
  );
}

export function BioYearSummary({ currentPeriod, onViewMonth }: { currentPeriod: string; onViewMonth: (period: string) => void }) {
  const thisYear = /^\d{4}/.test(currentPeriod) ? Number(currentPeriod.slice(0, 4)) : new Date().getFullYear();
  const years = useMemo(() => Array.from({ length: 6 }, (_, i) => String(thisYear - i)), [thisYear]);
  const [year, setYear] = useState(String(thisYear));
  const [months, setMonths] = useState<MonthRows[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [month, setMonth] = useState("all");
  const [bu, setBu] = useState("");
  const [exporting, setExporting] = useState(false);
  const yearId = useId(), monthId = useId(), buId = useId();

  useEffect(() => {
    const controller = new AbortController();
    void fetchBioYear(year, controller.signal).then(data => {
      if (controller.signal.aborted) return;
      setMonths(data); setError("");
    }).catch((reason: unknown) => {
      if (!controller.signal.aborted) { setMonths([]); setError(reason instanceof Error ? reason.message : "BIO_READ_FAILED"); }
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [year]);

  const buOptions = useMemo(() => [...new Set(months.flatMap(entry => entry.rows.map(row => row.item.group.text.trim())).filter(Boolean))].sort((a, b) => a.localeCompare(b, "th")), [months]);
  // BU and month apply to the cards, the monthly table and the Excel export.
  const scoped = useMemo(() => months.map(entry => ({ period: entry.period, rows: entry.rows.filter(row => !bu || row.item.group.text.trim() === bu) })), [months, bu]);
  const monthRows = useMemo(() => summarizeMonths(year, scoped).filter(entry => month === "all" || String(entry.month) === month), [year, scoped, month]);
  const products = useMemo(() => aggregateYear(scoped.filter(entry => month === "all" || String(Number(entry.period.slice(5))) === month)), [scoped, month]);
  const total = (key: (typeof YEAR_AMOUNT_FIELDS)[number], list = products) => sumCells(list.map(row => row.summary[key]));
  const issued = sumCells(["issued_customer", "issued_promotion", "issued_office_sample", "issued_other"].flatMap(key => products.map(row => row.summary[key as "issued_customer"])));
  const withData = months.filter(entry => entry.rows.length > 0).length;
  const buddhist = String(Number(year) + 543);

  async function exportExcel() {
    setExporting(true);
    try { await downloadBioYearExcel({ yearLabel: buddhist, months: monthRows, products }); } catch { setError("EXPORT_FAILED"); } finally { setExporting(false); }
  }

  return (
    <section className="w-full min-w-0 max-w-full space-y-4" aria-label="สรุปรายปี Stock BIO">
      <div className="flex flex-wrap items-end justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3 sm:px-5">
        <div>
          <p className="text-lg font-semibold">สรุปรายปี</p>
          <p className="text-xs text-muted-foreground">{loading ? "กำลังโหลด..." : withData ? `ภาพรวมสต็อกสินค้า BIO ปี ${buddhist} · มีข้อมูล ${withData} เดือน · อ่านอย่างเดียว` : `ยังไม่มีข้อมูลในปี ${buddhist}`}</p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <div className="space-y-2"><Label htmlFor={yearId}>ปี (พ.ศ.)</Label>
            <Select value={year} onValueChange={value => { setLoading(true); setYear(value); setMonth("all"); setBu(""); }}>
              <SelectTrigger id={yearId} className="w-28 bg-surface"><SelectValue /></SelectTrigger>
              <SelectContent>{years.map(value => <SelectItem key={value} value={value}>{Number(value) + 543}</SelectItem>)}</SelectContent>
            </Select></div>
          <div className="space-y-2"><Label htmlFor={monthId}>เดือน</Label>
            <Select value={month} onValueChange={value => { setMonth(value); }}>
              <SelectTrigger id={monthId} className="w-32 bg-surface"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="all">ทุกเดือน</SelectItem>{THAI_MONTHS_SHORT.map((label, index) => <SelectItem key={label} value={String(index + 1)}>{label}</SelectItem>)}</SelectContent>
            </Select></div>
          <div className="space-y-2"><Label htmlFor={buId}>BU</Label>
            <Select value={bu || "all"} onValueChange={value => { setBu(value === "all" ? "" : value); }}>
              <SelectTrigger id={buId} className="w-36 bg-surface"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="all">ทุก BU</SelectItem>{buOptions.map(value => <SelectItem key={value} value={value}>{value}</SelectItem>)}</SelectContent>
            </Select></div>
          <Button type="button" disabled={loading || exporting || products.length === 0} onClick={() => void exportExcel()}><Download className="size-4" aria-hidden="true" />โหลด Excel</Button>
        </div>
      </div>
      {error && <p role="alert" className="rounded-lg border border-danger/30 bg-danger/5 p-3 text-sm text-danger">โหลดสรุปรายปีไม่สำเร็จ ({error})</p>}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi label="รายการสินค้า" value={products.length.toLocaleString("th-TH")} hint={`จำนวนสินค้าปี ${buddhist}`} />
        <Kpi label="รับเข้ารวม" value={shown(total("received_in", products))} hint={`รับคืน ${shown(total("received_return", products))}`} />
        <Kpi label="จ่ายออกรวม" value={shown(issued)} hint={`ลูกค้า ${shown(total("issued_customer", products))} · ชำรุด ${shown(total("damaged", products))}`} />
        <Kpi label="คงเหลือปลายปี" value={shown(total("remaining_quantity", products))} hint="รวมทุกสินค้าตามตัวกรอง" />
      </div>
      <div className="w-full min-w-0 max-w-full overflow-hidden rounded-xl border border-border bg-card">
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 sm:px-5"><p className="text-sm font-semibold">ตารางสรุปรายเดือน</p><p className="text-xs text-muted-foreground">แสดงข้อมูลตามเดือนและ BU ที่เลือกด้านบน</p></div>
        <div className="overflow-x-auto">
          <Table className="min-w-200 text-sm">
            <TableHeader variant="history"><TableRow>
              <TableHead scope="col">เดือน</TableHead><TableHead scope="col" className="text-right">รายการสินค้า</TableHead>
              {YEAR_AMOUNT_FIELDS.map(key => <TableHead key={key} scope="col" className="text-right">{MONTH_LABEL_FIELDS[key]}</TableHead>)}
              <TableHead scope="col"><span className="sr-only">ดูรายเดือน</span></TableHead>
            </TableRow></TableHeader>
            <TableBody>
              {monthRows.map(entry => (
                <TableRow key={entry.period}>
                  <TableCell className="font-medium">{THAI_MONTHS_SHORT[entry.month - 1]}</TableCell>
                  <TableCell className="text-right tabular-nums">{entry.count === 0 ? "-" : entry.count.toLocaleString("th-TH")}</TableCell>
                  {YEAR_AMOUNT_FIELDS.map(key => <TableCell key={key} className={`text-right tabular-nums ${key === "remaining_quantity" ? "font-semibold" : ""} ${entry.summary[key].error ? "text-danger" : ""}`}>{shown(entry.summary[key])}</TableCell>)}
                  <TableCell className="text-right"><Button type="button" variant="outline" size="sm" disabled={entry.count === 0} onClick={() => onViewMonth(entry.period)}>ดูรายเดือน</Button></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </div>
    </section>
  );
}

export function BioViewToggle({ value, onChange, yearDisabled, yearDisabledReason }: { value: "month" | "year"; onChange: (value: "month" | "year") => void; yearDisabled: boolean; yearDisabledReason?: string }) {
  return (
    <Tabs value={value} onValueChange={next => onChange(next === "year" ? "year" : "month")}>
      <TabsList aria-label="มุมมองสต็อก BIO">
        <TabsTrigger value="month">รายเดือน</TabsTrigger>
        <TabsTrigger value="year" disabled={yearDisabled} title={yearDisabledReason}>สรุปรายปี</TabsTrigger>
      </TabsList>
    </Tabs>
  );
}

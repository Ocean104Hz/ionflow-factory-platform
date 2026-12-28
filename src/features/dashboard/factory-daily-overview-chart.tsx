"use client";
import Link from "next/link";
import { useId, useState } from "react";
import { ArrowUpRight, ChevronRight } from "lucide-react";
import { Area, AreaChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { Button } from "@/src/components/ui/button";
import { Card } from "@/src/components/ui/card";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/src/components/ui/chart";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/src/components/ui/collapsible";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/src/components/ui/table";
import { cn } from "@/src/lib/utils";
import type { AnalyticsRow, SeriesKey } from "./dashboard-domain";

const config = {
  sales: { label: "ยอดขาย", color: "var(--primary-ink)" },
  producedLitres: { label: "ยอดผลิตปุ๋ย", color: "var(--success)" },
  rawUsedKg: { label: "วัตถุดิบเบิกใช้", color: "var(--info)" },
  salesOrders: { label: "ใบสั่งขาย", color: "var(--primary-ink)" },
  orders: { label: "คำสั่งผลิต", color: "var(--warning)" },
} satisfies ChartConfig;
const units: Record<SeriesKey, string> = { sales: "บาท", producedLitres: "ลิตร", rawUsedKg: "กก.", salesOrders: "ใบ", orders: "ใบ" };
const number = (value: number) => value.toLocaleString("th-TH", { maximumFractionDigits: 3 });
const label = (value: string, year = true) =>
  new Intl.DateTimeFormat("th-TH", {
    day: value.length === 10 ? "numeric" : undefined,
    month: "short",
    year: year ? "numeric" : undefined,
    timeZone: "UTC",
  }).format(new Date(`${value.length === 7 ? `${value}-01` : value}T00:00:00Z`));

function ComingSoonLabel({ name, color }: { name: string; color: string }) {
  return (
    <Button variant="outline" size="sm" disabled className="h-9 bg-muted/40 text-xs font-semibold text-muted-foreground shadow-none disabled:opacity-100">
      <span className="size-2.5 rounded-full" style={{ backgroundColor: color }} aria-hidden="true" />
      {name} · Coming soon
    </Button>
  );
}

export function FactoryDailyOverviewChart({
  rows,
  totals,
  salesComingSoon,
  showOrdersLink,
  ordersHref,
}: {
  rows: AnalyticsRow[];
  /** Only the series this user may see, with their totals for the period. */
  totals: Partial<Record<SeriesKey, number>>;
  /** Shows sales and orders as closed labels instead of selectable lines. */
  salesComingSoon: boolean;
  showOrdersLink: boolean;
  ordersHref: string;
}) {
  const gradientId = `trend-${useId().replaceAll(":", "")}`;
  const [picked, setPicked] = useState<SeriesKey | null>(null);
  const series = (Object.keys(config) as SeriesKey[]).filter((key) => totals[key] !== undefined);
  // One unit at a time: baht, litres and document counts must not share an axis.
  // Until one is chosen, open on production.
  const active = picked && series.includes(picked) ? picked : series.includes("producedLitres") ? "producedLitres" : series[0];
  const firstFilled = rows.findIndex((row) => row[active] !== 0);
  const monthly = rows[0]?.date.length === 7;
  const empty = rows.every((row) => row[active] === 0);
  return (
    <Card role="region" aria-labelledby="daily-overview-title" className="min-w-0 gap-0 rounded-2xl p-5 shadow-sm sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b pb-4">
        <div>
          <h2 id="daily-overview-title" className="text-base font-bold text-(--primary-ink) sm:text-lg">
            ภาพรวมราย{monthly ? "เดือน" : "วัน"} (การผลิต ยอดขาย และ{salesComingSoon ? "คำสั่งซื้อ" : "คำสั่งผลิต"})
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">คลิกป้ายเพื่อเลือกเส้นกราฟที่ต้องการดู{salesComingSoon && " · ยอดขายและคำสั่งซื้ออยู่ระหว่างพัฒนา"}</p>
        </div>
        {showOrdersLink && (
          <Button variant="link" size="sm" className="px-0 font-bold text-(--primary-ink)" asChild>
            <Link href={ordersHref}>ดูคำสั่งการผลิต<ArrowUpRight aria-hidden="true" /></Link>
          </Button>
        )}
      </div>
      <div className="my-5 flex flex-wrap items-center justify-between gap-3">
        <div role="group" aria-label="เลือกเส้นกราฟ" className="flex flex-wrap gap-2">
          {salesComingSoon && <ComingSoonLabel name="ยอดขาย" color={config.sales.color} />}
          {series.map((key) => (
            <Button
              key={key}
              variant="outline"
              size="sm"
              aria-pressed={key === active}
              onClick={() => setPicked(key)}
              className={cn("h-9 text-xs font-semibold shadow-none", key !== active && "bg-muted/40 text-muted-foreground")}
              style={key === active ? {
                color: config[key].color,
                borderColor: `color-mix(in srgb, ${config[key].color} 35%, transparent)`,
                backgroundColor: `color-mix(in srgb, ${config[key].color} 7%, transparent)`,
              } : undefined}
            >
              <span className="size-2.5 rounded-full" style={{ backgroundColor: config[key].color }} aria-hidden="true" />
              {config[key].label} ({units[key]})
            </Button>
          ))}
          {salesComingSoon && <ComingSoonLabel name="คำสั่งซื้อ" color={config.orders.color} />}
        </div>
        <dl className="flex flex-wrap gap-x-4 gap-y-1 rounded-xl border bg-muted/40 px-4 py-2 text-xs">
          <dt className="text-muted-foreground">สรุปช่วงเวลา:</dt>
          {salesComingSoon && <><dd>ยอดขาย: Coming soon</dd><dd>คำสั่งซื้อ: Coming soon</dd></>}
          {series.map((key) => (
            <dd key={key} className={key === active ? "font-bold" : undefined} style={key === active ? { color: config[key].color } : undefined}>
              {config[key].label}: {number(totals[key] ?? 0)} {units[key]}
            </dd>
          ))}
        </dl>
      </div>
      <div className="relative">
        <span className="absolute top-0 right-1 text-[11px]" style={{ color: config[active].color }} aria-hidden="true">{units[active]}</span>
        <ChartContainer
          config={config}
          className="aspect-auto h-72 w-full sm:h-80"
          role="group"
          aria-label={`กราฟ${config[active].label} หน่วย${units[active]}`}
        >
          <AreaChart accessibilityLayer data={rows} margin={{ top: 20, right: 0, left: 16, bottom: 4 }}>
            <defs>
              <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={config[active].color} stopOpacity={0.22} />
                <stop offset="100%" stopColor={config[active].color} stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid vertical={false} strokeOpacity={0.6} />
            <XAxis
              dataKey="date"
              tickFormatter={(value) => label(String(value), false)}
              tickLine={false}
              axisLine={false}
              interval="preserveStartEnd"
              minTickGap={32}
              tickMargin={12}
            />
            <YAxis
              orientation="right"
              width={active === "sales" ? 76 : 52}
              domain={[0, empty ? 4 : "auto"]}
              allowDecimals={units[active] !== "ใบ"}
              tickFormatter={(value) => number(Number(value))}
              tickLine={false}
              axisLine={false}
              tick={{ fill: config[active].color }}
            />
            <ChartTooltip
              content={
                <ChartTooltipContent
                  labelFormatter={(value) => label(String(value))}
                  formatter={(value) => (
                    <span className="font-medium tabular-nums">
                      {config[active].label}: {number(Number(value))} {units[active]}
                    </span>
                  )}
                />
              }
            />
            <Area
              type="monotone"
              dataKey={active}
              stroke={config[active].color}
              strokeWidth={2.5}
              fill={`url(#${gradientId})`}
              dot={rows.length <= 62 ? { r: 4, fill: "var(--card)", fillOpacity: 1, stroke: config[active].color, strokeWidth: 2 } : false}
              activeDot={{ r: 6, fill: "var(--card)", stroke: config[active].color, strokeWidth: 2 }}
              isAnimationActive={false}
            />
          </AreaChart>
        </ChartContainer>
        {empty && (
          <p role="status" className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-muted-foreground">
            ยังไม่มี{config[active].label}ในช่วงเวลานี้
          </p>
        )}
      </div>
      {monthly && firstFilled > 0 && (
        <p className="mt-2 text-xs text-muted-foreground">
          {config[active].label}ในช่วงนี้มีข้อมูลตั้งแต่ {label(rows[firstFilled].date)} เดือนก่อนหน้าที่เป็น 0 คือยังไม่มีข้อมูลในระบบ
        </p>
      )}
      <Collapsible className="mt-3">
        <CollapsibleTrigger asChild>
          <Button variant="ghost" size="sm" className="group px-1 text-xs font-normal text-muted-foreground">
            <ChevronRight aria-hidden="true" className="transition-transform duration-200 group-data-[state=open]:rotate-90 motion-reduce:transition-none" />
            ดูข้อมูลกราฟแบบตาราง
          </Button>
        </CollapsibleTrigger>
        <CollapsibleContent>
          <div className="mt-2 max-h-72 overflow-auto">
            <Table>
              <TableCaption className="sr-only">ค่าจริงของทุกช่วงในกราฟ</TableCaption>
              <TableHeader>
                <TableRow>
                  <TableHead>{monthly ? "เดือน" : "วันที่"}</TableHead>
                  {series.map((key) => <TableHead key={key} className="text-right">{config[key].label} ({units[key]})</TableHead>)}
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row) => (
                  <TableRow key={row.date}>
                    <TableHead scope="row" className="font-normal">{label(row.date)}</TableHead>
                    {series.map((key) => <TableCell key={key} className="text-right tabular-nums">{number(row[key])}</TableCell>)}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </CollapsibleContent>
      </Collapsible>
    </Card>
  );
}

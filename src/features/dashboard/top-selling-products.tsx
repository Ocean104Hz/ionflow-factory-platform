"use client";
import { useState } from "react";
import { PackageCheck } from "lucide-react";
import { Button } from "@/src/components/ui/button";
import { Card } from "@/src/components/ui/card";
import { Progress } from "@/src/components/ui/progress";
import type { SalesLine } from "./dashboard-domain";
import type { OrderedProduct } from "./dashboard-stock";

const number = (value: number) => value.toLocaleString("th-TH", { maximumFractionDigits: 2 });
type Row = { name: string; detail: string; value: number; shown: string };

function Ranking({ note, rows, empty, emptyTitle = "ยังไม่มียอดขายในช่วงนี้", children }: { note: string; rows: Row[]; empty: string; emptyTitle?: string; children?: React.ReactNode }) {
  return (
    <Card role="region" aria-labelledby="top-selling-title" className="gap-6 rounded-2xl p-5 shadow-[0_8px_28px_rgba(15,23,42,0.05)] sm:p-6">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id="top-selling-title" className="text-lg font-bold">สินค้าขายดี 5 อันดับ</h2>
          <p className="mt-1 text-sm text-muted-foreground">{note}</p>
        </div>
        <PackageCheck className="size-5 text-(--primary-ink)" aria-hidden="true" />
      </div>
      {children}
      {rows.length ? (
        <ol className="space-y-4">
          {rows.map((row, index) => (
            <li key={`${row.name}:${row.detail}`}>
              <div className="mb-2 flex items-start justify-between gap-4 text-sm">
                <span className="min-w-0">
                  <span className="font-semibold">{index + 1}. {row.name}</span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">{row.detail}</span>
                </span>
                <span className="shrink-0 font-bold text-(--primary-ink) tabular-nums">{row.shown}</span>
              </div>
              <Progress value={(row.value / rows[0].value) * 100} aria-label={`ยอดขาย ${row.name} เทียบกับอันดับ 1`} />
            </li>
          ))}
        </ol>
      ) : (
        <div role="status" className="flex h-36 flex-col items-center justify-center rounded-xl bg-muted/40 px-4 text-center">
          <strong className="text-base">{emptyTitle}</strong>
          <span className="mt-1 text-sm text-muted-foreground">{empty}</span>
        </div>
      )}
    </Card>
  );
}

export function TopSellingComingSoon() {
  return <Ranking note="เรียงตามยอดขายในช่วงที่เลือก" rows={[]} emptyTitle="Coming soon" empty="จะคำนวณจากข้อมูลใบแจ้งหนี้ (Invoices)" />;
}

export function TopSellingProducts({ products }: { products: SalesLine[] }) {
  return (
    <Ranking
      note="เรียงตามยอดขายในช่วงที่เลือก" empty="คำนวณจากใบแจ้งหนี้ (Invoices) ที่ออกแล้ว"
      rows={products.map((product) => ({
        name: product.name, detail: [product.sku, `${number(product.quantity)} ${product.unit}`].filter(Boolean).join(" · "),
        value: product.amount, shown: `฿${number(product.amount)}`,
      }))}
    />
  );
}

/** Used until invoices exist: sales orders have quantities but no price, so each unit is ranked on its own. */
export function TopOrderedProducts({ products }: { products: OrderedProduct[] }) {
  const [picked, setPicked] = useState("");
  const units = [...new Set(products.map((row) => row.unit))];
  const unit = units.includes(picked) ? picked : units[0];
  return (
    <Ranking
      note="เรียงตามจำนวนที่สั่งในช่วงที่เลือก แยกตามหน่วยนับ" empty="คำนวณจากใบสั่งขาย (SO) ในหน้าสต็อกสินค้า"
      rows={products.filter((row) => row.unit === unit).map((row) => ({
        name: row.name, detail: `${number(row.orders)} ใบสั่งขาย`, value: row.quantity, shown: `${number(row.quantity)} ${row.unit}`,
      }))}
    >
      {units.length > 1 && (
        <div role="group" aria-label="เลือกหน่วยนับ" className="-mt-2 flex flex-wrap gap-2">
          {units.map((name) => (
            <Button
              key={name} size="sm" variant={name === unit ? "default" : "outline"} aria-pressed={name === unit} onClick={() => setPicked(name)}
              className={name === unit
                ? "h-9 text-xs font-semibold shadow-none"
                : "h-9 bg-muted/40 text-xs font-semibold text-muted-foreground shadow-none"}
            >
              {name || "ไม่ระบุหน่วย"}
            </Button>
          ))}
        </div>
      )}
    </Ranking>
  );
}

import { PackageCheck } from "lucide-react";
import { Card } from "@/src/components/ui/card";
import { Progress } from "@/src/components/ui/progress";
import type { SalesLine } from "./dashboard-domain";

const number = (value: number) => value.toLocaleString("th-TH", { maximumFractionDigits: 2 });

export function TopSellingProducts({ products }: { products: SalesLine[] }) {
  return (
    <Card role="region" aria-labelledby="top-selling-title" className="gap-6 rounded-2xl p-5 shadow-[0_8px_28px_rgba(15,23,42,0.05)] sm:p-6">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id="top-selling-title" className="text-lg font-bold">สินค้าขายดี 5 อันดับ</h2>
          <p className="mt-1 text-sm text-muted-foreground">เรียงตามยอดขายในช่วงที่เลือก</p>
        </div>
        <PackageCheck className="size-5 text-(--primary-ink)" aria-hidden="true" />
      </div>
      {products.length ? (
        <ol className="space-y-4">
          {products.map((product, index) => (
            <li key={`${product.sku || product.name}:${product.unit}`}>
              <div className="mb-2 flex items-start justify-between gap-4 text-sm">
                <span className="min-w-0">
                  <span className="font-semibold">{index + 1}. {product.name}</span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">
                    {[product.sku, `${number(product.quantity)} ${product.unit}`].filter(Boolean).join(" · ")}
                  </span>
                </span>
                <span className="font-bold text-(--primary-ink) tabular-nums">฿{number(product.amount)}</span>
              </div>
              <Progress value={(product.amount / products[0].amount) * 100} aria-label={`ยอดขาย ${product.name} เทียบกับอันดับ 1`} />
            </li>
          ))}
        </ol>
      ) : (
        <div role="status" className="flex h-36 flex-col items-center justify-center rounded-xl bg-muted/40 px-4 text-center">
          <strong className="text-base">ยังไม่มียอดขายในช่วงนี้</strong>
          <span className="mt-1 text-sm text-muted-foreground">คำนวณจากใบแจ้งหนี้ (Invoices) ที่ออกแล้ว</span>
        </div>
      )}
    </Card>
  );
}

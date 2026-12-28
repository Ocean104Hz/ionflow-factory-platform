import { TrendingDown, TrendingUp, type LucideIcon } from "lucide-react";
import { Button } from "@/src/components/ui/button";
import {
  Card,
  CardAction,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/src/components/ui/card";
import { cn } from "@/src/lib/utils";

const tones = {
  primary: "bg-primary/7 text-(--primary-ink)",
  success: "bg-success/8 text-success",
  warning: "bg-warning/10 text-warning",
};
export type SectionCardItem = {
  title: string;
  value: string;
  detail: string;
  icon: LucideIcon;
  tone: keyof typeof tones;
  /** Percentage against the previous period, with the text that says which period. */
  change?: { percent: number; against: string };
  /** Shown when the range has no data although the source does. */
  hint?: { text: string; action: string; onClick: () => void };
};
export function SectionCards({ items }: { items: SectionCardItem[] }) {
  return (
    <div className={cn("grid gap-5", items.length === 2 && "sm:grid-cols-2", items.length === 3 && "md:grid-cols-3", items.length > 3 && "sm:grid-cols-2 xl:grid-cols-4")}>
      {items.map((item) => (
        <Card
          key={item.title}
          className="group gap-3 rounded-2xl p-5 shadow-sm transition-[transform,box-shadow] duration-200 ease-out hover:shadow-md motion-safe:hover:-translate-y-0.5"
        >
          <CardHeader className="gap-2 px-0">
            <CardDescription className="text-xs font-medium">{item.title}</CardDescription>
            <CardTitle className="text-2xl font-bold break-words text-(--primary-ink) tabular-nums lg:text-3xl">{item.value}</CardTitle>
            <CardAction>
              <span className={cn("inline-flex size-10 items-center justify-center rounded-xl", tones[item.tone])}>
                <item.icon className="size-5" aria-hidden="true" />
              </span>
            </CardAction>
          </CardHeader>
          <CardFooter className="mt-auto flex-col items-start gap-1 border-t px-0 pt-3 text-xs leading-5 text-muted-foreground">
            <span>{item.detail}</span>
            {item.change && (
              <span className="flex items-center gap-1">
                {item.change.percent < 0 ? <TrendingDown className="size-3.5" aria-hidden="true" /> : <TrendingUp className="size-3.5" aria-hidden="true" />}
                <span className="font-semibold tabular-nums">{item.change.percent > 0 ? "+" : ""}{item.change.percent.toLocaleString("th-TH", { maximumFractionDigits: 1 })}%</span>
                {item.change.against}
              </span>
            )}
            {item.hint && (
              <span>
                {item.hint.text}{" "}
                <Button variant="link" size="sm" className="h-auto p-0 text-xs font-semibold" onClick={item.hint.onClick}>{item.hint.action}</Button>
              </span>
            )}
          </CardFooter>
        </Card>
      ))}
    </div>
  );
}

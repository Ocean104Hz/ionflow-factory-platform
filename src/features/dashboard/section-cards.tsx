import type { LucideIcon } from "lucide-react";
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
};
export function SectionCards({ items }: { items: SectionCardItem[] }) {
  return (
    <div className={cn("grid gap-5", items.length === 2 && "sm:grid-cols-2", items.length > 2 && "md:grid-cols-3")}>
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
          <CardFooter className="border-t px-0 pt-3 text-xs leading-5 text-muted-foreground">{item.detail}</CardFooter>
        </Card>
      ))}
    </div>
  );
}

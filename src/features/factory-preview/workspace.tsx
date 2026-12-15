"use client";

import { ScopedProvider } from "./scoped-provider";
import { WarehouseReference } from "./warehouse-reference";
import { MasterDirectory } from "./master-directory";
import { useEffect, useState } from "react";
import {
  ArrowRight,
  Building2,
  Check,
  ChevronsUpDown,
  Factory,
  LockKeyhole,
} from "lucide-react";
import { Avatar, AvatarFallback } from "@/src/components/ui/avatar";
import { Badge } from "@/src/components/ui/badge";
import { Button } from "@/src/components/ui/button";
import { Card } from "@/src/components/ui/card";
import { Label } from "@/src/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/src/components/ui/radio-group";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from "@/src/components/ui/dropdown-menu";
import type {
  FactoryOption,
  PreviewData,
} from "@/src/server/factories/preview";

// A full document request rechecks the session and membership even when revisiting a route.
function navigate(path: "/select-factory" | `/factory-workspace/${string}`) {
  window.location.assign(new URL(path, window.location.origin));
}

export function Notice({
  message,
  retry,
  back,
}: {
  message: string;
  retry?: boolean;
  back?: boolean;
}) {
  return (
    <main className="mx-auto max-w-md px-5 py-24">
      <Card className="items-center p-8 text-center">
        <Factory className="size-9 text-primary" aria-hidden />
        <h1 role="alert" className="text-lg font-semibold">
          {message}
        </h1>
        {retry && (
          <Button onClick={() => location.reload()}>ลองอีกครั้ง</Button>
        )}
        {back && (
          <Button variant="outline" onClick={() => navigate("/select-factory")}>
            กลับไปเลือกโรงงาน
          </Button>
        )}
      </Card>
    </main>
  );
}

export function FactorySwitcher({
  current,
  factories,
  onSwitch,
}: {
  current: FactoryOption;
  factories: FactoryOption[];
  onSwitch: (id: string) => void;
}) {
  const info = (
    <span className="grid min-w-0 gap-1 text-left whitespace-normal [overflow-wrap:anywhere]">
      <span className="text-xs text-muted-foreground">{current.company}</span>
      <strong className="text-base">
        {current.name} · {current.code}
      </strong>
      <span className="text-xs text-muted-foreground">
        {current.roles.join(", ")}
      </span>
    </span>
  );
  if (factories.length === 1) return info;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          aria-label={"สลับโรงงาน ปัจจุบัน " + current.name}
          className="h-auto w-full justify-between gap-4 py-3"
        >
          {info}
          <ChevronsUpDown aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className="w-[var(--radix-dropdown-menu-trigger-width)]"
      >
        {factories.map((f) => (
          <DropdownMenuItem
            key={f.id}
            aria-current={f.id === current.id}
            onSelect={() => {
              if (f.id !== current.id) onSwitch(f.id);
            }}
          >
            <span className="grid flex-1 [overflow-wrap:anywhere]">
              {f.name} · {f.code}
              <span className="text-xs text-muted-foreground">{f.company}</span>
            </span>
            {f.id === current.id && <Check aria-label="โรงงานปัจจุบัน" />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function Selection({
  factories,
  enter,
}: {
  factories: FactoryOption[];
  enter: (id: string) => void;
}) {
  const [selected, setSelected] = useState("");
  const companies = new Map(factories.map((f) => [f.companyId, f.company]));
  return (
    <>
      <div className="factory-page-header mb-8">
        <h1 id="heading" className="text-3xl font-bold tracking-tight">
          เลือกพื้นที่ทำงาน
        </h1>
        <p className="mt-2 text-muted-foreground">
          คุณมีสิทธิ์เข้าถึง {factories.length} โรงงาน
        </p>
      </div>
      {!factories.length ? (
        <Card role="status" className="p-6">
          บัญชีของคุณยังไม่ได้รับสิทธิ์เข้าถึงโรงงาน กรุณาติดต่อผู้ดูแลระบบ
        </Card>
      ) : (
        <>
          <RadioGroup
            aria-labelledby="heading"
            value={selected}
            onValueChange={setSelected}
            className={
              companies.size > 1 ? "items-start gap-6 md:grid-cols-2" : "gap-7"
            }
          >
            {Array.from(companies, ([id, company]) => (
              <section key={id}>
                <h2 className="mb-3 flex items-center gap-2 font-semibold [overflow-wrap:anywhere]">
                  <Building2
                    className="size-4 shrink-0 text-muted-foreground"
                    aria-hidden
                  />
                  {company}
                </h2>
                <div
                  className={
                    companies.size === 1
                      ? "grid gap-3 md:grid-cols-2"
                      : "grid gap-3"
                  }
                >
                  {factories
                    .filter((f) => f.companyId === id)
                    .map((f) => (
                      <Card
                        key={f.id}
                        data-selected={selected === f.id}
                        className="gap-0 py-0 transition-colors duration-[var(--motion-fast)] ease-out hover:border-primary focus-within:ring-2 focus-within:ring-ring data-[selected=true]:border-primary data-[selected=true]:bg-accent"
                      >
                        <Label
                          htmlFor={f.id}
                          className="flex h-full cursor-pointer items-start gap-3 p-5"
                        >
                          <span className="rounded-lg bg-primary/10 p-3 text-primary">
                            <Factory aria-hidden className="size-5" />
                          </span>
                          <span className="grid min-w-0 flex-1 gap-2 [overflow-wrap:anywhere]">
                            <span className="text-xs text-muted-foreground">
                              {f.code}
                            </span>
                            <strong className="text-lg leading-snug">
                              {f.name}
                            </strong>
                            <span className="flex flex-wrap gap-1">
                              {f.roles.map((r) => (
                                <Badge
                                  key={r}
                                  variant="outline"
                                  className="max-w-full whitespace-normal"
                                >
                                  {r}
                                </Badge>
                              ))}
                            </span>
                          </span>
                          <RadioGroupItem
                            value={f.id}
                            id={f.id}
                            aria-label={company + " " + f.name + " " + f.code}
                            className="shrink-0"
                          />
                        </Label>
                      </Card>
                    ))}
                </div>
              </section>
            ))}
          </RadioGroup>
          <div className="mt-8 flex justify-end border-t pt-5">
            <Button
              size="lg"
              className="w-full sm:w-auto"
              disabled={!selected}
              onClick={() => enter(selected)}
            >
              เข้าสู่พื้นที่ทำงาน <ArrowRight aria-hidden />
            </Button>
          </div>
        </>
      )}
    </>
  );
}

export function Preview({ data }: { data: PreviewData }) {
  const [pending, setPending] = useState(false);
  const current = data.factories.find((f) => f.id === data.current);
  useEffect(() => {
    // Conceal even portal content before a browser history snapshot is taken.
    function hide() {
      document.documentElement.style.visibility = "hidden";
    }
    function restore(event: PageTransitionEvent) {
      if (event.persisted) location.reload();
    }
    window.addEventListener("pagehide", hide);
    window.addEventListener("pageshow", restore);
    return () => {
      window.removeEventListener("pagehide", hide);
      window.removeEventListener("pageshow", restore);
    };
  }, []);
  function enter(id: string) {
    if (pending) return;
    setPending(true);
    navigate(
      `/factory-workspace/${encodeURIComponent(id)}${data.masters ? "/masters" : ""}`,
    );
  }
  if (pending)
    return (
      <main role="status" className="mx-auto max-w-md p-10 text-center">
        กำลังตรวจสอบสิทธิ์โรงงาน
      </main>
    );
  return (
    <>
      <header className="border-b bg-card">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-5 py-4">
          <span className="flex shrink-0 items-center gap-2 font-semibold text-primary">
            <Factory className="size-6" aria-hidden />
            Ionflow Factory
          </span>
          <span className="flex min-w-0 items-center gap-2 text-sm">
            <Avatar>
              <AvatarFallback>{data.displayName.slice(0, 1)}</AvatarFallback>
            </Avatar>
            <span className="truncate">{data.displayName}</span>
          </span>
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-5 py-10 sm:py-14">
        {current ? (
          <div className="grid gap-6 md:grid-cols-[18rem_1fr]">
            <aside>
              <FactorySwitcher
                current={current}
                factories={data.factories}
                onSwitch={enter}
              />
              {data.canReadMasters && (
                <Button asChild variant="outline" className="mt-3 w-full">
                  <a
                    href={`/factory-workspace/${current.id}${data.masters ? "" : "/masters"}`}
                  >
                    {data.masters
                      ? "กลับพื้นที่ทำงาน"
                      : "ทะเบียนสถานที่และคลัง"}
                  </a>
                </Button>
              )}
            </aside>
            <ScopedProvider
              key={data.viewKey}
              view={data.viewKey!}
              factory={current.id}
            >
              {data.masters ? (
                <MasterDirectory
                  key={current.id}
                  factoryId={current.id}
                  manage={data.canManageMasters}
                  factory={current.name}
                  rows={data.masters}
                />
              ) : (
                <Card className="min-w-0 gap-4 p-6 sm:p-8">
                  <Badge variant="secondary">พื้นที่ทดลอง</Badge>
                  <h1 className="text-2xl font-bold [overflow-wrap:anywhere]">
                    {current.name}
                  </h1>
                  <dl className="grid grid-cols-[auto_1fr] gap-x-5 gap-y-3 text-sm [overflow-wrap:anywhere]">
                    <dt>บริษัท</dt>
                    <dd>{current.company}</dd>
                    <dt>รหัสโรงงาน</dt>
                    <dd>{current.code}</dd>
                    <dt>บทบาท</dt>
                    <dd>{current.roles.join(", ")}</dd>
                  </dl>
                  {data.canUseWarehouse && (
                    <WarehouseReference
                      factoryId={current.id}
                      key={current.id}
                    />
                  )}
                  <p className="mt-3 flex items-center gap-2 border-t pt-5 text-sm text-muted-foreground">
                    <LockKeyhole className="size-4 shrink-0" aria-hidden />
                    โมดูลธุรกิจยังไม่เปิดใช้งาน
                  </p>
                  <ul className="grid gap-2">
                    {data.modules?.map((m) => (
                      <li
                        key={m.key}
                        data-readiness={m.readiness}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-sm"
                      >
                        <span>{m.name}</span>
                        <Badge variant="secondary">รอ Data Isolation</Badge>
                      </li>
                    ))}
                  </ul>
                </Card>
              )}
            </ScopedProvider>
          </div>
        ) : (
          <Selection factories={data.factories} enter={enter} />
        )}
      </main>
    </>
  );
}

"use client";

import { useState } from "react";
import {
  Factory,
  Plus,
  Search,
  CircleCheck,
  PowerOff,
  MapPin,
  Settings,
  ShieldCheck,
} from "lucide-react";

import { Button } from "@/src/components/ui/button";
import { Badge } from "@/src/components/ui/badge";
import { Card, CardContent } from "@/src/components/ui/card";
import { Input } from "@/src/components/ui/input";
import {
  CreateFactoryDialog,
  type CreateFactoryData,
} from "@/src/components/platform-admin/create-factory-dialog";
import {
  FactoryDetailSheet,
  type FactoryDetailData,
} from "@/src/components/platform-admin/factory-detail-sheet";

type FactoryItem = {
  id: string;
  name: string;
  code: string;
  location: string;
  active: boolean;
  company?: string;
  adminEmail?: string;
};

const initialFactories: FactoryItem[] = [
  {
    id: "1",
    name: "Foliar Fertilizer (Nan)",
    code: "FF-NAN",
    location: "น่าน",
    active: true,
  },
  {
    id: "2",
    name: "โรงงานตัวอย่าง B",
    code: "FAC-B",
    location: "กรุงเทพมหานคร",
    active: true,
  },
  {
    id: "3",
    name: "โรงงานตัวอย่าง C",
    code: "FAC-C",
    location: "ระยอง",
    active: false,
  },
];

export default function FactoryManagementPage() {
  const [factories, setFactories] = useState(initialFactories);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [createOpen, setCreateOpen] = useState(false);
  const [selectedFactoryId, setSelectedFactoryId] = useState<string | null>(
    null,
  );

  const selectedFactory = factories.find(
    (factory) => factory.id === selectedFactoryId,
  );

  const activeCount = factories.filter((f) => f.active).length;
  const inactiveCount = factories.length - activeCount;

  const filteredFactories = factories.filter((f) => {
    const matchesSearch = `${f.name} ${f.code} ${f.location}`
      .toLowerCase()
      .includes(search.toLowerCase());

    const matchesStatus =
      filter === "all" ||
      (filter === "active" && f.active) ||
      (filter === "inactive" && !f.active);

    return matchesSearch && matchesStatus;
  });

  const summaries = [
    {
      label: "โรงงานทั้งหมด",
      count: factories.length,
      icon: Factory,
      color: "text-blue-700",
      background: "bg-blue-50",
      filter: "all",
    },
    {
      label: "เปิดใช้งาน",
      count: activeCount,
      icon: CircleCheck,
      color: "text-emerald-700",
      background: "bg-emerald-50",
      filter: "active",
    },
    {
      label: "ปิดใช้งาน",
      count: inactiveCount,
      icon: PowerOff,
      color: "text-slate-600",
      background: "bg-slate-100",
      filter: "inactive",
    },
  ];

  function handleCreateFactory(data: CreateFactoryData) {
    const newFactory: FactoryItem = {
      id: crypto.randomUUID(),
      name: data.name,
      code: data.code,
      company: data.company,
      location: data.location || "ไม่ระบุ",
      adminEmail: data.adminEmail,
      active: true,
    };

    setFactories((previous) => [...previous, newFactory]);

    setFilter("all");
    setSearch("");
  }

  function handleUpdateFactory(data: FactoryDetailData) {
    setFactories((previous) =>
      previous.map((factory) =>
        factory.id === data.id ? { ...factory, ...data } : factory,
      ),
    );
  }

  function toggleFactory(factory: FactoryItem) {
    const message = factory.active
      ? `ยืนยันปิดใช้งาน ${factory.name}?\nข้อมูลเดิมจะไม่ถูกลบ`
      : `ยืนยันเปิดใช้งาน ${factory.name}?`;

    if (!window.confirm(message)) return;

    setFactories((previous) =>
      previous.map((item) =>
        item.id === factory.id ? { ...item, active: !item.active } : item,
      ),
    );
  }

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="border-b bg-[#142e49] text-white">
        <div className="mx-auto flex max-w-[1440px] items-center justify-between px-6 py-4">
          <div className="flex items-center gap-3">
            <Factory className="size-8" />
            <div>
              <p className="text-lg font-bold tracking-wide">IONFLOW</p>
              <p className="text-xs text-slate-300">
                Factory Management Console
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 text-sm">
            <ShieldCheck className="size-4" />
            Super Admin Preview
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1440px] space-y-8 p-6 lg:p-10">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">จัดการโรงงาน</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              ภาพรวมและสถานะการใช้งานโรงงานทั้งหมด
            </p>
          </div>

          <Button
            onClick={() => setCreateOpen(true)}
            className="bg-[#142e49] text-white"
          >
            <Plus className="size-4" />
            สร้างโรงงาน
          </Button>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          {summaries.map((item) => (
            <button
              key={item.filter}
              type="button"
              aria-pressed={filter === item.filter}
              onClick={() => setFilter(item.filter)}
              className="rounded-xl text-left focus-visible:outline-2 focus-visible:outline-ring"
            >
              <Card
                className={
                  filter === item.filter
                    ? "border-slate-500 shadow-sm"
                    : "transition-colors hover:border-slate-400"
                }
              >
                <CardContent className="flex items-center justify-between gap-4 p-5">
                  <div>
                    <p className="text-sm text-muted-foreground">
                      {item.label}
                    </p>
                    <p className="mt-2 text-3xl font-semibold tabular-nums">
                      {item.count}
                      <span className="ml-2 text-sm font-normal text-muted-foreground">
                        แห่ง
                      </span>
                    </p>
                  </div>

                  <div
                    className={`rounded-lg p-3 ${item.background} ${item.color}`}
                  >
                    <item.icon className="size-6" />
                  </div>
                </CardContent>
              </Card>
            </button>
          ))}
        </div>

        <section className="space-y-4">
          <div>
            <h2 className="text-lg font-semibold">โรงงานในระบบ</h2>
            <p className="text-sm text-muted-foreground">
              แสดง {filteredFactories.length} จาก {factories.length} โรงงาน
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="relative w-full sm:max-w-sm">
              <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                aria-label="ค้นหาโรงงาน"
                placeholder="ค้นหาชื่อหรือรหัสโรงงาน..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-9"
              />
            </div>

            <div className="flex flex-wrap gap-2">
              {[
                ["all", "ทั้งหมด"],
                ["active", "เปิดใช้งาน"],
                ["inactive", "ปิดใช้งาน"],
              ].map(([value, label]) => (
                <Button
                  key={value}
                  variant={filter === value ? "default" : "outline"}
                  size="sm"
                  aria-pressed={filter === value}
                  onClick={() => setFilter(value)}
                >
                  {label}
                </Button>
              ))}
            </div>
          </div>

          <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
            {filteredFactories.map((factory) => (
              <Card key={factory.id} className="shadow-sm">
                <CardContent className="space-y-5 p-5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="rounded-lg bg-muted p-3">
                      <Factory className="size-6" />
                    </div>

                    <Badge
                      variant="outline"
                      className={
                        factory.active
                          ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                          : "border-slate-200 bg-slate-100 text-slate-600"
                      }
                    >
                      {factory.active ? "เปิดใช้งาน" : "ปิดใช้งาน"}
                    </Badge>
                  </div>

                  <div>
                    <h3 className="text-base font-semibold">{factory.name}</h3>
                    <p className="mt-1 text-sm text-muted-foreground">
                      {factory.code}
                    </p>

                    <div className="mt-3 flex items-center gap-2 text-sm text-muted-foreground">
                      <MapPin className="size-4" />
                      {factory.location}
                    </div>
                  </div>

                  <div className="space-y-4 border-t pt-4">
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-muted-foreground">ฐานข้อมูล</span>
                      <span className="text-emerald-700">
                        พร้อมใช้งาน (จำลอง)
                      </span>
                    </div>

                    <div className="flex items-center justify-between text-sm">
                      <span className="text-muted-foreground">
                        การเข้าถึงระบบ
                      </span>

                      <button
                        type="button"
                        role="switch"
                        aria-checked={factory.active}
                        aria-label={`การเข้าถึง ${factory.name}`}
                        onClick={() => toggleFactory(factory)}
                        className={`relative h-6 w-11 rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-ring ${
                          factory.active ? "bg-emerald-600" : "bg-slate-400"
                        }`}
                      >
                        <span
                          className={`absolute left-0.5 top-0.5 size-5 rounded-full bg-white shadow transition-transform ${
                            factory.active ? "translate-x-5" : "translate-x-0"
                          }`}
                        />
                      </button>
                    </div>
                  </div>

                  <Button
                    variant="outline"
                    className="w-full"
                    onClick={() => setSelectedFactoryId(factory.id)}
                  >
                    <Settings className="size-4" />
                    จัดการโรงงาน
                  </Button>
                </CardContent>
              </Card>
            ))}

            {filter === "all" && !search && (
              <button
                type="button"
                onClick={() => setCreateOpen(true)}
                className="flex min-h-72 flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed bg-muted/20 text-muted-foreground"
              >
                <Plus className="size-8" />
                <span className="font-medium">เพิ่มโรงงานใหม่</span>
                <span className="text-xs">
                  สร้างพื้นที่ทำงานและฐานข้อมูลใหม่
                </span>
              </button>
            )}
          </div>

          {filteredFactories.length === 0 && (
            <div className="rounded-xl border border-dashed py-16 text-center text-sm text-muted-foreground">
              ไม่พบโรงงานที่ตรงกับการค้นหา
            </div>
          )}
        </section>

        <footer className="border-t pt-4 text-xs text-muted-foreground">
          UI Preview · ข้อมูลจำลอง · ไม่เชื่อมต่อฐานข้อมูลจริง
        </footer>
      </main>

      <CreateFactoryDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        existingCodes={factories.map((f) => f.code)}
        onCreate={handleCreateFactory}
      />

      {selectedFactory && (
        <FactoryDetailSheet
          key={selectedFactory.id}
          factory={selectedFactory}
          onClose={() => setSelectedFactoryId(null)}
          onSave={handleUpdateFactory}
          onToggle={toggleFactory}
        />
      )}
    </div>
  );
}

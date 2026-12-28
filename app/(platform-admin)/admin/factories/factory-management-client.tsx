"use client";

import { useEffect, useState } from "react";
import {
  Factory,
  Plus,
  Search,
  CircleCheck,
  PowerOff,
  MapPin,
  Settings,
  ShieldCheck,
  Loader2,
  AlertCircle,
  RefreshCw,
} from "lucide-react";

import { Button } from "@/src/components/ui/button";
import { Badge } from "@/src/components/ui/badge";
import { Card, CardContent } from "@/src/components/ui/card";
import { Input } from "@/src/components/ui/input";
import {
  CreateFactoryDialog,
  type CreateFactoryData,
} from "@/src/components/platform-admin/create-factory-dialog";

type FactoryStatus = "PROVISIONING" | "ACTIVE" | "INACTIVE" | "FAILED";

type FactoryItem = {
  id: string;
  name: string;
  code: string;
  location: string | null;
  company: string | null;
  adminEmail: string | null;
  status: FactoryStatus;
  createdAt: string;
  updatedAt: string;
};

type FactoryResponse = {
  ok: boolean;
  factories?: FactoryItem[];
  error?: string;
};

const statusConfig: Record<
  FactoryStatus,
  { label: string; className: string }
> = {
  ACTIVE: {
    label: "เปิดใช้งาน",
    className: "border-emerald-200 bg-emerald-50 text-emerald-700",
  },
  INACTIVE: {
    label: "ปิดใช้งาน",
    className: "border-slate-200 bg-slate-100 text-slate-600",
  },
  PROVISIONING: {
    label: "กำลังเตรียมระบบ",
    className: "border-amber-200 bg-amber-50 text-amber-700",
  },
  FAILED: {
    label: "สร้างระบบไม่สำเร็จ",
    className: "border-red-200 bg-red-50 text-red-700",
  },
};

function readCsrfToken(): string {
  const cookie = document.cookie
    .split(";")
    .map((item) => item.trim())
    .find((item) => item.startsWith("ionflow_factory_csrf="));

  if (!cookie) {
    throw new Error("ไม่พบข้อมูลยืนยันความปลอดภัย กรุณาเข้าสู่ระบบใหม่");
  }

  return decodeURIComponent(cookie.slice("ionflow_factory_csrf=".length));
}

export default function FactoryManagementPage() {
  const [factories, setFactories] = useState<FactoryItem[]>([]);

  const [changing, setChanging] = useState(false);

  async function changeAvailability(factory: FactoryItem) {
    const suspended = factory.status === "ACTIVE";
    const label = suspended ? "ระงับการใช้งาน" : "เปิดใช้งานอีกครั้ง";
    if (!window.confirm(`ยืนยัน${label}โรงงาน ${factory.name} (${factory.code}) หรือไม่`)) return;
    setChanging(true);
    setSuccessMessage(null);
    try {
      const response = await fetch("/api/platform-admin/factories", {
        method: "PATCH",
        headers: {"content-type":"application/json","x-csrf-token":readCsrfToken()},
        cache: "no-store",
        body: JSON.stringify({id:factory.id,updatedAt:factory.updatedAt,suspended}),
      });
      if (!response.ok) {
        setError(response.status === 409 ? "สถานะโรงงานเปลี่ยนไปหรือยังไม่พร้อม กรุณาโหลดข้อมูลใหม่" : "เปลี่ยนสถานะโรงงานไม่สำเร็จ");
        return;
      }
      setSuccessMessage(`${label}โรงงาน ${factory.name} แล้ว`);
      setReloadKey(previous=>previous+1);
    } catch {
      setError("ยังยืนยันผลไม่ได้ กรุณาโหลดข้อมูลโรงงานใหม่");
    } finally {
      setChanging(false);
    }
  }

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [createOpen, setCreateOpen] = useState(false);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();

    async function loadFactories() {
      setLoading(true);
      setError(null);
      setFactories([]);

      try {
        const response = await fetch("/api/platform-admin/factories", {
          method: "GET",
          credentials: "same-origin",
          cache: "no-store",
          signal: controller.signal,
        });

        if (response.status === 401 || response.status === 403) {
          window.location.replace("/admin/login");
          return;
        }

        if (!response.ok) {
          throw new Error("FACTORY_LOAD_FAILED");
        }

        const result: FactoryResponse = await response.json();

        if (!result.ok || !Array.isArray(result.factories)) {
          throw new Error("INVALID_FACTORY_RESPONSE");
        }

        if (!controller.signal.aborted) {
          setFactories(result.factories);
        }
      } catch {
        if (!controller.signal.aborted) {
          setError("ไม่สามารถโหลดข้อมูลโรงงานได้ กรุณาลองใหม่อีกครั้ง");
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }

    void loadFactories();

    return () => controller.abort();
  }, [reloadKey]);

  async function handleCreateFactory(data: CreateFactoryData): Promise<void> {
    setSuccessMessage(null);

    const csrfToken = readCsrfToken();

    const response = await fetch("/api/platform-admin/factories", {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      headers: {
        "Content-Type": "application/json",
        "x-csrf-token": csrfToken,
      },
      body: JSON.stringify(data),
    }).catch(() => {
      throw new Error(
        "ไม่สามารถยืนยันผลการบันทึกได้ กรุณารีเฟรชรายการโรงงานก่อนลองใหม่",
      );
    });

    const result = await response.json().catch(() => null);

    if (response.status === 401) {
      throw new Error("Session หมดอายุ กรุณาเข้าสู่ระบบใหม่");
    }

    if (response.status === 403) {
      throw new Error("ไม่มีสิทธิ์ดำเนินการ หรือการยืนยันความปลอดภัยไม่ผ่าน");
    }

    if (response.status === 409) {
      throw new Error("รหัสโรงงานนี้มีอยู่ในระบบแล้ว");
    }

    if (
      response.status !== 201 ||
      result?.ok !== true ||
      !result?.factory ||
      typeof result?.jobId !== "string"
    ) {
      throw new Error(
        typeof result?.message === "string"
          ? result.message
          : "ไม่สามารถยืนยันผลการสร้างโรงงานได้ กรุณารีเฟรชรายการก่อนลองใหม่",
      );
    }

    setSearch("");
    setFilter("all");

    setSuccessMessage("ลงทะเบียนโรงงานสำเร็จ รอการจัดเตรียมระบบ");

    setReloadKey((previous) => previous + 1);
  }

  const activeCount = factories.filter((f) => f.status === "ACTIVE").length;

  const inactiveCount = factories.filter((f) => f.status === "INACTIVE").length;

  const filteredFactories = factories.filter((f) => {
    const matchesSearch = `${f.name} ${f.code} ${f.location ?? ""}`
      .toLowerCase()
      .includes(search.trim().toLowerCase());

    const matchesStatus = filter === "all" || f.status === filter;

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
      filter: "ACTIVE",
    },
    {
      label: "ปิดใช้งาน",
      count: inactiveCount,
      icon: PowerOff,
      color: "text-slate-600",
      background: "bg-slate-100",
      filter: "INACTIVE",
    },
  ];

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
            Super Admin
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

          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              disabled={loading}
              onClick={() => setReloadKey((previous) => previous + 1)}
            >
              <RefreshCw
                className={`size-4 ${loading ? "animate-spin" : ""}`}
              />
              รีเฟรช
            </Button>

            <Button
              disabled={loading || Boolean(error)}
              onClick={() => {
                setSuccessMessage(null);
                setCreateOpen(true);
              }}
              className="bg-[#142e49] text-white"
            >
              <Plus className="size-4" />
              สร้างโรงงาน
            </Button>
          </div>
        </div>

        {successMessage && (
          <div
            role="status"
            className="flex items-center gap-3 rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-700"
          >
            <CircleCheck className="size-5 shrink-0" />
            {successMessage}
          </div>
        )}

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
                      {loading || error ? "—" : item.count}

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
              {loading
                ? "กำลังโหลดข้อมูล..."
                : error
                  ? "ไม่สามารถแสดงจำนวนโรงงานได้"
                  : `แสดง ${filteredFactories.length} จาก ${factories.length} โรงงาน`}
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
                ["ACTIVE", "เปิดใช้งาน"],
                ["INACTIVE", "ปิดใช้งาน"],
                ["PROVISIONING", "กำลังเตรียมระบบ"],
                ["FAILED", "ไม่สำเร็จ"],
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

          {loading && (
            <div
              role="status"
              className="flex flex-col items-center justify-center gap-3 rounded-xl border py-20 text-muted-foreground"
            >
              <Loader2 className="size-8 animate-spin" />
              <p className="text-sm">กำลังโหลดข้อมูลโรงงาน...</p>
            </div>
          )}

          {!loading && error && (
            <div
              role="alert"
              className="flex flex-col items-center justify-center gap-4 rounded-xl border border-red-200 bg-red-50/50 py-16"
            >
              <AlertCircle className="size-8 text-red-600" />

              <p className="text-sm text-red-700">{error}</p>

              <Button
                variant="outline"
                onClick={() => setReloadKey((previous) => previous + 1)}
              >
                <RefreshCw className="size-4" />
                ลองใหม่
              </Button>
            </div>
          )}

          {!loading && !error && (
            <>
              <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
                {filteredFactories.map((factory) => {
                  const status = statusConfig[factory.status];

                  return (
                    <Card key={factory.id} className="shadow-sm">
                      <CardContent className="space-y-5 p-5">
                        <div className="flex items-center justify-between gap-2">
                          <div className="rounded-lg bg-muted p-3">
                            <Factory className="size-6" />
                          </div>

                          <Badge
                            variant="outline"
                            className={
                              status?.className ?? "bg-slate-100 text-slate-600"
                            }
                          >
                            {status?.label ?? "ไม่ทราบสถานะ"}
                          </Badge>
                        </div>

                        <div>
                          <h3 className="text-base font-semibold">
                            {factory.name}
                          </h3>

                          <p className="mt-1 text-sm text-muted-foreground">
                            {factory.code}
                          </p>

                          <div className="mt-3 flex items-center gap-2 text-sm text-muted-foreground">
                            <MapPin className="size-4" />

                            {factory.location || "ยังไม่ระบุสถานที่"}
                          </div>
                        </div>

                        <div className="space-y-4 border-t pt-4">
                          <div className="flex items-center justify-between gap-2 text-sm">
                            <span className="text-muted-foreground">
                              ทะเบียนโรงงาน
                            </span>

                            <span className="text-emerald-700">
                              ลงทะเบียนแล้ว
                            </span>
                          </div>

                          <div className="flex items-center justify-between gap-2 text-sm">
                            <span className="text-muted-foreground">
                              บริษัท
                            </span>

                            <span className="text-right">
                              {factory.company || "—"}
                            </span>
                          </div>

                          <div className="flex items-center justify-between gap-2 text-sm">
                            <span className="text-muted-foreground">
                              ผู้ดูแลโรงงาน
                            </span>

                            <span className="break-all text-right">
                              {factory.adminEmail || "—"}
                            </span>
                          </div>

                          <div className="flex items-center justify-between gap-2 text-sm">
                            <span className="text-muted-foreground">
                              การควบคุมการเข้าถึง
                            </span>

                            <span className="text-xs text-muted-foreground">
                              ยังไม่เปิดใช้งาน
                            </span>
                          </div>
                        </div>

                        <Button
                          variant="outline"
                          className="w-full"
                          disabled={changing || !["ACTIVE","INACTIVE"].includes(factory.status)}
                          onClick={() => void changeAvailability(factory)}
                        >
                          <Settings className="size-4" />
                          {factory.status==="ACTIVE"?"ระงับการใช้งาน":factory.status==="INACTIVE"?"เปิดใช้งานอีกครั้ง":"ยังไม่พร้อมใช้งาน"}
                        </Button>
                      </CardContent>
                    </Card>
                  );
                })}

                {filter === "all" && !search && (
                  <button
                    type="button"
                    onClick={() => {
                      setSuccessMessage(null);
                      setCreateOpen(true);
                    }}
                    className="flex min-h-72 flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed bg-muted/20 text-muted-foreground transition-colors hover:border-primary hover:bg-muted/40"
                  >
                    <Plus className="size-8" />

                    <span className="font-medium">เพิ่มโรงงานใหม่</span>

                    <span className="text-xs">
                      ลงทะเบียนโรงงานและสร้างงานเตรียมระบบ
                    </span>
                  </button>
                )}
              </div>

              {filteredFactories.length === 0 && (
                <div className="rounded-xl border border-dashed py-16 text-center text-sm text-muted-foreground">
                  {factories.length === 0
                    ? "ยังไม่มีโรงงานลงทะเบียนในระบบ"
                    : "ไม่พบโรงงานที่ตรงกับการค้นหา"}
                </div>
              )}
            </>
          )}
        </section>

        <footer className="border-t pt-4 text-xs text-muted-foreground">
          Factory Management Console ·{" "}
          {loading
            ? "กำลังโหลดข้อมูล"
            : error
              ? "ไม่สามารถโหลดข้อมูลได้"
              : "ข้อมูลจากทะเบียนโรงงานจริง"}{" "}
          · ระบบทะเบียนโรงงาน
        </footer>
      </main>

      <CreateFactoryDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        existingCodes={factories.map((f) => f.code)}
        onCreate={handleCreateFactory}
      />
    </div>
  );
}

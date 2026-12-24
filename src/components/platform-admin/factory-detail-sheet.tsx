
"use client";

import { useState } from "react";
import {
  Factory,
  ShieldCheck,
  Database,
  Save,
} from "lucide-react";

import { Button } from "@/src/components/ui/button";
import { Badge } from "@/src/components/ui/badge";
import { Input } from "@/src/components/ui/input";
import { Label } from "@/src/components/ui/label";

import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/src/components/ui/sheet";

import {
  Tabs,
  TabsList,
  TabsTrigger,
  TabsContent,
} from "@/src/components/ui/tabs";

export type FactoryDetailData = {
  id: string;
  name: string;
  code: string;
  location: string;
  active: boolean;
  company?: string;
  adminEmail?: string;
};

type Props = {
  factory: FactoryDetailData;
  onClose: () => void;
  onSave: (factory: FactoryDetailData) => void;
  onToggle: (factory: FactoryDetailData) => void;
};

export function FactoryDetailSheet({
  factory,
  onClose,
  onSave,
  onToggle,
}: Props) {
  const [form, setForm] = useState(factory);

  function updateField(
    field: "name" | "company" | "location",
    value: string
  ) {
    setForm((previous) => ({
      ...previous,
      [field]: value,
    }));
  }

  function handleSave() {
    if (!form.name.trim()) return;

    onSave({
      ...factory,
      name: form.name.trim(),
      company: form.company?.trim() || "",
      location: form.location.trim() || "ไม่ระบุ",
    });

    onClose();
  }

  return (
    <Sheet
      open={true}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <SheetContent
        side="right"
        className="w-full gap-0 sm:max-w-[600px]"
      >
        <SheetHeader className="border-b p-6 pr-12">
          <div className="flex items-center gap-4">
            <div className="rounded-xl bg-muted p-3">
              <Factory className="size-7" />
            </div>

            <div className="min-w-0 space-y-2">
              <SheetTitle className="break-words text-xl">
                {factory.name}
              </SheetTitle>

              <SheetDescription>
                {factory.code} · {factory.location}
              </SheetDescription>

              <Badge
                variant="outline"
                className={
                  factory.active
                    ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                    : "border-slate-200 bg-slate-100 text-slate-600"
                }
              >
                {factory.active
                  ? "เปิดใช้งาน"
                  : "ปิดใช้งาน"}
              </Badge>
            </div>
          </div>
        </SheetHeader>

        <Tabs
          defaultValue="general"
          className="flex min-h-0 flex-1 flex-col gap-0"
        >
          <div className="border-b px-4 py-3">
            <TabsList className="grid h-auto w-full grid-cols-3">
              <TabsTrigger value="general">
                ข้อมูลทั่วไป
              </TabsTrigger>

              <TabsTrigger value="admin">
                ผู้ดูแลโรงงาน
              </TabsTrigger>

              <TabsTrigger value="database">
                ระบบฐานข้อมูล
              </TabsTrigger>
            </TabsList>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto p-6">

            {/* แท็บข้อมูลทั่วไป */}
            <TabsContent
              value="general"
              className="mt-0 space-y-6"
            >
              <div>
                <h3 className="font-semibold">
                  ข้อมูลโรงงาน
                </h3>

                <p className="mt-1 text-sm text-muted-foreground">
                  จัดการข้อมูลพื้นฐานของโรงงาน
                </p>
              </div>

              <div className="space-y-2">
                <Label htmlFor="detail-name">
                  ชื่อโรงงาน *
                </Label>

                <Input
                  id="detail-name"
                  value={form.name}
                  onChange={(e) =>
                    updateField("name", e.target.value)
                  }
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="detail-code">
                  รหัสโรงงาน
                </Label>

                <Input
                  id="detail-code"
                  value={factory.code}
                  readOnly
                  className="bg-muted"
                />

                <p className="text-xs text-muted-foreground">
                  ไม่สามารถแก้ไขรหัสโรงงานจากหน้านี้
                </p>
              </div>

              <div className="space-y-2">
                <Label htmlFor="detail-company">
                  ชื่อบริษัท
                </Label>

                <Input
                  id="detail-company"
                  value={form.company || ""}
                  placeholder="ระบุชื่อบริษัท"
                  onChange={(e) =>
                    updateField("company", e.target.value)
                  }
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="detail-location">
                  สถานที่ตั้งโรงงาน
                </Label>

                <Input
                  id="detail-location"
                  value={form.location}
                  onChange={(e) =>
                    updateField("location", e.target.value)
                  }
                />
              </div>

              <div className="space-y-4 border-t pt-6">
                <h3 className="font-semibold">
                  การเข้าถึงโรงงาน
                </h3>

                <div className="flex items-center justify-between gap-4 rounded-lg border p-4">
                  <div className="space-y-1">
                    <p className="text-sm font-medium">
                      {factory.active
                        ? "เปิดใช้งานโรงงาน"
                        : "ปิดใช้งานโรงงาน"}
                    </p>

                    <p className="text-xs leading-relaxed text-muted-foreground">
                      ควบคุมการเข้าถึงของผู้ใช้งาน
                      โดยไม่ลบข้อมูลเดิม
                    </p>
                  </div>

                  <button
                    type="button"
                    role="switch"
                    aria-label="การเข้าถึงโรงงาน"
                    aria-checked={factory.active}
                    onClick={() => onToggle(factory)}
                    className={`relative h-6 w-11 shrink-0 rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-ring ${
                      factory.active
                        ? "bg-emerald-600"
                        : "bg-slate-400"
                    }`}
                  >
                    <span
                      className={`absolute left-0.5 top-0.5 size-5 rounded-full bg-white shadow transition-transform ${
                        factory.active
                          ? "translate-x-5"
                          : "translate-x-0"
                      }`}
                    />
                  </button>
                </div>
              </div>

              <Button
                className="w-full"
                disabled={!form.name.trim()}
                onClick={handleSave}
              >
                <Save className="size-4" />
                บันทึกการเปลี่ยนแปลง
              </Button>
            </TabsContent>

            {/* แท็บผู้ดูแลโรงงาน */}
            <TabsContent
              value="admin"
              className="mt-0 space-y-5"
            >
              <div>
                <h3 className="font-semibold">
                  ผู้ดูแลโรงงาน
                </h3>

                <p className="mt-1 text-sm text-muted-foreground">
                  ข้อมูลผู้รับผิดชอบโรงงาน
                </p>
              </div>

              <div className="flex items-center gap-4 rounded-xl border p-4">
                <div className="rounded-lg bg-muted p-3">
                  <ShieldCheck className="size-6" />
                </div>

                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold">
                    Factory Admin
                  </p>

                  <p className="mt-1 break-all text-sm text-muted-foreground">
                    {factory.adminEmail ||
                      "ยังไม่มีข้อมูลผู้ดูแล"}
                  </p>
                </div>
              </div>

              <div className="rounded-lg border bg-muted/30 p-4">
                <p className="text-sm font-medium">
                  ขอบเขตสิทธิ์ผู้ดูแล
                </p>

                <ul className="mt-3 list-disc space-y-2 pl-5 text-sm text-muted-foreground">
                  <li>จัดการผู้ใช้งานภายในโรงงาน</li>
                  <li>กำหนดสิทธิ์และบทบาท</li>
                  <li>ตั้งค่าข้อมูลโรงงาน</li>
                  <li>จัดการโมดูลที่ได้รับอนุญาต</li>
                </ul>
              </div>

              <p className="text-xs text-muted-foreground">
                ข้อมูลจำลอง ยังไม่ได้ตรวจสอบบัญชีผู้ใช้จริง
              </p>
            </TabsContent>

            {/* แท็บระบบฐานข้อมูล */}
            <TabsContent
              value="database"
              className="mt-0 space-y-5"
            >
              <div>
                <h3 className="font-semibold">
                  สถานะระบบและฐานข้อมูล
                </h3>

                <p className="mt-1 text-sm text-muted-foreground">
                  ตรวจสอบความพร้อมของระบบโรงงาน
                </p>
              </div>

              <div className="divide-y rounded-xl border">
                {[
                  "ฐานข้อมูลโรงงาน",
                  "ตารางและข้อมูลพื้นฐาน",
                  "สิทธิ์การเข้าถึงฐานข้อมูล",
                  "พื้นที่จัดเก็บรูปภาพ",
                  "การเชื่อมต่อ Sales Hub",
                ].map((item) => (
                  <div
                    key={item}
                    className="flex items-center justify-between gap-3 p-4"
                  >
                    <div className="flex items-center gap-3">
                      <Database className="size-4 shrink-0 text-muted-foreground" />

                      <span className="text-sm">
                        {item}
                      </span>
                    </div>

                    <Badge
                      variant="outline"
                      className="shrink-0"
                    >
                      ยังไม่ตรวจสอบ
                    </Badge>
                  </div>
                ))}
              </div>

              <div className="rounded-lg border bg-muted/30 p-4">
                <p className="text-sm font-medium">
                  สถานะการเชื่อมต่อ
                </p>

                <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                  ขณะนี้ยังเป็น UI Preview
                  ระบบยังไม่ได้เชื่อมต่อฐานข้อมูล
                  หรือบริการของโรงงานจริง
                </p>
              </div>
            </TabsContent>
          </div>
        </Tabs>

        <div className="border-t p-4 text-center text-xs text-muted-foreground">
          Factory Management · UI Preview
        </div>
      </SheetContent>
    </Sheet>
  );
}

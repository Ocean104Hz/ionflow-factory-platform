"use client";

import { useState } from "react";
import { ArrowLeft, ArrowRight, Check, Database, Loader2 } from "lucide-react";

import { Button } from "@/src/components/ui/button";
import { Input } from "@/src/components/ui/input";
import { Label } from "@/src/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/src/components/ui/dialog";

export type CreateFactoryData = {
  name: string;
  code: string;
  company: string;
  location: string;
  adminEmail: string;
};

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  existingCodes: string[];
  onCreate: (data: CreateFactoryData) => Promise<void>;
};

const emptyForm: CreateFactoryData = {
  name: "",
  code: "",
  company: "",
  location: "",
  adminEmail: "",
};

const steps = ["ข้อมูลโรงงาน", "กำหนดผู้ดูแล", "ตรวจสอบข้อมูล"];

export function CreateFactoryDialog({
  open,
  onOpenChange,
  existingCodes,
  onCreate,
}: Props) {
  const [step, setStep] = useState(1);
  const [form, setForm] = useState<CreateFactoryData>(emptyForm);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function updateField(field: keyof CreateFactoryData, value: string) {
    setForm((previous) => ({
      ...previous,
      [field]: value,
    }));
  }

  const duplicateCode = existingCodes.some(
    (code) => code.toUpperCase() === form.code.trim().toUpperCase(),
  );

  const validCode = /^[A-Z0-9][A-Z0-9-]{1,29}$/.test(form.code.trim());

  const validFactory =
    form.name.trim().length > 0 && validCode && !duplicateCode;

  const validEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.adminEmail.trim());

  function handleOpenChange(nextOpen: boolean) {
    if (isSubmitting) return;

    if (!nextOpen) {
      setStep(1);
      setForm(emptyForm);
      setError(null);
    }

    onOpenChange(nextOpen);
  }

  async function handleCreate() {
    if (!validFactory || !validEmail || isSubmitting) {
      return;
    }

    setIsSubmitting(true);
    setError(null);

    try {
      await onCreate({
        name: form.name.trim(),
        code: form.code.trim().toUpperCase(),
        company: form.company.trim(),
        location: form.location.trim(),
        adminEmail: form.adminEmail.trim().toLowerCase(),
      });

      setStep(1);
      setForm(emptyForm);
      setError(null);

      onOpenChange(false);
    } catch (error: unknown) {
      setError(
        error instanceof Error
          ? error.message
          : "ไม่สามารถสร้างโรงงานได้ กรุณาลองใหม่",
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-[640px]">
        <DialogHeader>
          <DialogTitle className="text-xl">สร้างโรงงานใหม่</DialogTitle>
          <DialogDescription>กำหนดข้อมูลโรงงานและผู้ดูแลระบบ</DialogDescription>
        </DialogHeader>

        {/* แถบแสดงขั้นตอน */}
        <div className="grid grid-cols-3 gap-3 border-b pb-5">
          {steps.map((label, index) => (
            <div key={label} className="space-y-2">
              <div
                className={`h-1 rounded-full ${
                  step >= index + 1 ? "bg-primary" : "bg-muted"
                }`}
              />

              <div
                className={`flex items-center gap-2 text-xs ${
                  step >= index + 1
                    ? "font-medium text-foreground"
                    : "text-muted-foreground"
                }`}
              >
                {step > index + 1 ? (
                  <Check className="size-4 text-emerald-600" />
                ) : (
                  <span>{index + 1}.</span>
                )}

                {label}
              </div>
            </div>
          ))}
        </div>

        {/* ขั้นตอนที่ 1 */}
        {step === 1 && (
          <div className="space-y-5 py-2">
            <div className="space-y-2">
              <Label htmlFor="factory-name">ชื่อโรงงาน *</Label>
              <Input
                id="factory-name"
                placeholder="ระบุชื่อโรงงาน"
                value={form.name}
                onChange={(e) => updateField("name", e.target.value)}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="factory-code">รหัสโรงงาน *</Label>
              <Input
                id="factory-code"
                placeholder="เช่น FAC-004"
                maxLength={30}
                value={form.code}
                onChange={(e) =>
                  updateField("code", e.target.value.toUpperCase())
                }
              />

              {duplicateCode ? (
                <p className="text-xs text-destructive">
                  รหัสโรงงานนี้มีอยู่แล้ว
                </p>
              ) : (
                <p className="text-xs text-muted-foreground">
                  ใช้ตัวอักษรภาษาอังกฤษ ตัวเลข และขีดกลาง ความยาว 2-30 ตัวอักษร
                </p>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="factory-company">ชื่อบริษัท</Label>
              <Input
                id="factory-company"
                placeholder="ระบุชื่อบริษัท"
                value={form.company}
                onChange={(e) => updateField("company", e.target.value)}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="factory-location">สถานที่ตั้งโรงงาน</Label>
              <Input
                id="factory-location"
                placeholder="จังหวัด / ที่อยู่"
                value={form.location}
                onChange={(e) => updateField("location", e.target.value)}
              />
            </div>

            <div className="flex gap-3 rounded-lg border bg-muted/40 p-4">
              <Database className="mt-1 size-5 shrink-0 text-primary" />

              <div className="space-y-1">
                <p className="text-sm font-medium">
                  จัดเตรียมฐานข้อมูลอัตโนมัติ
                </p>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  ระบบจริงจะจัดเตรียมพื้นที่จัดเก็บข้อมูล
                  และสิทธิ์ของโรงงานแยกจากโรงงานอื่น
                </p>
              </div>
            </div>
          </div>
        )}

        {/* ขั้นตอนที่ 2 */}
        {step === 2 && (
          <div className="space-y-5 py-2">
            <div>
              <h3 className="font-semibold">ผู้ดูแลโรงงาน</h3>
              <p className="mt-1 text-sm text-muted-foreground">
                ใช้อีเมลที่ยืนยันแล้วของบัญชี Firebase ที่เปิดใช้งานอยู่
              </p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="factory-admin-email">อีเมลผู้ดูแลโรงงาน *</Label>
              <Input
                id="factory-admin-email"
                type="email"
                placeholder="admin@example.com"
                value={form.adminEmail}
                onChange={(e) => updateField("adminEmail", e.target.value)}
              />
            </div>

            <div className="rounded-lg border p-4">
              <p className="text-sm font-medium">สิทธิ์ Factory Admin</p>
              <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                จัดการผู้ใช้งาน ตั้งค่าโรงงาน และกำหนดสิทธิ์ ภายในโรงงานของตนเอง
              </p>
            </div>
          </div>
        )}

        {/* ขั้นตอนที่ 3 */}
        {step === 3 && (
          <div className="space-y-5 py-2">
            <div className="divide-y rounded-lg border">
              {[
                ["ชื่อโรงงาน", form.name],
                ["รหัสโรงงาน", form.code],
                ["ชื่อบริษัท", form.company || "-"],
                ["สถานที่ตั้ง", form.location || "-"],
                ["ผู้ดูแลโรงงาน", form.adminEmail],
              ].map(([label, value]) => (
                <div
                  key={label}
                  className="grid grid-cols-[120px_minmax(0,1fr)] gap-3 p-3 text-sm"
                >
                  <span className="text-muted-foreground">{label}</span>
                  <span className="break-words font-medium">{value}</span>
                </div>
              ))}
            </div>

            <div className="space-y-3 rounded-lg border bg-muted/30 p-4">
              <p className="text-sm font-semibold">
                ขั้นตอนการจัดเตรียมโรงงาน
              </p>

              {[
                "สร้างพื้นที่ฐานข้อมูลของโรงงาน",
                "สร้างตารางและข้อมูลพื้นฐาน",
                "กำหนดสิทธิ์การเข้าถึงฐานข้อมูล",
                "กำหนดผู้ดูแลโรงงาน",
                "ตรวจสอบความพร้อมก่อนเปิดใช้งาน",
              ].map((item) => (
                <div key={item} className="flex items-center gap-2 text-sm">
                  <Database className="size-4 shrink-0 text-muted-foreground" />
                  {item}
                </div>
              ))}
            </div>

            <p className="text-xs text-muted-foreground">
              ระบบจะบันทึกทะเบียนโรงงานและสร้างงานเตรียมระบบ
              โรงงานจะยังไม่สามารถเปิดใช้งานได้
              จนกว่าการจัดเตรียมระบบจะเสร็จสมบูรณ์
            </p>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700"
          >
            {error}
          </div>
        )}

        <DialogFooter className="border-t pt-4">
          {step === 1 ? (
            <Button
              variant="outline"
              disabled={isSubmitting}
              onClick={() => handleOpenChange(false)}
            >
              ยกเลิก
            </Button>
          ) : (
            <Button
              variant="outline"
              disabled={isSubmitting}
              onClick={() => {
                setError(null);
                setStep(step - 1);
              }}
            >
              <ArrowLeft className="size-4" />
              ย้อนกลับ
            </Button>
          )}

          {step < 3 ? (
            <Button
              disabled={
                isSubmitting || (step === 1 ? !validFactory : !validEmail)
              }
              onClick={() => {
                setError(null);
                setStep(step + 1);
              }}
            >
              ถัดไป
              <ArrowRight className="size-4" />
            </Button>
          ) : (
            <Button
              disabled={!validFactory || !validEmail || isSubmitting}
              onClick={handleCreate}
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  กำลังบันทึก...
                </>
              ) : (
                <>
                  <Check className="size-4" />
                  สร้างโรงงาน
                </>
              )}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

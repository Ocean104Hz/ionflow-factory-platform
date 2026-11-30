
"use client";

import Image from "next/image";
import { Separator } from "../ui/separator";
import { Card, CardContent } from "../ui/card";
import { Badge } from "../ui/badge";
import { useEffect, useId, useState } from "react";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import {
  defaultBranding,
  isLogoDataUrl,
  logoFileLimit,
  type FactoryBranding,
} from "@/src/lib/branding";
import { useBranding } from "./branding-provider";

export function BrandingEditor({
  onDirtyChange,
}: {
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const { loading, error } = useBranding();

  if (loading || error) {
    return (
      <p role={error ? "alert" : "status"}>
        {error || "กำลังโหลดหน้าตาโรงงาน…"}
      </p>
    );
  }

  return <BrandingForm onDirtyChange={onDirtyChange} />;
}

function BrandingForm({
  onDirtyChange,
}: {
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const { branding, updateBranding } = useBranding();

  const [draft, setDraft] = useState<FactoryBranding>(branding);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const normalizedDraft = JSON.stringify({
    ...draft,
    factoryName: draft.factoryName.trim(),
    shortName: draft.shortName.trim(),
    primaryColor: draft.primaryColor.toLowerCase(),
  });

  useEffect(() => {
    onDirtyChange?.(
      busy || normalizedDraft !== JSON.stringify(branding),
    );
  }, [busy, normalizedDraft, branding, onDirtyChange]);

  const id = useId();

  async function saveBranding(
    value: FactoryBranding,
    message: string,
  ) {
    setBusy(true);

    try {
      await updateBranding(value);
      setDraft(value);
      setMessage(message);
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "บันทึกไม่สำเร็จ",
      );
    } finally {
      setBusy(false);
    }
  }

  async function loadLogo(
    file: File | undefined,
    key: "logoDataUrl" | "loginImageDataUrl" = "logoDataUrl",
  ) {
    if (!file) return;

    if (
      !["image/png", "image/jpeg", "image/webp"].includes(file.type) ||
      file.size > logoFileLimit
    ) {
      setMessage("ใช้ PNG, JPEG หรือ WebP ไม่เกิน 512 KB เท่านั้น");
      return;
    }

    setBusy(true);
    setMessage("");

    try {
      const result = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();

        reader.onerror = () => reject(new Error("อ่านไฟล์ไม่ได้"));

        reader.onload = () =>
          typeof reader.result === "string"
            ? resolve(reader.result)
            : reject(new Error("อ่านไฟล์ไม่ได้"));

        reader.readAsDataURL(file);
      });

      if (!isLogoDataUrl(result)) {
        throw new Error("ไฟล์โลโก้ไม่ถูกต้อง");
      }

      await new Promise<void>((resolve, reject) => {
        const image = new window.Image();

        image.onload = () =>
          image.naturalWidth > 0 && image.naturalHeight > 0
            ? resolve()
            : reject(new Error("รูปภาพไม่ถูกต้อง"));

        image.onerror = () =>
          reject(new Error("ไฟล์นี้ไม่ใช่รูปภาพที่รองรับ"));

        image.src = result;
      });

      setDraft((previous) => ({
        ...previous,
        [key]: result,
      }));
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "ไม่สามารถอ่านโลโก้ได้",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="factory-itech-theme max-w-3xl space-y-4"
      onSubmit={(e) => {
        e.preventDefault();

        if (
          !draft.factoryName.trim() ||
          !draft.shortName.trim() ||
          !/^#[0-9a-f]{6}$/i.test(draft.primaryColor)
        ) {
          setMessage("กรุณาระบุชื่อ ชื่อย่อ และสี #RRGGBB ที่ถูกต้อง");
          return;
        }

        void saveBranding(draft, "บันทึกหน้าตาโรงงานแล้ว");
      }}
    >
      {/* ข้อมูลแบรนด์ */}
      <h3 className="text-sm font-semibold">
        ข้อมูลแบรนด์
      </h3>

      <div className="space-y-2">
        <Label htmlFor={`${id}-name`}>
          ชื่อโรงงาน
        </Label>

        <Input
          id={`${id}-name`}
          required
          maxLength={80}
          value={draft.factoryName}
          onChange={(e) =>
            setDraft({
              ...draft,
              factoryName: e.target.value,
            })
          }
        />
      </div>

      <div className="space-y-2">
        <Label htmlFor={`${id}-short`}>
          ชื่อย่อ
        </Label>

        <Input
          id={`${id}-short`}
          required
          maxLength={12}
          value={draft.shortName}
          onChange={(e) =>
            setDraft({
              ...draft,
              shortName: e.target.value,
            })
          }
        />
      </div>

      {/* โลโก้โรงงาน */}
      <div className="space-y-2">
        <Label htmlFor={`${id}-logo`}>
          โลโก้โรงงาน
        </Label>

        <Input
          key={draft.logoDataUrl ? "logo" : "empty"}
          id={`${id}-logo`}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          disabled={busy}
          onChange={(e) => {
            void loadLogo(e.target.files?.[0]);
          }}
        />

        <p className="text-xs text-muted-foreground">
          PNG / JPEG / WebP · สูงสุด 512 KB · ไม่รองรับ SVG
        </p>

        {draft.logoDataUrl && (
          <div className="flex items-center gap-3">
            <Image
              src={draft.logoDataUrl}
              alt="ตัวอย่างโลโก้"
              width={64}
              height={64}
              unoptimized
              className="size-16 rounded-lg border object-contain p-1"
            />

            <Button
              type="button"
              variant="outline"
              className="factory-itech-button-outline"
              disabled={busy}
              onClick={() =>
                setDraft({
                  ...draft,
                  logoDataUrl: null,
                })
              }
            >
              ลบโลโก้
            </Button>
          </div>
        )}
      </div>

      <Separator />

      {/* ภาพประกอบหน้า Login */}
      <h3 className="text-sm font-semibold">
        ภาพประกอบหน้า Login
      </h3>

      <div className="grid min-w-0 gap-2">
        <Label htmlFor={`${id}-login-image`}>
          ภาพประกอบโรงงาน
        </Label>

        <Input
          id={`${id}-login-image`}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          disabled={busy}
          key={draft.loginImageDataUrl ? "image" : "empty"}
          onChange={(e) => {
            void loadLogo(
              e.target.files?.[0],
              "loginImageDataUrl",
            );
          }}
        />

        <p className="text-xs text-muted-foreground">
          PNG / JPEG / WebP · สูงสุด 512 KB · แสดงเป็นพื้นหลังจางบนหน้า Login จอ
          desktop
        </p>

        {draft.loginImageDataUrl && (
          <>
            <Image
              src={draft.loginImageDataUrl}
              alt="ตัวอย่างภาพประกอบหน้า Login"
              width={640}
              height={240}
              unoptimized
              className="h-40 w-full rounded-lg border object-cover"
            />

            <Button
              type="button"
              variant="outline"
              className="factory-itech-button-outline"
              disabled={busy}
              onClick={() =>
                setDraft({
                  ...draft,
                  loginImageDataUrl: null,
                })
              }
            >
              ลบภาพประกอบ
            </Button>
          </>
        )}
      </div>

      <Separator />

      {/* ตัวอย่างแบรนด์ */}
      <h3 className="text-sm font-semibold">
        ตัวอย่าง
      </h3>

      <div className="factory-itech-theme">
        <Card className="py-4 shadow-none">
          <CardContent className="flex items-center justify-between gap-3 px-4">
            <p className="text-sm font-medium">
              {draft.factoryName || defaultBranding.factoryName}
            </p>

            <Badge className="bg-primary text-primary-foreground">
              ธีมตัวอย่าง
            </Badge>
          </CardContent>
        </Card>
      </div>

      <p className="text-xs text-muted-foreground">
        เก็บเฉพาะชื่อ โลโก้ สี และภาพประกอบในเบราว์เซอร์ ·
        ไม่เก็บรหัสผ่านหรือข้อมูลบัญชี
      </p>

      {message && (
        <p role="status" className="text-sm">
          {message}
        </p>
      )}

      {/* ปุ่มจัดการ */}
      <div className="flex flex-wrap justify-end gap-2 border-t pt-4">
        <Button
          type="button"
          variant="ghost"
          disabled={busy}
          onClick={() =>
            void saveBranding(
              {
                ...defaultBranding,
                primaryColor: branding.primaryColor,
              },
              "คืนค่าเริ่มต้นแล้ว",
            )
          }
        >
          คืนค่าเริ่มต้น
        </Button>

        <Button
          type="button"
          variant="outline"
          className="factory-itech-button-outline"
          disabled={busy}
          onClick={() => {
            setDraft(branding);
            setMessage("");
          }}
        >
          ยกเลิกการแก้ไข
        </Button>

        <Button
          type="submit"
          className="factory-itech-button-primary"
          disabled={busy}
        >
          {busy ? "กำลังอ่านโลโก้…" : "บันทึกการปรับแต่ง"}
        </Button>
      </div>
    </form>
  );
}

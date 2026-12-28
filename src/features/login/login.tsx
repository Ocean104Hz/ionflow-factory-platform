"use client";

import Image from "next/image";
import { useId, useState } from "react";
import {
  ArrowUpRight,
  Eye,
  EyeOff,
  Mail,
  LockKeyhole,
  ShieldCheck,
  FileCheck2,
  BarChart3,
  PackageCheck,
  Sparkles,
  Leaf,
} from "lucide-react";

import { Card } from "@/src/components/ui/card";
import { Button } from "@/src/components/ui/button";
import { Input } from "@/src/components/ui/input";
import { Label } from "@/src/components/ui/label";
import { Checkbox } from "@/src/components/ui/checkbox";

import { FactoryLogo } from "@/src/components/factory/factory-logo";
import { useBranding } from "@/src/components/factory/branding-provider";

import {
  getApp,
  getApps,
  initializeApp,
  type FirebaseOptions,
} from "firebase/app";

import {
  inMemoryPersistence,
  getAuth,
  setPersistence,
  signInWithEmailAndPassword,
  signOut,
} from "firebase/auth";

const workflowRows = [
  ["PR-2608-041", "อนุมัติแล้ว", "bg-primary/10 text-primary"],
  ["PO-2608-018", "กำลังผลิต", "bg-primary/10 text-primary"],
  ["QC-2608-009", "รอตรวจ", "bg-amber-100 text-amber-800"],
] as const;

const workspaceFeatures = [
  { icon: Sparkles, label: "ทำงานคล่องตัว" },
  { icon: ShieldCheck, label: "ข้อมูลปลอดภัย" },
  { icon: Leaf, label: "เติบโตอย่างยั่งยืน" },
];

export function Login({
  firebaseConfig,
  mode = "factory",
}: {
  firebaseConfig: FirebaseOptions;
  mode?: "factory" | "platform";
}) {
  const isPlatform = mode === "platform";

  const loginEndpoint = isPlatform
    ? "/api/platform-admin/auth/login"
    : "/api/auth/login";

  const redirectPath = isPlatform ? "/admin/factories" : "/dashboard";
  const { branding } = useBranding();
  const id = useId();

  const [showPassword, setShowPassword] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  return (
    <main className="relative isolate min-h-dvh overflow-x-hidden bg-[#eff1f4] font-sans text-slate-800 [--primary:#173b63] [--primary-foreground:#ffffff] [--ring:#173b63]">
      {/* Background decoration */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -left-40 top-0 size-136 rounded-full bg-primary/25 blur-3xl"
      />

      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-28 bottom-0 size-120 rounded-full bg-primary/20 blur-3xl"
      />

      <div className="relative mx-auto grid min-h-dvh max-w-[1600px] lg:grid-cols-[1.08fr_0.92fr] [@media(max-height:780px)]:min-h-200">
        {/* Left showcase */}
        <section className="relative hidden min-h-dvh flex-col overflow-hidden px-12 py-8 lg:flex xl:px-20 xl:py-10 [@media(max-height:780px)]:min-h-200">
          {branding.loginImageDataUrl && (
            <Image
              src={branding.loginImageDataUrl}
              alt=""
              fill
              unoptimized
              className="pointer-events-none object-cover opacity-10"
            />
          )}

          <div
            aria-hidden="true"
            className="absolute inset-y-0 right-0 w-px bg-linear-to-b from-transparent via-primary/55 to-transparent"
          />

          {/* Factory branding */}
          <div className="relative flex h-22.5 w-90 max-w-full items-center xl:h-25-[400px]">
            {branding.logoDataUrl ? (
              <Image
                src={branding.logoDataUrl}
                alt={`${branding.factoryName} logo`}
                fill
                unoptimized
                priority
                className="object-contain"
              />
            ) : (
              <FactoryLogo />
            )}
          </div>

          {/* Introduction */}
          <div className="relative mt-9 max-w-2xl xl:mt-11">
            <div className="mb-5 flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.22em] text-primary">
              <span className="h-px w-8 bg-primary" />
              Smart operations workspace
            </div>

            <h2 className="max-w-xl text-4xl font-semibold leading-[1.14] tracking-[-0.035em] text-primary xl:text-5xl">
              ทุกกระบวนการทำงาน
              <span className="block text-primary">เชื่อมต่อในที่เดียว</span>
            </h2>

            <p className="mt-5 max-w-lg text-base leading-7 text-slate-500">
              จัดการเอกสารการผลิต คลังสินค้า และการตรวจสอบคุณภาพอย่างเป็นระบบ
              เพื่อให้ทุกทีมเห็นข้อมูลล่าสุดและเดินงานต่อได้ทันที
            </p>
          </div>

          {/* Workspace illustration */}
          <div className="relative mt-6 min-h-75 flex-1">
            <div
              aria-hidden="true"
              className="absolute left-[8%] top-[calc(36%+12px)] h-px w-[76%] rotate-[-8deg] bg-linear-to-r from-transparent via-primary to-transparent"
            />

            {/* Document flow card */}
            <div className="absolute left-[10%] top-[calc(8%+12px)] w-[43%] -rotate-2 rounded-2xl border border-white/80 bg-white/80 p-5 shadow-[0_24px_60px_-30px_rgba(30,56,104,0.38)] backdrop-blur-md motion-reduce:rotate-0">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-slate-400">
                    Document flow
                  </p>

                  <p className="mt-1 text-sm font-semibold text-primary">
                    รายการล่าสุด
                  </p>
                </div>

                <div className="rounded-xl bg-primary/5 p-2 text-primary">
                  <FileCheck2 size={19} aria-hidden="true" />
                </div>
              </div>

              <div className="mt-4 space-y-2.5">
                {workflowRows.map(([label, status, color]) => (
                  <div
                    key={label}
                    className="flex items-center justify-between rounded-lg bg-slate-50/80 px-3 py-2 text-[11px]"
                  >
                    <span className="font-medium text-slate-600">{label}</span>

                    <span
                      className={`rounded-full px-2 py-1 font-semibold ${color}`}
                    >
                      {status}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* Production overview card */}
            <div className="absolute right-[4%] top-[calc(2%+12px)] w-[37%] rotate-3 rounded-2xl border border-white/80 bg-white/85 p-5 shadow-[0_24px_60px_-30px_rgba(30,56,104,0.38)] backdrop-blur-md motion-reduce:rotate-0">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-slate-400">
                    This month
                  </p>

                  <p className="mt-2 text-3xl font-semibold tracking-tight text-primary">
                    96.8%
                  </p>

                  <p className="mt-1 text-xs text-slate-400">
                    เอกสารเสร็จตามกำหนด
                  </p>
                </div>

                <BarChart3
                  className="shrink-0 text-primary"
                  size={22}
                  aria-hidden="true"
                />
              </div>

              <div
                className="mt-5 flex h-14 items-end gap-2"
                aria-hidden="true"
              >
                {[35, 58, 48, 72, 63, 88, 78, 100].map((height, index) => (
                  <span
                    key={index}
                    className="flex-1 rounded-t bg-primary"
                    style={{
                      height: `${height}%`,
                    }}
                  />
                ))}
              </div>
            </div>

            {/* Factory workspace card */}
            <div className="absolute bottom-[4%] left-[28%] w-[50%] rounded-2xl border border-primary/20 bg-white/90 p-5 shadow-[0_26px_70px_-36px_rgba(30,56,104,0.5)] backdrop-blur-md">
              <div className="flex items-center gap-4">
                <div className="grid size-12 shrink-0 place-items-center rounded-2xl bg-primary text-primary-foreground shadow-lg shadow-primary/15">
                  <PackageCheck size={24} aria-hidden="true" />
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-primary">
                      Production readiness
                    </p>
                    <span
                      className="text-xs font-bold text-primary"
                      title="ตัวอย่าง"
                    >
                      82%
                    </span>
                  </div>
                  <div
                    className="mt-3 h-2 overflow-hidden rounded-full bg-primary/5"
                    aria-label="ตัวอย่างความพร้อมในการผลิต 82%"
                  >
                    <div className="h-full w-[82%] rounded-full bg-primary" />
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Workspace features */}
          <div className="relative mt-5 grid grid-cols-3 gap-5 border-t border-primary/20 pt-5 text-xs text-slate-500">
            {workspaceFeatures.map(({ icon: Icon, label }) => (
              <div key={label} className="flex items-center gap-2.5">
                <Icon
                  className="size-4.5 shrink-0 text-primary"
                  aria-hidden="true"
                />

                <span>{label}</span>
              </div>
            ))}
          </div>
        </section>

        {/* Right login panel */}
        <section className="flex min-h-dvh min-w-0 items-center justify-center px-5 py-6 sm:px-10 lg:px-14 xl:px-20 [@media(max-height:780px)]:min-h-200">
          <Card className="w-full max-w-130 gap-0 rounded-4xl border border-white/90 bg-white/92 px-6 py-7 shadow-[0_32px_90px_-42px_rgba(30,56,104,0.42)] backdrop-blur-xl sm:px-10 sm:py-8 xl:px-12">
            {/* Mobile branding */}
            <div className="mb-8 flex justify-center lg:hidden">
              <FactoryLogo />
            </div>

            {/* Login heading */}
            <div className="text-center">
              <div className="mx-auto grid size-16 place-items-center rounded-2xl bg-primary/5 text-primary ring-8 ring-primary/5">
                <ShieldCheck size={30} strokeWidth={1.8} aria-hidden="true" />
              </div>

              <h1 className="mt-5 text-3xl font-semibold tracking-tight text-primary">
                {isPlatform ? "เข้าสู่ระบบผู้ดูแล" : "เข้าสู่ระบบ"}
              </h1>

              <p className="mt-2 text-sm text-slate-500">
                {isPlatform
                  ? "เข้าสู่ระบบจัดการโรงงานส่วนกลาง"
                  : "กรอกข้อมูลบัญชีเพื่อเข้าสู่ IonFlow"}
              </p>

              <div className="mx-auto mt-5 h-1 w-10 rounded-full bg-primary" />
            </div>

            {/* Login form */}
            <form
              className="mt-7 space-y-4"
              onSubmit={async (event) => {
                event.preventDefault();

                const form = event.currentTarget;
                const values = new FormData(form);
                const factoryCode = isPlatform
                  ? undefined
                  : String(values.get("factoryCode") ?? "").trim() || undefined;

                let firebaseAuth: ReturnType<typeof getAuth> | null = null;

                setPending(true);
                setError("");

                try {
                  if (!firebaseConfig.apiKey || !firebaseConfig.projectId) {
                    throw new Error(
                      "ยังไม่ได้ตั้งค่า Identity Platform สำหรับโปรเจกต์นี้",
                    );
                  }

                  const firebaseApp = getApps().length
                    ? getApp()
                    : initializeApp(firebaseConfig);

                  const auth = getAuth(firebaseApp);
                  firebaseAuth = auth;

                  await setPersistence(auth, inMemoryPersistence);

                  const email = String(values.get("email") ?? "").trim();

                  const password = String(values.get("password") ?? "");

                  const credential = await signInWithEmailAndPassword(
                    auth,
                    email,
                    password,
                  );

                  const idToken = await credential.user.getIdToken(true);

                  const csrfResponse = await fetch("/api/auth/csrf", {
                    credentials: "same-origin",
                    cache: "no-store",
                  });

                  const csrf = await csrfResponse.json().catch(() => null);

                  if (!csrfResponse.ok || !csrf?.csrfToken) {
                    throw new Error("ไม่สามารถเริ่ม Session ที่ปลอดภัยได้");
                  }

                  const response = await fetch(loginEndpoint, {
                    method: "POST",
                    credentials: "same-origin",
                    headers: {
                      "Content-Type": "application/json",
                      "x-csrf-token": csrf.csrfToken,
                    },
                    body: JSON.stringify({
                      idToken,
                      factoryCode,
                      remember: !isPlatform && values.get("remember") === "on",
                    }),
                  });

                  const result = await response.json().catch(() => null);

                  if (!response.ok || !result?.ok || (factoryCode && !result.factory?.id)) {
                    throw new Error(
                      result?.message ?? "เข้าสู่ระบบไม่สำเร็จ กรุณาลองใหม่",
                    );
                  }

                  form.reset();
                  setShowPassword(false);

                  // Reset cached layouts and branding when changing sessions.
                  window.location.replace(
                    factoryCode
                      ? `/factories/${encodeURIComponent(result.factory.id)}/dashboard`
                      : redirectPath,
                  );
                } catch (reason) {
                  setError(
                    reason instanceof Error
                      ? reason.message
                      : "เข้าสู่ระบบไม่สำเร็จ กรุณาลองใหม่",
                  );

                  const password = form.elements.namedItem("password");

                  if (password instanceof HTMLInputElement) {
                    password.value = "";
                    password.focus();
                  }
                } finally {
                  if (firebaseAuth) {
                    await signOut(firebaseAuth).catch(() => undefined);
                  }

                  setPending(false);
                }
              }}
            >
              {!isPlatform && (
                <div className="space-y-2">
                  <Label htmlFor={`${id}-factory`} className="text-sm font-semibold text-primary">
                    รหัสโรงงาน
                  </Label>
                  <Input id={`${id}-factory`} name="factoryCode" autoComplete="off"
                    maxLength={30} placeholder="เว้นว่างสำหรับโรงงานเดิม"
                    className="h-13 rounded-xl border-slate-200 bg-white px-4 text-sm" />
                </div>
              )}
              {/* Email */}
              <div className="space-y-2">
                <Label
                  htmlFor={`${id}-email`}
                  className="text-sm font-semibold text-primary"
                >
                  อีเมล
                </Label>

                <div className="group relative">
                  <Mail
                    className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-slate-400 transition-colors group-focus-within:text-primary"
                    aria-hidden="true"
                  />

                  <Input
                    id={`${id}-email`}
                    name="email"
                    type="email"
                    required
                    autoComplete="email"
                    placeholder="name@company.com"
                    className="h-13 w-full rounded-xl border-slate-200 bg-white pl-12 pr-4 text-sm text-slate-800 transition placeholder:text-slate-400 hover:border-slate-300 focus-visible:border-primary focus-visible:ring-4 focus-visible:ring-primary/15"
                  />
                </div>
              </div>

              {/* Password */}
              <div className="space-y-2">
                <Label
                  htmlFor={`${id}-password`}
                  className="text-sm font-semibold text-primary"
                >
                  รหัสผ่าน
                </Label>

                <div className="group relative">
                  <LockKeyhole
                    className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-slate-400 transition-colors group-focus-within:text-primary"
                    aria-hidden="true"
                  />

                  <Input
                    id={`${id}-password`}
                    name="password"
                    type={showPassword ? "text" : "password"}
                    required
                    autoComplete="current-password"
                    placeholder="กรอกรหัสผ่าน"
                    className="h-13 w-full rounded-xl border-slate-200 bg-white pl-12 pr-12 text-sm text-slate-800 transition placeholder:text-slate-400 hover:border-slate-300 focus-visible:border-primary focus-visible:ring-4 focus-visible:ring-primary/15"
                  />

                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="absolute right-2 top-1/2 size-9 -translate-y-1/2 rounded-lg text-slate-400 hover:bg-primary/5 hover:text-primary"
                    aria-label={showPassword ? "ซ่อนรหัสผ่าน" : "แสดงรหัสผ่าน"}
                    aria-pressed={showPassword}
                    onClick={() => setShowPassword((value) => !value)}
                  >
                    {showPassword ? (
                      <EyeOff className="size-4.5" />
                    ) : (
                      <Eye className="size-4.5" />
                    )}
                  </Button>
                </div>
              </div>

              {/* Remember and session information */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                {!isPlatform ? (
                  <div className="flex items-center gap-2.5">
                    <Checkbox
                      id={`${id}-remember`}
                      name="remember"
                      className="size-5 rounded-md border-slate-300"
                    />

                    <Label
                      htmlFor={`${id}-remember`}
                      className="cursor-pointer text-sm font-normal text-slate-600"
                    >
                      จดจำการเข้าสู่ระบบ
                    </Label>
                  </div>
                ) : (
                  <span className="text-xs text-slate-500">
                    ระยะเวลาเข้าสู่ระบบ 8 ชั่วโมง
                  </span>
                )}

                <span className="text-xs text-slate-400">
                  {isPlatform ? "Super Admin" : "บัญชีองค์กร"}
                </span>
              </div>

              {/* Error message */}
              {error && (
                <p role="alert" className="text-sm text-red-600">
                  {error}
                </p>
              )}

              {/* Submit */}
              <Button
                type="submit"
                disabled={pending}
                className="group h-13 w-full rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground shadow-lg shadow-primary/15 transition hover:-translate-y-0.5 hover:shadow-xl disabled:translate-y-0 disabled:cursor-not-allowed motion-reduce:transform-none"
              >
                {pending ? "กำลังเข้าสู่ระบบ…" : "เข้าสู่ระบบ"}

                <ArrowUpRight
                  className="size-4.5 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 motion-reduce:transform-none"
                  aria-hidden="true"
                />
              </Button>
            </form>

            {/* Security information */}
            <div className="mt-6 flex items-center justify-center gap-2 border-t border-slate-100 pt-5 text-center text-[11px] text-slate-500">
              <LockKeyhole
                size={13}
                className="shrink-0 text-primary"
                aria-hidden="true"
              />

              <span>การเข้าสู่ระบบได้รับการปกป้องตามมาตรฐานองค์กร</span>
            </div>
          </Card>
        </section>
      </div>
    </main>
  );
}

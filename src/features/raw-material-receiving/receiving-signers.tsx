"use client";

import { Input } from "@/src/components/ui/input";
import { Label } from "@/src/components/ui/label";
import { SectionCard } from "@/src/components/factory/patterns";
import type { ReceivingSigners } from "./receiving-domain";

const signerFields = [
  { key: "issuerName", title: "ผู้ออก/วันที่" },
  { key: "approverName", title: "ผู้อนุมัติ" },
  { key: "recorderName", title: "ผู้บันทึกบัญชี" },
  { key: "inspectorName", title: "ผู้ตรวจสอบ" },
] as const satisfies readonly { key: keyof ReceivingSigners; title: string }[];

export function ReceivingSignersSection({
  value,
  onChange,
}: {
  value: ReceivingSigners;
  onChange: (next: ReceivingSigners) => void;
}) {
  return (
    <SectionCard
      title="รายชื่อผู้ลงนาม"
      subtitle="ข้อมูลผู้เกี่ยวข้องในเอกสารทดลอง ไม่ใช่การลงนามหรืออนุมัติจริง"
    >
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
        {signerFields.map(({ key, title }) => (
          <div key={key} className="min-w-0 space-y-2 rounded-xl border border-gray-200 bg-white p-4">
            <h3 className="font-medium text-gray-700">{title}</h3>
            <Label htmlFor={`inbound-signer-${key}`} className="text-sm font-normal text-gray-600">
              ชื่อ / รหัสผู้ใช้
            </Label>
            <Input
              id={`inbound-signer-${key}`}
              value={value[key]}
              onChange={(event) => onChange({ ...value, [key]: event.target.value })}
              placeholder="ชื่อ-สกุล"
              autoComplete="off"
              className="rounded-lg border-gray-200 bg-white"
            />
          </div>
        ))}
      </div>
    </SectionCard>
  );
}

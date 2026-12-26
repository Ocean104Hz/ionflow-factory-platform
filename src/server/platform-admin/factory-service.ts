
import "server-only";
import { resolveFactoryAdmin } from "../auth/firebase-admin.ts";

import {
  requirePlatformAdmin,
} from "./authorization.ts";

import {
  listFactories,
  createFactory,
  type FactoryRecord,
  type CreateFactoryInput,
  type CreateFactoryResult,
} from "./factory-repository.ts";

export class PlatformAccessError extends Error {
  constructor() {
    super("PLATFORM_ACCESS_DENIED");
    this.name = "PlatformAccessError";
  }
}

export class PlatformValidationError extends Error {
  constructor(
    public readonly field: string,
    message: string,
  ) {
    super(message);
    this.name = "PlatformValidationError";
  }
}

function readOptionalText(
  value: unknown,
  field: string,
  maxLength: number,
): string | null {
  if (value === undefined || value === null) {
    return null;
  }

  if (typeof value !== "string") {
    throw new PlatformValidationError(
      field,
      "ข้อมูลไม่ถูกต้อง",
    );
  }

  const text = value.trim();

  if (text.length > maxLength || text.includes("\0")) {
    throw new PlatformValidationError(
      field,
      "ข้อมูลไม่ถูกต้องหรือยาวเกินกำหนด",
    );
  }

  return text || null;
}

export function validateCreateFactoryInput(
  body: unknown,
): CreateFactoryInput {
  if (
    typeof body !== "object" ||
    body === null ||
    Array.isArray(body)
  ) {
    throw new PlatformValidationError(
      "body",
      "รูปแบบข้อมูลไม่ถูกต้อง",
    );
  }

  const data = body as Record<string, unknown>;

  const code = readOptionalText(
    data.code,
    "code",
    30,
  )?.toUpperCase();

  if (
    !code ||
    !/^[A-Z0-9][A-Z0-9-]{1,29}$/.test(code)
  ) {
    throw new PlatformValidationError(
      "code",
      "รหัสโรงงานต้องมี 2-30 ตัวอักษร ใช้ A-Z, 0-9 และขีดกลาง",
    );
  }

  const name = readOptionalText(
    data.name,
    "name",
    200,
  );

  if (!name) {
    throw new PlatformValidationError(
      "name",
      "กรุณาระบุชื่อโรงงาน",
    );
  }

  const company = readOptionalText(
    data.company,
    "company",
    200,
  );

  const location = readOptionalText(
    data.location,
    "location",
    300,
  );

  const adminEmail = readOptionalText(
    data.adminEmail,
    "adminEmail",
    254,
  )?.toLowerCase() ?? null;

  if (
    !adminEmail ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(adminEmail)
  ) {
    throw new PlatformValidationError(
      "adminEmail",
      "กรุณาระบุอีเมลผู้ดูแลโรงงานให้ถูกต้อง",
    );
  }

  return {
    code,
    name,
    company,
    location,
    adminEmail,
  };
}

export async function getPlatformFactories():
  Promise<FactoryRecord[]> {

  await requirePlatformAdmin();

  return listFactories();
}

export async function createPlatformFactory(
  body: unknown,
): Promise<CreateFactoryResult> {

  // ตรวจสอบสิทธิ์ Super Admin
  const admin = await requirePlatformAdmin();

  // ตรวจสอบข้อมูลจากฟอร์ม
  const input = validateCreateFactoryInput(body);
  const identity = await resolveFactoryAdmin(input.adminEmail);

  // บันทึกโรงงาน, Job และ Audit Log
  return createFactory(
    input,
    admin.firebaseUid,
    identity.uid,
  );
}

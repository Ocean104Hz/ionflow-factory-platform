import { NextResponse } from "next/server";
import {
  FactoryAuthError,
  requireFactoryModule,
  requireFactoryRole,
} from "@/src/server/auth/auth-service";
import { authErrorResponse } from "@/src/server/auth/auth-http";
import { readCurrentFactoryUser } from "@/src/server/auth/server-auth";
import { BackendError } from "@/src/server/database/config";
import { listPaperRawMaterials } from "@/src/server/raw-material-inspections/paper-repository";

function reply(data: unknown, status = 200) {
  return NextResponse.json(data, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

export async function GET() {
  try {
    const user = await readCurrentFactoryUser();
    if (!user) throw new FactoryAuthError("INVALID_CREDENTIALS", 401);
    requireFactoryModule(user, "qc_raw_material");
    requireFactoryRole(user, "factory_admin");
    return reply({ ok: true, data: await listPaperRawMaterials() });
  } catch (error) {
    if (error instanceof FactoryAuthError) return authErrorResponse(error);
    if (error instanceof BackendError) {
      console.error("QC_RAW_MATERIAL_CODES_DATABASE_FAILED", {
        code: error.code,
      });
      return reply(
        { ok: false, message: "ฐานข้อมูลยังไม่พร้อม กรุณาตรวจสอบการเชื่อมต่อ" },
        503,
      );
    }
    console.error("QC_RAW_MATERIAL_CODES_REQUEST_FAILED");
    return reply({ ok: false, message: "ไม่สามารถโหลดรหัสวัตถุดิบได้" }, 500);
  }
}
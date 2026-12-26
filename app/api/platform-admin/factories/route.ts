import { NextResponse, type NextRequest } from "next/server";

import {
  getPlatformFactories,
  createPlatformFactory,
  PlatformAccessError,
  PlatformValidationError,
} from "@/src/server/platform-admin/factory-service.ts";

import { PlatformAuthError } from "@/src/server/platform-admin/authorization.ts";

import {
  FactoryCodeConflictError,
  FactoryCreationForbiddenError,
} from "@/src/server/platform-admin/factory-repository.ts";

import {
  assertCsrf,
  assertTrustedAuthRequest,
  authErrorResponse,
} from "@/src/server/auth/auth-http.ts";

import { FactoryAuthError } from "@/src/server/auth/auth-service.ts";

import { FactoryAuthBoundaryError } from "@/src/server/auth/auth-boundary.ts";

const headers = {
  "Cache-Control": "no-store",
};

function errorResponse(
  error: string,
  status: number,
  message?: string,
  field?: string,
) {
  return NextResponse.json(
    {
      ok: false,
      error,
      ...(message ? { message } : {}),
      ...(field ? { field } : {}),
    },
    {
      status,
      headers,
    },
  );
}

export async function GET() {
  try {
    const factories = await getPlatformFactories();

    return NextResponse.json(
      {
        ok: true,
        factories,
      },
      { headers },
    );
  } catch (error: unknown) {
    if (error instanceof PlatformAuthError) {
      return errorResponse("PLATFORM_ACCESS_DENIED", error.status);
    }

    if (error instanceof PlatformAccessError) {
      return errorResponse("PLATFORM_ACCESS_DENIED", 403);
    }

    console.error("PLATFORM_FACTORY_LIST_FAILED");

    return errorResponse("PLATFORM_UNAVAILABLE", 503);
  }
}

export async function POST(request: NextRequest) {
  try {
    // ป้องกันคำขอจากเว็บไซต์ภายนอก
    assertTrustedAuthRequest(request);

    // ตรวจสอบ CSRF Token
    assertCsrf(request);

    // รับเฉพาะข้อมูล JSON
    const contentType = request.headers
      .get("content-type")
      ?.split(";")[0]
      .trim()
      .toLowerCase();

    if (contentType !== "application/json") {
      return errorResponse(
        "INVALID_CONTENT_TYPE",
        415,
        "รูปแบบข้อมูลไม่ถูกต้อง",
      );
    }

    const body: unknown = await request.json().catch(() => null);

    // สร้างโรงงาน
    const result = await createPlatformFactory(body);

    return NextResponse.json(
      {
        ok: true,
        factory: result.factory,
        jobId: result.jobId,
      },
      {
        status: 201,
        headers,
      },
    );
  } catch (error: unknown) {
    if (error instanceof FactoryAuthBoundaryError) {
      return errorResponse(
        "REQUEST_FORBIDDEN",
        403,
        "การยืนยันความปลอดภัยไม่ผ่าน",
      );
    }

    if (error instanceof FactoryAuthError) {
      const response = authErrorResponse(error);

      response.headers.set("Cache-Control", "no-store");

      return response;
    }

    if (error instanceof PlatformAuthError) {
      return errorResponse(
        "PLATFORM_ACCESS_DENIED",
        error.status,
        "ไม่มีสิทธิ์ดำเนินการ",
      );
    }

    if (
      error instanceof PlatformAccessError ||
      error instanceof FactoryCreationForbiddenError
    ) {
      return errorResponse(
        "PLATFORM_ACCESS_DENIED",
        403,
        "ไม่มีสิทธิ์สร้างโรงงาน",
      );
    }

    if (error instanceof PlatformValidationError) {
      return errorResponse(
        "INVALID_FACTORY_INPUT",
        400,
        error.message,
        error.field,
      );
    }

    if (error instanceof FactoryCodeConflictError) {
      return errorResponse(
        "FACTORY_CODE_CONFLICT",
        409,
        "รหัสโรงงานนี้มีอยู่ในระบบแล้ว",
        "code",
      );
    }

    console.error("PLATFORM_FACTORY_CREATE_FAILED");

    return errorResponse(
      "PLATFORM_UNAVAILABLE",
      503,
      "ไม่สามารถสร้างโรงงานได้ในขณะนี้",
    );
  }
}

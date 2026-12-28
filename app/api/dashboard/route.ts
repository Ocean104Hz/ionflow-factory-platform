import { NextResponse, type NextRequest } from "next/server";
import { withFactoryRead } from "@/src/server/factory-runtime/read.ts";
import { authErrorResponse } from "@/src/server/auth/auth-http.ts";
import { FactoryAuthError } from "@/src/server/auth/auth-service.ts";
import { DashboardError, readDashboard } from "@/src/server/dashboard.ts";

const headers = { "Cache-Control": "no-store" };

export async function GET(request: NextRequest) {
  try {
    const query = request.nextUrl.searchParams;
    const range = { from: query.get("from") ?? "", to: query.get("to") ?? "" };
    const data = await withFactoryRead(request, "dashboard", (user, db) =>
      readDashboard(user, range, db),
    );
    return NextResponse.json({ ok: true, data }, { headers });
  } catch (error) {
    if (error instanceof FactoryAuthError && error.status < 500)
      return authErrorResponse(error);
    const known = error instanceof DashboardError;
    return NextResponse.json(
      {
        ok: false,
        message: known ? error.message : "อ่านข้อมูลแดชบอร์ดไม่สำเร็จ",
      },
      { status: known ? error.status : 503, headers },
    );
  }
}

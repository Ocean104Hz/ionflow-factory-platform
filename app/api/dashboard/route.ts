import { NextResponse, type NextRequest } from "next/server";
import { authErrorResponse } from "@/src/server/auth/auth-http.ts";
import { FactoryAuthError } from "@/src/server/auth/auth-service.ts";
import { readCurrentFactoryUser } from "@/src/server/auth/server-auth.ts";
import { DashboardError, readDashboard } from "@/src/server/dashboard.ts";

const headers = { "Cache-Control": "no-store" };

export async function GET(request: NextRequest) {
  try {
    const user = await readCurrentFactoryUser();
    if (!user) throw new FactoryAuthError("INVALID_CREDENTIALS", 401);
    const query = request.nextUrl.searchParams;
    const data = await readDashboard(user, { from: query.get("from") ?? "", to: query.get("to") ?? "" });
    return NextResponse.json({ ok: true, data }, { headers });
  } catch (error) {
    if (error instanceof FactoryAuthError && error.status < 500) return authErrorResponse(error);
    const known = error instanceof DashboardError;
    return NextResponse.json(
      { ok: false, message: known ? error.message : "อ่านข้อมูลแดชบอร์ดไม่สำเร็จ" },
      { status: known ? error.status : 503, headers },
    );
  }
}

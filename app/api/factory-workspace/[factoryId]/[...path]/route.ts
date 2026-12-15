import { FactoryAuthError } from "@/src/server/auth/auth-service";
import { NextResponse, type NextRequest } from "next/server";
import {
  assertCsrf,
  assertTrustedAuthRequest,
  SESSION_COOKIE,
  authErrorResponse,
} from "@/src/server/auth/auth-http";
import { verifyFirebaseSessionCookie } from "@/src/server/auth/firebase-admin";
import { ManagementError } from "@/src/server/factories/management";
import {
  masterAction,
  masterPreviewEnabled,
} from "@/src/server/factories/master-actions";
import { loadPreview, workspaceView } from "@/src/server/factories/preview";
const headers = { "Cache-Control": "private, no-store" };
async function handle(
  request: NextRequest,
  { params }: { params: Promise<{ factoryId: string; path: string[] }> },
) {
  try {
    if (!masterPreviewEnabled()) throw new ManagementError(404, "ไม่พบหน้า");
    let body: unknown;
    if (request.method !== "GET") {
      assertTrustedAuthRequest(request);
      assertCsrf(request);
      const raw = await request.text();
      if (
        !/^application\/json(?:;|$)/i.test(
          request.headers.get("content-type") ?? "",
        ) ||
        Buffer.byteLength(raw) > 12000
      )
        throw new ManagementError(400, "ข้อมูลไม่ถูกต้อง");
      try {
        body = JSON.parse(raw);
      } catch {
        throw new ManagementError(400, "ข้อมูลไม่ถูกต้อง");
      }
    }
    const session = request.cookies.get(SESSION_COOKIE)?.value;
    const { factoryId, path } = await params;
    const verify = async () => {
      if (!session) return null;
      const { uid } = await verifyFirebaseSessionCookie(session);
      const view = request.headers.get("x-workspace-view");
      if (view !== null && view !== workspaceView(uid, factoryId))
        throw new FactoryAuthError("ACCESS_DENIED", 403);
      return uid;
    };
    const [resource, id] = path;
    let data: unknown;
    const get = request.method === "GET";
    if (resource === "masters" && path.length === 1 && get) {
      const result = await loadPreview(
        verify,
        factoryId,
        "site_warehouse_master.read",
      );
      if (result.state !== "ready")
        throw new ManagementError(
          ({ disabled: 404, signedOut: 401, denied: 403, error: 503 } as const)[
            result.state
          ],
          "ไม่สามารถโหลดทะเบียน",
        );
      data = result.data.masters;
    } else if (
      resource === "masters" &&
      path.length === 1 &&
      request.method === "POST"
    )
      data = await masterAction(verify, factoryId, "create", body);
    else if (
      resource === "masters" &&
      path.length === 2 &&
      request.method === "PATCH"
    )
      data = await masterAction(verify, factoryId, "edit", body, id);
    else if (
      resource === "masters" &&
      path.length === 2 &&
      id === "history" &&
      get
    )
      data = await masterAction(verify, factoryId, "history");
    else if (resource === "pr-warehouses" && path.length === 1 && get) {
      const q = request.nextUrl.searchParams;
      if (q.size !== new Set(q.keys()).size)
        throw new ManagementError(400, "ข้อมูลซ้ำ");
      data = await masterAction(
        verify,
        factoryId,
        q.has("id") ? "pr.snapshot" : "pr.options",
        q.size ? Object.fromEntries(q) : { search: "" },
      );
    } else throw new ManagementError(404, "ไม่พบหน้า");
    return NextResponse.json({ ok: true, data }, { headers });
  } catch (e) {
    if (e instanceof ManagementError)
      return NextResponse.json(
        { ok: false, message: e.message },
        { status: e.status, headers },
      );
    const response = authErrorResponse(e);
    response.headers.set("Cache-Control", headers["Cache-Control"]);
    return response;
  }
}
export { handle as GET, handle as POST, handle as PATCH };

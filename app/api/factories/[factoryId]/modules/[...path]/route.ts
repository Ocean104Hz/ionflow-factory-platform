import { canReadMasters } from "@/src/lib/business-modules";
import { FactoryAuthBoundaryError } from "@/src/server/auth/auth-boundary";
import type { NextRequest } from "next/server";
import {
  SESSION_COOKIE,
  assertTrustedAuthRequest,
  assertCsrf,
} from "@/src/server/auth/auth-http";
import {
  FactoryAuthError,
  requireFactoryRole,
} from "@/src/server/auth/auth-service";
import { isFactorySession } from "@/src/server/factory-runtime/session";
import { withBusinessSession } from "@/src/server/factory-runtime/business";

// Only existing business handlers. No dynamic filesystem lookup or forwarding
// to authentication, provisioning, internal Hub, or legacy integration routes.
type Handler = (request: NextRequest) => Promise<Response>;
type Routes = Partial<
  Record<"GET" | "POST" | "PUT" | "DELETE" | "PATCH", Handler>
>;
const endpoints = new Map<string, () => Promise<Routes>>([
  ["admin/access", () => import("@/app/api/admin/access/route")],
  ["document-number", () => import("@/app/api/document-number/route")],
  [
    "fertilizer-powder-mixing",
    () => import("@/app/api/fertilizer-powder-mixing/route"),
  ],
  [
    "finished-goods-movements",
    () => import("@/app/api/finished-goods-movements/route"),
  ],
  [
    "qc-raw-material-paper/materials",
    () => import("@/app/api/qc-raw-material-paper/materials/route"),
  ],
  [
    "finished-goods-orders/materials",
    () => import("@/app/api/finished-goods-orders/materials/route"),
  ],
  [
    "finished-goods-orders",
    () => import("@/app/api/finished-goods-orders/route"),
  ],
  ["material-issues/stock", () => import("@/app/api/material-issues/stock/route")],
  ["material-issues", () => import("@/app/api/material-issues/route")],
  ["organic-documents", () => import("@/app/api/organic-documents/route")],
  ["packaging-documents", () => import("@/app/api/packaging-documents/route")],
  ["production-quality", () => import("@/app/api/production-quality/route")],
  ["production-pending-packing", () => import("@/app/api/production-pending-packing/route")],
  ["production-v1", () => import("@/app/api/production-v1/route")],
  ["purchasing", () => import("@/app/api/purchasing/route")],
  ["qc-documents", () => import("@/app/api/qc-documents/route")],
  [
    "qc-raw-material-paper",
    () => import("@/app/api/qc-raw-material-paper/route"),
  ],
  ["qc-raw-material", () => import("@/app/api/qc-raw-material/route")],
  ["sales-hub/documents", () => import("@/app/api/sales-hub/documents/route")],
  [
    "sample-submission-log/attachments",
    () => import("@/app/api/sample-submission-log/attachments/route"),
  ],
  ["settings/branding", () => import("@/app/api/settings/branding/route")],
  ["settings/masters", () => import("@/app/api/settings/masters/route")],
  [
    "stock/customer-materials",
    () => import("@/app/api/stock/customer-materials/route"),
  ],
  [
    "stock/products-bio/draft",
    () => import("@/app/api/stock/products-bio/draft/route"),
  ],
  ["stock/products-bio", () => import("@/app/api/stock/products-bio/route")],
  ["stock/products", () => import("@/app/api/stock/products/route")],
  [
    "stock/raw-material-codes",
    () => import("@/app/api/stock/raw-material-codes/route"),
  ],
  [
    "stock/remaining-materials-ff",
    () => import("@/app/api/stock/remaining-materials-ff/route"),
  ],
  ["stock/rm-ff", () => import("@/app/api/stock/rm-ff/route")],
  [
    "stock/wip-ff/balances",
    () => import("@/app/api/stock/wip-ff/balances/route"),
  ],
  ["stock/wip-ff", () => import("@/app/api/stock/wip-ff/route")],
  ["warehouse-documents", () => import("@/app/api/warehouse-documents/route")],
  [
    "warehouse-receipt-images",
    () => import("@/app/api/warehouse-receipt-images/route"),
  ],
]);
const failure = (status: number) =>
  Response.json(
    { ok: false },
    { status, headers: { "cache-control": "private, no-store" } },
  );
type Params = { params: Promise<{ factoryId: string; path: string[] }> };

async function handle(request: NextRequest, { params }: Params) {
  try {
    const { factoryId, path } = await params;
    const session = request.cookies.get(SESSION_COOKIE)?.value;
    if (!isFactorySession(session)) return failure(401);
    if (
      path.some((p) => !/^[a-z0-9-]+$/.test(p)) ||
      ["factoryId", "schema", "schemaName", "role", "secretReference"].some(
        (k) => request.nextUrl.searchParams.has(k),
      )
    )
      return failure(400);
    const name = path.join("/");
    const delivery =
      path.length === 3 &&
      path[0] === "sales-hub" &&
      path[1] === "delivery" &&
      /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(path[2]);
    const load = endpoints.get(name);
    if (!delivery && !load) return failure(404);
    const method = request.method as keyof Routes;
    if (!["GET", "POST", "PUT", "PATCH", "DELETE"].includes(method))
      return failure(405);
    if (method !== "GET") {
      // Keep each handler's narrower size limits, body parser and permission checks.
      assertTrustedAuthRequest(request, 64 * 1024 * 1024);
      assertCsrf(request);
    }
    return await withBusinessSession(
      session,
      factoryId,
      method !== "GET",
      async ({ user }) => {
        if (
          name === "admin/access" ||
          (name.startsWith("settings/") && method !== "GET")
        ) {
          requireFactoryRole(user, "factory_admin");
          if (!user.modules.includes("settings")) return failure(403);
        }
        if (name === "settings/masters" && !canReadMasters(user.modules))
          return failure(403);
        if (
          name === "stock/raw-material-codes" &&
          !user.modules.includes("stock_raw_material_codes")
        )
          return failure(403);
        if (
          name === "purchasing" &&
          !user.modules.some((key) =>
            ["pr", "purchase_orders", "audit_log"].includes(key),
          )
        )
          return failure(403);
        if (
          (name.startsWith("sales-hub/") ||
            name.endsWith("/attachments") ||
            name === "warehouse-receipt-images") &&
          process.env.FACTORY_SERVICES_ENABLED !== "true"
        )
          return failure(503);
        if (delivery) {
          if (method !== "POST") return failure(405);
          const { POST } = await import(
            "@/app/api/sales-hub/delivery/[id]/route"
          );
          return POST(request, { params: Promise.resolve({ id: path[2] }) });
        }
        const handler = (await load!())[method];
        if (!handler) return failure(405);
        const result = await handler(request);
        result.headers.set("cache-control", "private, no-store");
        return result;
      },
    );
  } catch (error) {
    if (error instanceof FactoryAuthBoundaryError) return failure(403);
    return failure(error instanceof FactoryAuthError ? error.status : 503);
  }
}
export {
  handle as GET,
  handle as POST,
  handle as PUT,
  handle as PATCH,
  handle as DELETE,
};

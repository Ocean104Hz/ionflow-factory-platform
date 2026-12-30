import { randomBytes } from "node:crypto";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PassThrough } from "node:stream";
import { afterEach, beforeEach, test } from "node:test";
import { NextRequest } from "next/server.js";
import { getResolveRoutes } from "next/dist/server/lib/router-utils/resolve-routes.js";
import { NextRequestAdapter } from "next/dist/server/web/spec-extension/adapters/next-request.js";
import ts from "typescript";

const browserOrigin = "https://ionflow-factory-platform-290053598029.asia-southeast3.run.app";
const attackerOrigin = "https://untrusted.example";
const csrf = "a".repeat(43);
const asModule = (source) => `data:text/javascript,${encodeURIComponent(source)}`;

function compile(path, imports = {}) {
  const result = ts.transpileModule(readFileSync(new URL(`../${path}`, import.meta.url), "utf8"), {
    fileName: path,
    reportDiagnostics: true,
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  });
  assert.equal(result.diagnostics.length, 0, path);
  let source = result.outputText.replace(/import "server-only";/, "");
  for (const [specifier, url] of Object.entries(imports)) {
    assert.ok(source.includes(JSON.stringify(specifier)), `${path}: ${specifier}`);
    source = source.replaceAll(JSON.stringify(specifier), JSON.stringify(url));
  }
  return asModule(source);
}

const auth = compile("src/server/auth/auth-service.ts");
const boundary = compile("src/server/auth/auth-boundary.ts", { "./auth-service.ts": auth });
const next = import.meta.resolve("next/server.js");
const http = compile("src/server/auth/auth-http.ts", {
  "next/server": next,
  "./auth-service.ts": auth,
  "./auth-boundary.ts": boundary,
});
// Cookie options are captured once, when the server module is evaluated.
const nodeEnv = process.env.NODE_ENV;
process.env.NODE_ENV = "production";
const { assertTrustedAuthRequest, assertCsrf } = await import(http);
if (nodeEnv === undefined) delete process.env.NODE_ENV;
else process.env.NODE_ENV = nodeEnv;
const doubles = asModule(`
  import { FactoryAuthError } from ${JSON.stringify(auth)};
  export const state = { calls: [] };
  export async function verifyFirebaseIdToken() {
    state.calls.push('verify');
    if (!state.verified) throw new FactoryAuthError('INVALID_CREDENTIALS', 401);
    return { uid: 'fixture-user', email: 'fixture@example.test', email_verified: true };
  }
  export function assertFactoryIdentityReady() {}
  export async function verifyFirebaseSessionCookie(value) {
    state.calls.push("session-check");
    if (value !== "synthetic-session") throw new FactoryAuthError("INVALID_CREDENTIALS", 401);
    return { uid: "fixture-user", email: "fixture@example.test", email_verified: true };
  }
  export const factory = { id: "01234567-0123-0123-0123-012345678901", code: "T-1", name: "Test" };
  export async function withPlatformTransaction(work) {
    return work({ query: async (_, [code]) => ({ rowCount: code === factory.code ? 1 : 0, rows: [factory] }) });
  }
  export async function activeFactory(id) {
    return id === factory.id ? { ...factory, ref: "private", hubConnected: state.hubConnected } : null;
  }
  export async function withRuntimeTransaction(id, ref, mode, work) {
    state.calls.push(["tenant", id, mode]);
    return work({ query: async (sql) => {
      if (sql.includes("pg_advisory_xact_lock")) return { rows: [] };
      if (sql.includes("app_users")) return { rowCount: state.user ? 1 : 0, rows: [state.user] };
      if (sql.includes("factory_branding")) return { rows: [{ payload: { factoryName: "Do not use" } }] };
      throw Error("unexpected query");
    } }, "factory_test", "factory_test_app");
  }
  export async function cookies() { return { get: () => ({ value: state.cookie }) }; }
  export function connection() {}
  export function redirect() { throw Error("unexpected redirect"); }
  export function readDatabaseConfig() {
    if (!state.legacy) throw Error("unexpected legacy config");
    return { schema: "original_test" };
  }
  export function getFactoryDatabasePool() {
    if (!state.legacy) throw Error("unexpected legacy pool");
    return { query: async (sql) => {
      if (sql.includes('"original_test".hub_orders'))
        return { rows: [{ date: "2026-01-02", approval: "approved" }] };
      if (sql.includes('"original_test".factory_branding'))
        return { rows: [{ payload: { factoryName: "Original" }, version: "2" }] };
      throw Error("unexpected query");
    } };
  }
  export async function findFactoryUserByUid(uid) {
    state.calls.push(['rbac', uid]);
    return state.user;
  }
  export async function createFirebaseSessionCookie() {
    state.calls.push('session');
    return 'synthetic-session';
  }
`);
const { state, factory } = await import(doubles);
const session = compile("src/server/factory-runtime/session.ts", {
  "../auth/auth-service.ts": auth,
  "../platform-admin/provisioning/factory-naming.ts": compile("src/server/platform-admin/provisioning/factory-naming.ts"),
});
const routing = compile("src/server/factory-runtime/routing.ts", {
  "../auth/auth-service.ts": auth,
  "../auth/firebase-admin.ts": doubles,
  "../platform-admin/database.ts": doubles,
  "./admin.ts": doubles,
  "./membership.ts": doubles,
  "./session.ts": session,
});
const scoped = {
  "@/src/server/factory-runtime/routing.ts": routing,
  "@/src/server/factory-runtime/session.ts": session,
};
const businessContext = compile("src/server/factory-runtime/business-context.ts");
const serverAuth = compile("src/server/auth/server-auth.ts", {
  "../factory-runtime/business-context.ts": businessContext,
  "next/headers": doubles, "next/navigation": doubles, "next/server": doubles,
  "./auth-service.ts": auth, "./auth-http.ts": http,
  "./firebase-admin.ts": doubles, "./access-repository.ts": doubles,
  "../factory-runtime/session.ts": session,
});
const api = {
  ...scoped,
  "next/server": next,
  "@/src/server/auth/auth-http.ts": http,
  "@/src/server/auth/auth-service.ts": auth,
  "@/src/server/auth/server-auth.ts": serverAuth,
};
const { GET: me } = await import(compile("app/api/auth/me/route.ts", api));
const { GET: branding } = await import(compile("app/api/settings/branding/route.ts", {
  ...api,
  "@/src/server/factory-runtime/business-context.ts": businessContext,
  "@/src/server/database/config.ts": doubles,
  "@/src/server/auth/access-repository.ts": doubles,
  "@/src/lib/branding": compile("src/lib/branding.ts"),
}));
const readSource = compile("src/server/factory-runtime/read.ts", {
  "../auth/access-repository.ts": doubles,
  "../auth/auth-http.ts": http,
  "../auth/auth-service.ts": auth,
  "../auth/server-auth.ts": serverAuth,
  "../database/config.ts": doubles,
  "./session.ts": session,
  "./routing.ts": routing,
});
const hubErrors = compile("src/server/sales-hub/errors.ts");
const { GET: orders, POST: changeOrder } = await import(compile("app/api/sales-hub/orders/route.ts", {
  "next/server": asModule(`export { NextResponse } from ${JSON.stringify(next)};
    import { state } from ${JSON.stringify(doubles)};
    export function after(callback) { state.after = callback; }`),
  "@/src/server/factory-runtime/session.ts": session,
  "@/src/server/sales-hub/outbox.ts": asModule(`
    import { state } from ${JSON.stringify(doubles)};
    export async function flushFactoryOutbox(id, order) { state.calls.push(["flush", id, order]); }
  `),
  "@/src/server/auth/auth-http": http,
  "@/src/server/auth/auth-service": auth,
  "@/src/server/auth/server-auth": serverAuth,
  "@/src/server/factory-runtime/read.ts": readSource,
  "@/src/server/sales-hub/contract": compile("src/server/sales-hub/contract.ts", { "./errors.ts": hubErrors }),
  "@/src/server/sales-hub/errors": hubErrors,
  "@/src/server/sales-hub/production": asModule(`
    import { withFactorySession } from ${JSON.stringify(routing)};
    export function changeFactoryOrder(cookie, factoryId, key, body) {
      return withFactorySession(cookie, factoryId, async () => ({id: body.id, eventId: key}), "order-write");
    }
    export function changeHubProduction(){ throw Error(); }
    export async function readHubOrders(db){ return { schema: db.schema }; }
  `),
}));
const { GET: dashboard } = await import(compile("app/api/dashboard/route.ts", {
  "next/server": next,
  "@/src/server/auth/auth-http.ts": http,
  "@/src/server/auth/auth-service.ts": auth,
  "@/src/server/factory-runtime/read.ts": readSource,
  "@/src/server/dashboard.ts": compile("src/server/dashboard.ts", {
    "./auth/auth-service.ts": auth,
    "../lib/date/thai-date.ts": compile("src/lib/date/thai-date.ts"),
    "../features/dashboard/dashboard-domain.ts": compile("src/features/dashboard/dashboard-domain.ts"),
    "../features/dashboard/dashboard-stock.ts": compile("src/features/dashboard/dashboard-stock.ts", {
      "./dashboard-domain.ts": compile("src/features/dashboard/dashboard-domain.ts"),
    }),
    "../features/packing-summary/packing-summary-domain.ts": compile("src/features/packing-summary/packing-summary-domain.ts"),
    "./dashboard-stock.ts": compile("src/server/dashboard-stock.ts", {
      "../features/stock_products/stock_products_domain.ts": compile("src/features/stock_products/stock_products_domain.ts"),
    }),
  }),
}));
const { POST } = await import(compile("app/api/auth/login/route.ts", {
  ...scoped,
  "next/server": next,
  "@/src/server/auth/auth-boundary.ts": boundary,
  "@/src/server/auth/auth-service.ts": auth,
  "@/src/server/auth/auth-http.ts": http,
  "@/src/server/auth/firebase-admin.ts": doubles,
  "@/src/server/auth/access-repository.ts": doubles,
}));
const { POST: logout } = await import(compile("app/api/auth/logout/route.ts", {
  "next/server": next,
  "@/src/server/auth/auth-http.ts": http,
}));
const mutationAuth = asModule(`
  import { state } from ${JSON.stringify(doubles)};
  export async function readCurrentFactoryUser() { state.calls.push('read-session'); return state.user; }
`);

const mutationService = asModule(`
  import { state } from ${JSON.stringify(doubles)};
  export const productionModules = { fixture: 'fixture' };
  export class ProductionError extends Error {}
  export class DocumentNumberError extends Error {}
  export async function readProduction() {
    throw new Error('unexpected read');
  }
  export async function saveProduction() {
    state.calls.push('save');
    return {};
  }
`);


const { POST: mutate } = await import(compile("app/api/production-v1/route.ts", {
  "next/server": next,
  "@/src/server/auth/auth-http.ts": http,
  "@/src/server/auth/auth-service.ts": auth,
  "@/src/server/auth/server-auth.ts": mutationAuth,
  "@/src/server/production-v1.ts": mutationService,
  "@/src/server/document-number/service.ts": mutationService,
}));

const appOriginEnv = process.env.FACTORY_APP_ORIGIN;
const servicesEnv = process.env.FACTORY_SERVICES_ENABLED;
let warnings;
beforeEach((t) => {
  process.env.NODE_ENV = "production";
  process.env.FACTORY_APP_ORIGIN = browserOrigin;
  warnings = t.mock.method(console, "warn", () => { });
  state.calls = [];
  state.verified = true;
  state.hubConnected = false;
  state.user = null;
});
afterEach(() => {
  if (servicesEnv === undefined) delete process.env.FACTORY_SERVICES_ENABLED;
  else process.env.FACTORY_SERVICES_ENABLED = servicesEnv;
  if (nodeEnv === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = nodeEnv;
  if (appOriginEnv === undefined) delete process.env.FACTORY_APP_ORIGIN;
  else process.env.FACTORY_APP_ORIGIN = appOriginEnv;
});

function loginRequest(origin = browserOrigin, overrides = {}, requestOrigin = "https://0.0.0.0:8080", fields = {}) {
  const headers = new Headers({
    "content-type": "application/json",
    "sec-fetch-site": "same-origin",
    cookie: `ionflow_factory_csrf=${csrf}`,
    "x-csrf-token": csrf,
    ...overrides,
  });
  if (origin !== null) headers.set("origin", origin);
  return new NextRequest(`${requestOrigin}/api/auth/login`, {
    method: "POST", headers, body: JSON.stringify({ idToken: "synthetic-id-token", ...fields }),
  });
}

const denied = (error) => error.status === 403 && error.code === "ACCESS_DENIED";
const deniedFor = (reason) => (error) => denied(error) && error.reason === reason;

test("Cloud Run standalone NextRequest uses internal origin, but the public production origin passes both gates", async () => {
  const hostname = new URL(browserOrigin).hostname;
  const req = Object.assign(new PassThrough(), {
    method: "POST", url: "/api/auth/login", socket: {},
    headers: Object.fromEntries(loginRequest(browserOrigin, {
      host: hostname, "x-forwarded-host": hostname, "x-forwarded-proto": "https", "content-length": "991",
    }).headers),
  });
  const resolve = getResolveRoutes({
    buildId: "auth-test", headers: [], redirects: [], rewrites: { beforeFiles: [], afterFiles: [], fallback: [] },
    getMiddlewareMatchers: () => null, getItem: async () => ({ type: "appFile" }), onMatchHeaders: [],
  }, { experimental: { trustHostHeader: false }, useFileSystemPublicRoutes: true }, () => "", {
    hostname: "0.0.0.0", port: 8080,
  });
  await resolve({ req, isUpgradeReq: false });
  const request = NextRequestAdapter.fromNodeNextRequest(req, new AbortController().signal);
  assert.equal(new URL(request.url).origin, "https://0.0.0.0:8080");
  assert.doesNotThrow(() => assertCsrf(request));
  assert.doesNotThrow(() => assertTrustedAuthRequest(request));
});

test("production rejects external or missing origins and ignores spoofed Host and forwarding headers", () => {
  for (const origin of [null, attackerOrigin, "https://0.0.0.0:8080", `${browserOrigin}.untrusted.example`]) {
    const request = loginRequest(origin, {
      host: new URL(attackerOrigin).host,
      forwarded: "host=untrusted.example;proto=https",
      "x-forwarded-host": "untrusted.example",
      "x-forwarded-proto": "https",
    }, attackerOrigin);
    assert.throws(() => assertTrustedAuthRequest(request), deniedFor(origin === null ? "origin_missing" : "origin_mismatch"));
  }
  assert.throws(() => assertTrustedAuthRequest(loginRequest(browserOrigin, { "sec-fetch-site": "cross-site" })), deniedFor("fetch_site_invalid"));
  for (const length of ["12001", "invalid"])
    assert.throws(() => assertTrustedAuthRequest(loginRequest(browserOrigin, { "content-length": length })), deniedFor("content_length_invalid"));
});

test("production origin normalizes only root HTTPS URLs and fails closed on absent or invalid config", () => {
  process.env.FACTORY_APP_ORIGIN = ` ${browserOrigin.toUpperCase()}:443/ `;
  assert.doesNotThrow(() => assertTrustedAuthRequest(loginRequest()));
  for (const value of [undefined, "", "http://example.com", "https://", "*", "https://*.example.com", "https://%2a.example.com", "https://user:pass@example.test", "https://@example.test", `${browserOrigin}/path`, `${browserOrigin}/a/..`, `${browserOrigin}/%2e`, `${browserOrigin}?`, `${browserOrigin}#`, `${browserOrigin}?x=1`, `${browserOrigin}#fragment`, `${browserOrigin}\\`]) {
    if (value === undefined) delete process.env.FACTORY_APP_ORIGIN;
    else process.env.FACTORY_APP_ORIGIN = value;
    const request = loginRequest(browserOrigin, { host: new URL(browserOrigin).host }, browserOrigin);
    assert.throws(() => assertTrustedAuthRequest(request), deniedFor("origin_config_invalid"), JSON.stringify(value));
  }
});

test("CSRF requires both matching tokens even when production origin is valid", async () => {
  assert.doesNotThrow(() => assertTrustedAuthRequest(loginRequest()));
  assert.doesNotThrow(() => assertCsrf(loginRequest()));
  for (const [headers, reason] of [
    [{ cookie: "" }, "csrf_missing"],
    [{ "x-csrf-token": "" }, "csrf_missing"],
    [{ "x-csrf-token": "malformed" }, "csrf_invalid"],
    [{ cookie: `ionflow_factory_csrf=${csrf}%0A` }, "csrf_invalid"],
    [{ "x-csrf-token": "b".repeat(43) }, "csrf_mismatch"],
  ]) {
    const request = loginRequest(browserOrigin, headers);
    assert.throws(() => assertCsrf(request), deniedFor(reason));
    assert.equal((await POST(request)).status, 403);
  }
  assert.deepEqual(state.calls, []);
});

test("only Login logs the fixed reason and a validated trace ID without altering the public error", async () => {
  const traceId = "0123456789abcdef0123456789abcdef";
  const sensitive = {
    authorization: "Bearer synthetic-auth-secret",
    cookie: "ionflow_factory_csrf=synthetic-cookie-secret",
    "x-csrf-token": "synthetic-header-secret",
    "x-cloud-trace-context": `${traceId}/42;o=1`,
  };
  const response = await POST(loginRequest(attackerOrigin, sensitive));
  assert.equal(response.status, 403);
  assert.deepEqual(await response.json(), { ok: false, code: "ACCESS_DENIED", message: "บัญชีนี้ไม่มีสิทธิ์ดำเนินการ" });
  assert.equal((await POST(loginRequest(browserOrigin, { ...sensitive, "x-cloud-trace-context": `${traceId}/bad-sensitive-value` }))).status, 403);
  assert.deepEqual(warnings.mock.calls.map(({ arguments: args }) => args), [
    [JSON.stringify({ reason: "origin_mismatch", traceId })],
    [JSON.stringify({ reason: "csrf_invalid" })],
  ]);
  assert.deepEqual(state.calls, []);
});

test("Logout and a shared mutation route still enforce both gates without Login diagnostics", async () => {
  const mutationRequest = (origin, headers) => new NextRequest("https://0.0.0.0:8080/api/production-v1?area=fixture", {
    method: "POST", headers: loginRequest(origin, headers).headers, body: "{}",
  });
  for (const [origin, headers] of [[attackerOrigin, {}], [browserOrigin, { "x-csrf-token": "" }]]) {
    assert.equal((await logout(loginRequest(origin, headers))).status, 403);
    assert.equal((await mutate(mutationRequest(origin, headers))).status, 403);
  }
  assert.deepEqual(state.calls, []);
  const response = await logout(loginRequest());
  assert.equal(response.status, 200);
  assert.equal(response.cookies.get("ionflow_platform_session")?.maxAge, 0);
  assert.equal(response.cookies.get("ionflow_factory_session")?.maxAge, 0);
  assert.equal(response.cookies.get("ionflow_factory_csrf")?.maxAge, 0);
  assert.equal((await mutate(mutationRequest(browserOrigin, { "content-length": "12001" }))).status, 401);
  assert.deepEqual(state.calls, ["read-session"]);
  state.user = { id: "fixture-user" };
  assert.equal((await mutate(mutationRequest(browserOrigin, { "content-length": "12001" }))).status, 200);
  assert.deepEqual(state.calls, ["read-session", "read-session", "save"]);
  assert.equal(warnings.mock.calls.length, 0);
});

test("login still requires Firebase verification and active Factory RBAC before creating a session", async () => {
  assert.equal((await POST(loginRequest(attackerOrigin))).status, 403);
  assert.deepEqual(state.calls, []);
  state.verified = false;
  assert.equal((await POST(loginRequest())).status, 401);
  assert.deepEqual(state.calls, ["verify"]);
  state.verified = true;
  state.calls = [];
  assert.equal((await POST(loginRequest())).status, 401);
  assert.deepEqual(state.calls, ["verify", ["rbac", "fixture-user"]]);
  state.calls = [];
  state.user = { id: "fixture-user", roles: ["factory_user"], modules: ["dashboard"] };
  const response = await POST(loginRequest());
  assert.equal(response.status, 200);
  assert.deepEqual(state.calls, ["verify", ["rbac", "fixture-user"], "session"]);
  assert.equal(response.cookies.get("ionflow_platform_session")?.maxAge, 0);
  const session = response.cookies.get("ionflow_factory_session");
  assert.equal(session?.httpOnly, true);
  assert.equal(session?.sameSite, "strict");
});

test("local development retains request-origin and CSRF validation", () => {
  process.env.NODE_ENV = "development";
  delete process.env.FACTORY_APP_ORIGIN;
  const local = "http://localhost:3000";
  const request = loginRequest(local, {}, local);
  assert.doesNotThrow(() => assertTrustedAuthRequest(request));
  assert.doesNotThrow(() => assertCsrf(request));
  assert.throws(() => assertTrustedAuthRequest(loginRequest(browserOrigin, {}, local)), denied);
});

test("login without a code keeps original dashboard, order reads and public branding", async () => {
  state.legacy = true;
  try {
    state.user = { id: "1", roles: ["factory_user"], modules: ["dashboard", "production_orders"] };
    const response = await POST(loginRequest());
    state.cookie = response.cookies.get("ionflow_factory_session").value;
    assert.equal(state.cookie, "synthetic-session");
    const request = new NextRequest(browserOrigin + "/api/dashboard?from=2026-01-01&to=2026-01-02", {
      headers: { cookie: "ionflow_factory_session=" + state.cookie },
    });
    const result = await dashboard(request);
    assert.equal(result.status, 200);
    const { data } = await result.json();
    assert.deepEqual(data.failed, []);
    assert.equal(data.totals.orders, 1);
    assert.equal((await (await orders(request)).json()).data.schema, "original_test");
    const brand = await (await branding(new NextRequest(browserOrigin))).json();
    assert.equal(brand.branding.factoryName, "Original");
    assert.equal(brand.version, "2");
    assert.ok(!state.calls.some(call => Array.isArray(call) && call[0] === "tenant"));
  } finally {
    delete state.cookie;
    delete state.legacy;
  }
});

test("login binds the tenant and dashboard rejects switched tabs, forged cookies and legacy fallback", async () => {
  const previous = process.env.FACTORY_SESSION_KEY;
  const request = (fields) => loginRequest(undefined, {}, undefined, fields);
  const fields = { factoryCode: factory.code, email: "spoofed", roles: ["factory_admin"] };
  const get = (value, suffix = "") => new NextRequest(browserOrigin + "/api/dashboard?from=2026-01-01&to=2026-01-02" + suffix,
    { headers: { cookie: "ionflow_factory_session=" + value } });
  const match = "&factoryId=" + factory.id;
  try {
    process.env.FACTORY_SESSION_KEY = randomBytes(32).toString("hex");
    assert.equal((await POST(request(fields))).status, 401);
    assert.ok(!state.calls.includes("session"));
    state.user = { id: "1", roles: ["factory_user"], modules: ["dashboard"], firebaseUid: "private" };
    assert.equal((await POST(request({factoryCode: null}))).status, 400);
    assert.equal((await POST(request({factoryId: factory.id}))).status, 400);
    assert.equal((await POST(request({factoryCode: "BAD"}))).status, 401);
    const response = await POST(request(fields));
    assert.equal(response.status, 200);
    const cookie = response.cookies.get("ionflow_factory_session");
    assert.ok(cookie.secure && cookie.httpOnly && cookie.sameSite === "strict");
    assert.ok(!cookie.value.includes("synthetic-session"));
    state.cookie = cookie.value;
    const body = await response.json();
    assert.deepEqual(body.factory, factory);
    assert.deepEqual(body.user.roles, ["factory_user"]);
    assert.ok(!JSON.stringify(body).includes("private"));
    assert.deepEqual(await (await me(get(cookie.value))).json(), body);
    assert.equal((await me(get(cookie.value, "&factoryId=other"))).status, 400);
    assert.equal((await branding(get(cookie.value, "&factoryId=other"))).status, 400);
    const brand = await (await branding(get(cookie.value))).json();
    assert.equal(brand.branding.factoryName, factory.name);
    const ok = await dashboard(get(cookie.value, match));
    assert.equal(ok.status, 200);
    assert.equal(ok.headers.get("cache-control"), "no-store");
    assert.equal((await ok.json()).data.totals.orders, null);
    const { readCurrentFactoryUser } = await import(serverAuth);
    assert.equal(await readCurrentFactoryUser(), null);
    for (const suffix of ["", "&factoryId=other", match + match]) {
      assert.equal((await dashboard(get(cookie.value, suffix))).status, 403);
    }
    assert.equal((await dashboard(get("synthetic-session", match))).status, 403);
    assert.equal((await dashboard(get(cookie.value + "x", match))).status, 401);
    const tampered = cookie.value.slice(0, 30) + (cookie.value[30] === "A" ? "B" : "A") + cookie.value.slice(31);
    assert.equal((await dashboard(get(tampered, match))).status, 401);
    assert.ok(!state.calls.some(call => Array.isArray(call) && call[0] === "rbac"));
    assert.equal((await orders(get(cookie.value, match))).status, 403);
    state.user.modules = ["production_orders"];
    process.env.FACTORY_SERVICES_ENABLED = "true";
    assert.equal((await orders(get(cookie.value, match))).status, 403);
    state.hubConnected = true;
    assert.equal((await orders(get(cookie.value, "&factoryId=other"))).status, 403);
    const ordersResponse = await orders(get(cookie.value, match));
    assert.equal(ordersResponse.status, 200);
    assert.equal((await ordersResponse.json()).data.schema, "factory_test");
    assert.equal((await changeOrder(loginRequest())).status, 401);
    state.user.modules = [];
    assert.equal((await dashboard(get(cookie.value, match))).status, 403);
    state.user = null;
    assert.equal((await me(get(cookie.value))).status, 403);
    assert.equal((await branding(get(cookie.value))).status, 403);
    delete process.env.FACTORY_SESSION_KEY;
    assert.equal((await dashboard(get(cookie.value, match))).status, 503);
  } finally {
    delete state.cookie;
    if (previous === undefined) delete process.env.FACTORY_SESSION_KEY;
    else process.env.FACTORY_SESSION_KEY = previous;
  }
});

test("scoped order POST verifies origin, CSRF, exact factory and write permission before scheduling delivery", async () => {
  const previous = process.env.FACTORY_SESSION_KEY;
  process.env.FACTORY_SESSION_KEY = randomBytes(32).toString("hex");
  try {
    const { sealFactorySession } = await import(session);
    state.cookie = sealFactorySession(factory.id, "synthetic-session");
    const key = "efefefef-eeee-4000-8000-eeeeeeeeeeee";
    const orderId = "10101010-0000-4000-8000-111111111111";
    const path = "?factoryId=" + factory.id;
    const post = (query=path, headers={}) => changeOrder(new NextRequest(browserOrigin+"/api/sales-hub/orders"+query,{
      method: "POST",
      headers: { origin: browserOrigin, "content-type": "application/json", "x-csrf-token": csrf,
        cookie: "ionflow_factory_session=" + state.cookie + "; ionflow_factory_csrf=" + csrf,
        "idempotency-key": key, ...headers },
      body: JSON.stringify({ id: orderId, status: "วัตถุดิบพร้อม", expectedVersion: "hub:fixture" }),
    }));
    state.user = { id: "1", modules: ["production_orders"], roles: ["factory_user"] };
    assert.equal((await post(path, { origin: attackerOrigin })).status,403);
    assert.equal((await post(path, { "x-csrf-token": "" })).status,403);
    assert.equal((await post("")).status,403);
    assert.equal((await post("?factoryId=another")).status,403);
    assert.equal((await post(path + "&factoryId=" + factory.id)).status,403);
    assert.equal((await post()).status,403);
    assert.equal(state.after,undefined);
    state.user.canChangeOrders = true;
    process.env.FACTORY_SERVICES_ENABLED = "true";
    assert.equal((await post()).status,403);
    assert.equal(state.after,undefined);
    state.hubConnected = true;
    state.user.canChangeOrders = false;
    assert.equal((await post()).status,403);
    state.user.canChangeOrders = true;
    const response = await post();
    assert.equal(response.status,200);
    assert.deepEqual(await response.json(), { ok:true, id:orderId, eventId:key });
    assert.equal(state.calls.some(c=>c[0]==="flush"),false);
    await state.after();
    assert.deepEqual(state.calls.at(-1),["flush",factory.id,orderId]);
  } finally {
    delete state.cookie;
    delete state.after;
    if(previous === undefined) delete process.env.FACTORY_SESSION_KEY;
    else process.env.FACTORY_SESSION_KEY = previous;
  }
});

test("outbox GET and POST require a scoped cookie and POST enforces origin, CSRF and bounded JSON", async () => {
  const requests = [];
  const service = asModule(`
    export const received=[];
    export async function inspectOutbox(cookie,id){received.push(["get",id]);return {events:[]}}
    export async function retryOutbox(cookie,id,key,body){received.push(["post",id,key,body]);return {eventId:body.eventId}}
  `);
  const { received } = await import(service);
  const { GET, POST } = await import(compile("app/api/factories/[factoryId]/outbox/route.ts", {
    "@/src/server/auth/auth-http": http,
    "@/src/server/auth/auth-service": auth,
    "@/src/server/factory-runtime/session.ts": session,
    "@/src/server/sales-hub/contract": compile("src/server/sales-hub/contract.ts", { "./errors.ts": hubErrors }),
    "@/src/server/sales-hub/errors": hubErrors,
    "@/src/server/sales-hub/outbox-recovery.ts": service,
  }));
  const context = { params: Promise.resolve({factoryId: factory.id}) };
  const url = browserOrigin + "/api/factories/" + factory.id + "/outbox";
  const key = "efefefef-eeee-4000-8000-eeeeeeeeeeee";
  const data = {eventId: "10101010-0000-4000-8000-111111111111", version: "123"};
  const headers = { origin: browserOrigin, "content-type": "application/json", "x-csrf-token": csrf,
    cookie: "ionflow_factory_session=factory1_fixture; ionflow_factory_csrf=" + csrf, "idempotency-key": key };
  const post = (extra={},body=JSON.stringify(data)) => POST(new NextRequest(url, {
    method:"POST", headers:{...headers,...extra}, body,
  }), context);
  assert.equal((await GET(new NextRequest(url), context)).status, 401);
  assert.equal((await post({origin:attackerOrigin})).status,403);
  assert.equal((await post({"x-csrf-token":""})).status,403);
  assert.equal((await post({cookie:"ionflow_factory_session=legacy; ionflow_factory_csrf=" + csrf})).status,401);
  assert.equal((await post({}, "a".repeat(2049))).status,413);
  assert.deepEqual(received, []);
  const response=await GET(new NextRequest(url,{headers}),context);
  assert.equal(response.status,200);
  assert.match(response.headers.get("cache-control"),/no-store/);
  assert.equal((await post()).status,202);
  requests.push(["get",factory.id], ["post",factory.id,key,data]);
  assert.deepEqual(received,requests);
});

test("business module requests check scope, RBAC, flags and write boundaries before dispatch", async () => {
  const runtime = asModule(`
    import {state} from ${JSON.stringify(doubles)};
    import {FactoryAuthError} from ${JSON.stringify(auth)};
    export async function withBusinessSession(session,id,write,work){
      if(session!=="factory1_"+id)throw new FactoryAuthError("ACCESS_DENIED",403);
      return work({user:state.user});
    }
    export async function GET(){state.calls.push("handler");return Response.json({ok:true})}
    export const POST=GET;
  `);
  const entry=await import(compile("app/api/factories/[factoryId]/modules/[...path]/route.ts",{
    "@/src/server/auth/auth-http":http, "@/src/server/auth/auth-service":auth,
    "@/src/server/auth/auth-boundary":boundary, "@/src/server/factory-runtime/session":session,
    "@/src/server/factory-runtime/business":runtime,
    "@/src/lib/business-modules":compile("src/lib/business-modules.ts"),
    "@/app/api/settings/masters/route":runtime, "@/app/api/admin/access/route":runtime,
  }));
  const id="11111111-1111-4111-8111-111111111111";
  const call=(name,method="GET",sid="factory1_"+id,headers={})=>entry[method](new NextRequest(
    browserOrigin+"/api/factories/"+id+"/modules/"+name,{method,headers:{
    cookie:"ionflow_factory_session="+sid+"; ionflow_factory_csrf="+csrf,origin:browserOrigin,
    "x-csrf-token":csrf,"content-type":"application/json",...headers,
  }}),{params:Promise.resolve({factoryId:id,path:name.split("?")[0].split("/")})});
  const master="settings/masters";
  state.user={roles:[],modules:["dashboard"]};
  for(const [path,status] of [[master,403],[master+"?schema=other",400],["internal/hub",404],["stock/raw-material-codes",403],["admin/access",403]])
    assert.equal((await call(path)).status,status,path);
  assert.equal((await call(master,"GET","legacy")).status,401);
  assert.equal((await call(master,"GET","factory1_other")).status,403);
  state.user={roles:["factory_admin"],modules:["bom"]};
  assert.equal((await call(master,"POST")).status,403);
  state.user.modules=["settings"];
  for(const headers of [{"x-csrf-token":"bad"},{origin:attackerOrigin}])
    assert.equal((await call(master,"POST",undefined,headers)).status,403);
  const prior=process.env.FACTORY_SERVICES_ENABLED;
  process.env.FACTORY_SERVICES_ENABLED="false";
  try {
    assert.equal((await call("sales-hub/documents","POST")).status,503);
    assert.equal((await call("warehouse-receipt-images")).status,503);
  } finally {
    if(prior===undefined)delete process.env.FACTORY_SERVICES_ENABLED;else process.env.FACTORY_SERVICES_ENABLED=prior;
  }
  assert.deepEqual(state.calls,[]);
  assert.equal((await call(master,"POST")).status,200);
  state.user={roles:[],modules:["bom"]};
  const response=await call(master);
  assert.equal(response.status,200);
  assert.match(response.headers.get("cache-control"),/private, no-store/);
  assert.deepEqual(state.calls,["handler","handler"]);
});

test("WIP balances wait for a request before handling auth and stock errors", () => {
  const path = "app/api/stock/wip-ff/balances/route.ts";
  const source = ts.createSourceFile(path, readFileSync(path, "utf8"), ts.ScriptTarget.Latest);
  const get = source.statements.find((s) => ts.isFunctionDeclaration(s) && s.name?.text === "GET");
  const [wait, handler] = get.body.statements;
  assert.equal(wait.getText(source), "await connection();");
  assert.ok(ts.isTryStatement(handler));
  assert.match(handler.tryBlock.getText(source), /readCurrentFactoryUser\(\)[\s\S]*requireFactoryModule\(user, moduleKey\)[\s\S]*withStockWriteTransaction/);
});

test("material issues keep a client entry point for both server pages", () => {
  const path = "src/features/material-issues/material-issue-workspace";
  for (const page of [
    "app/(factory)/material-issues/page.tsx",
    "app/factories/[factoryId]/[...path]/page.tsx",
  ]) {
    assert.ok(readFileSync(page, "utf8").includes(`@/${path}`), page);
  }
  const source = ts.createSourceFile(
    path + ".tsx", readFileSync(path + ".tsx", "utf8"), ts.ScriptTarget.Latest,
  );
  const first = source.statements[0];
  assert.ok(ts.isExpressionStatement(first) && ts.isStringLiteral(first.expression));
  assert.equal(first.expression.text, "use client");
});

test("business URLs bind images, imports and navigation to the current tab",async()=>{
  const {moduleUrl,businessHref}=await import("../src/lib/factory-path.ts");
  const {modulePage,businessModules}=await import("../src/lib/business-modules.ts");
  const prefix="/factories/11111111-1111-4111-8111-111111111111";
  for(const path of ["/api/material-issues/stock?type=products","/api/production-pending-packing?year=2026","/api/stock/products","/api/sample-submission-log/attachments?attachmentId=123","/api/warehouse-receipt-images?documentNo=a%2Fb"]){
    assert.equal(moduleUrl(path,prefix+"/pr"),"/api"+prefix+"/modules/"+path.slice(5));
    assert.equal(moduleUrl(path,"/pr"),path);
    assert.throws(()=>moduleUrl(path,"/factories/missing/pr"));
  }
  for (const [api, file] of [
    ["material-issues/stock","src/features/material-issues/use-material-issue-stock.ts"],
    ["production-pending-packing","src/features/production_pending_packing/production_pending_packing_workspace.tsx"],
  ]) {
    assert.match(readFileSync(file,"utf8"), /await businessFetch\(/);
    assert.ok(readFileSync("app/api/factories/[factoryId]/modules/[...path]/route.ts","utf8").includes('["'+api+'", () => import("@/app/api/'+api+'/route")]'));
  }
  const stockPath="/api/packaging-documents?kind=packing_summary_stock_products";
  const picker=readFileSync("src/features/packing-summary/packing-summary-stock-product-modal.tsx","utf8");
  assert.match(picker,/await businessFetch\(\s*"\/api\/packaging-documents\?kind=packing_summary_stock_products"/);
  assert.equal(moduleUrl(stockPath,prefix+"/packing-summary"),"/api"+prefix+"/modules/packaging-documents?kind=packing_summary_stock_products");
  assert.equal(moduleUrl(stockPath,"/packing-summary"),stockPath);
  assert.equal(businessHref("/pr/new",prefix+"/pr"),prefix+"/pr/new");
  assert.equal(modulePage(["pr","123","edit"]),"pr");
  assert.equal(modulePage(["settings","admin"]),undefined);
  assert.equal(modulePage(["repair-requests"]),undefined);
  const page=readFileSync("app/factories/[factoryId]/[...path]/page.tsx","utf8");
  for(const [path,key] of businessModules){
    assert.equal(modulePage([path]),key);
    if(path!=="dashboard")assert.ok(page.includes(JSON.stringify(path)),path);
  }
});

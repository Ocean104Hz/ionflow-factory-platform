import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { beforeEach, test } from "node:test";

// Node 24, as used by the project's Dockerfile. Execute the actual platform
// modules with deterministic request, Firebase, and PostgreSQL boundaries.
const asModule = (code) => `data:text/javascript,${encodeURIComponent(code)}`;
function compile(path, imports = {}) {
  let source = stripTypeScriptTypes(
    readFileSync(new URL(`../${path}`, import.meta.url), "utf8"),
    { mode: "transform" },
  ).replace(/import "server-only";/, "");
  for (const [specifier, url] of Object.entries(imports)) {
    const key = JSON.stringify(specifier);
    assert.ok(source.includes(key), `${path}: ${specifier}`);
    source = source.replaceAll(key, JSON.stringify(url));
  }
  return asModule(source);
}

const authService = compile("src/server/auth/auth-service.ts");
const boundary = compile("src/server/auth/auth-boundary.ts", {
  "./auth-service.ts": authService,
});
const next = asModule(`
  export const NextResponse = {
    json(body, options) {
      const response = Response.json(body, options);
      const values = new Map();
      response.cookies = {
        set(name, value, options) { values.set(name, { value, ...options }); },
        get(name) { return values.get(name); },
      };
      return response;
    },
  };
`);
const authHttp = compile("src/server/auth/auth-http.ts", {
  "next/server": next,
  "./auth-service.ts": authService,
  "./auth-boundary.ts": boundary,
});
const doubles = asModule(`
  import { FactoryAuthError } from ${JSON.stringify(authService)};
  export const state = { calls: [] };
  export async function connection() { state.calls.push("connection"); }
  export async function cookies() {
    return { get(name) {
      if (name !== "ionflow_platform_session") throw Error("unexpected cookie");
      return state.session ? { value: state.session === "scoped" ? "factory1_fixture" : "fixture-session" } : undefined;
    } };
  }
  export function redirect(path) {
    throw Object.assign(new Error("fixture redirect"), { path });
  }
  export async function verifyFirebaseSessionCookie() {
    state.calls.push("verify");
    if (state.revoked) throw new FactoryAuthError("INVALID_CREDENTIALS", 401);
    if (state.identityUnavailable) throw new FactoryAuthError("AUTH_UNAVAILABLE", 503);
    return {iat:1,exp: state.longSession ? 28802 : 28801, uid: "fixture-uid", email: "admin@example.test", email_verified: state.verifiedEmail };
  }
  export async function verifyFirebaseIdToken() {
    state.calls.push("verify-id");
    if (state.revoked) throw new FactoryAuthError("INVALID_CREDENTIALS", 401);
    return { uid: "fixture-uid", email: "admin@example.test", email_verified: state.verifiedEmail };
  }
  export async function createFirebaseSessionCookie(idToken, expiresIn) {
    state.calls.push(["create-session", expiresIn]);
    return "synthetic-session";
  }
  export async function resolveFactoryAdmin(email) {
    state.calls.push(["resolve", email]);
    if (state.lookupFails) throw new FactoryAuthError("IDENTITY_EMAIL_NOT_VERIFIED",400);
    return { uid:"resolved-admin", email };
  }
  export async function withPlatformTransaction(callback, mode) {
    state.calls.push(["transaction", mode]);
    if (state.databaseUnavailable) throw new Error("fixture database outage");
    return callback({ async query(sql, params) {
      if (sql.includes("platform_admin.set_factory_suspended")) {
        state.calls.push(["suspension", params]);
        return {rows:[{changed:state.changed}]};
      }
      if (sql.includes("FROM platform_admin.platform_admins")) {
        state.calls.push(["check-admin", params, sql]);
        return { rows: state.activeAdmin ? [{
          firebase_uid: "fixture-uid",
          email: "admin@example.test",
          display_name: "Fixture",
        }] : [] };
      }
      if (sql.includes("FROM platform_admin.factories")) {
        state.calls.push("list");
        return { rows: [{
          id: "fixture-factory", code: "FF", name: "Fixture", company: null,
          location: null, admin_email: null, status: "ACTIVE",
          created_at: new Date("2026-01-01T00:00:00Z"),
          updated_at: new Date("2026-01-01T00:00:00Z"),
        }] };
      }
      if (sql.includes("INSERT INTO platform_admin.factories")) {
        return { rows:[{ id:"factory",code:params[0],name:params[1],admin_email:params[4],
          status:"PROVISIONING",created_at:new Date(),updated_at:new Date() }] };
      }
      if (sql.replace(/\\s+/g," ").includes("INSERT INTO platform_admin.factory_provisioning_jobs"))
        return {rows:[{id:"job",status:"PENDING"}]};
      if (sql.includes("INSERT INTO platform_admin.factory_audit_logs")) {
        state.calls.push(["audit",params[1],JSON.parse(params[3])]);
        return {rows:[]};
      }
      throw Error("Unexpected query");
    } });
  }
`);
const { state } = await import(doubles);

const authorization = compile("src/server/platform-admin/authorization.ts", {
  "next/headers": doubles,
  "next/navigation": doubles,
  "next/server": doubles,
  "../factory-runtime/session.ts": compile("src/server/factory-runtime/session.ts", {
    "../auth/auth-service.ts": authService,
    "../platform-admin/provisioning/factory-naming.ts": compile("src/server/platform-admin/provisioning/factory-naming.ts", {}),
  }),
  "../auth/auth-http.ts": authHttp,
  "../auth/auth-service.ts": authService,
  "../auth/firebase-admin.ts": doubles,
  "./database.ts": doubles,
});
const repository = compile("src/server/platform-admin/factory-repository.ts", {
  "./database.ts": doubles,
});
const service = compile("src/server/platform-admin/factory-service.ts", {
  "../auth/firebase-admin.ts": doubles,
  "./authorization.ts": authorization,
  "./factory-repository.ts": repository,
});
const { GET, POST, PATCH } = await import(compile("app/api/platform-admin/factories/route.ts", {
  "next/server": next,
  "@/src/server/platform-admin/factory-service.ts": service,
  "@/src/server/platform-admin/authorization.ts": authorization,
  "@/src/server/platform-admin/factory-repository.ts": repository,
  "@/src/server/auth/auth-http.ts": authHttp,
  "@/src/server/auth/auth-service.ts": authService,
  "@/src/server/auth/auth-boundary.ts": boundary,
}));
const { readCurrentPlatformAdmin, requireAuthenticatedPlatformAdmin } = await import(authorization);
const { POST: login } = await import(compile("app/api/platform-admin/auth/login/route.ts", {
  "next/server": next,
  "@/src/server/auth/auth-service.ts": authService,
  "@/src/server/auth/auth-http.ts": authHttp,
  "@/src/server/auth/firebase-admin.ts": doubles,
  "@/src/server/platform-admin/database.ts": doubles,
}));

beforeEach(() => {
  Object.assign(state, {
    calls: [], longSession:false, session: true, revoked: false, verifiedEmail: true,
    activeAdmin: true, databaseUnavailable: false, identityUnavailable: false, lookupFails:false,
  });
});

const redirected = (error) => error.path === "/admin/login";

test("active Super Admin is authorized by verified UID and active registry membership", async () => {
  const admin = await requireAuthenticatedPlatformAdmin();
  assert.equal(admin.firebaseUid, "fixture-uid");
  assert.deepEqual(state.calls.slice(0, 3), ["connection", "verify", ["transaction", "read"]]);
  const [, params, sql] = state.calls[3];
  assert.deepEqual(params, ["fixture-uid"]);
  assert.match(sql, /WHERE firebase_uid = \$1\s+AND is_active = true/);
});

test("no session, revoked session, and unverified email redirect to platform login", async () => {
  for (const flags of [
    { longSession:true }, { session: false }, { session: "scoped" }, { revoked: true }, { verifiedEmail: false },
  ]) {
    Object.assign(state, { longSession:false, session: true, revoked: false, verifiedEmail: true, calls: [] }, flags);
    assert.equal(await readCurrentPlatformAdmin(), null);
    await assert.rejects(requireAuthenticatedPlatformAdmin(), redirected);
    assert.ok(!state.calls.some((call) => Array.isArray(call) && call[0] === "transaction"));
  }
});

test("ordinary factory user or inactive admin cannot access the platform", async () => {
  state.activeAdmin = false;
  assert.equal(await readCurrentPlatformAdmin(), null);
  await assert.rejects(requireAuthenticatedPlatformAdmin(), redirected);
  assert.ok(!state.calls.includes("list"));
});

test("identity and DB outages fail closed rather than returning the protected page", async () => {
  state.identityUnavailable = true;
  await assert.rejects(readCurrentPlatformAdmin(), (error) => error.status === 503);
  await assert.rejects(requireAuthenticatedPlatformAdmin(), (error) => error.status === 503);
  state.identityUnavailable = false;
  state.databaseUnavailable = true;
  await assert.rejects(readCurrentPlatformAdmin(), /fixture database outage/);
  await assert.rejects(requireAuthenticatedPlatformAdmin(), /fixture database outage/);
  assert.ok(!state.calls.includes("list"));
});

test("GET returns registry data only after successful authorization", async () => {
  const response = await GET();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  const data = await response.json();
  assert.equal(data.ok, true);
  assert.equal(data.factories[0].code, "FF");
  assert.deepEqual(state.calls.slice(0, 3), ["connection", "verify", ["transaction", "read"]]);
  assert.equal(state.calls.at(-1), "list");
});

test("GET distinguishes 401, 403, and unavailable 503 with no registry read", async (t) => {
  t.mock.method(console, "error", () => {});
  for (const [flags, expected] of [
    [{ session: false }, 401],
    [{ revoked: true }, 401],
    [{ verifiedEmail: false }, 401],
    [{ activeAdmin: false }, 403],
    [{ databaseUnavailable: true }, 503],
    [{ identityUnavailable: true }, 503],
  ]) {
    Object.assign(state, {
      session: true, revoked: false, verifiedEmail: true, activeAdmin: true,
      databaseUnavailable: false, identityUnavailable: false, calls: [],
    }, flags);
    const response = await GET();
    assert.equal(response.status, expected);
    assert.equal(response.headers.get("cache-control"), "no-store");
    const data = await response.json();
    assert.equal(data.ok, false);
    assert.equal(data.error, expected === 503 ? "PLATFORM_UNAVAILABLE" : "PLATFORM_ACCESS_DENIED");
    assert.ok(!state.calls.includes("list"));
  }
});

function createRequest(csrf = "a".repeat(43), origin = "http://localhost:3001", path = "/api/platform-admin/factories", body = { code: "FF", name: "Fixture" }) {
  const request = new Request(`http://localhost:3001${path}`, {
    method: "POST",
    headers: {
      origin,
      "content-type": "application/json",
      "x-csrf-token": csrf,
    },
    body: JSON.stringify(body),
  });
  request.cookies = { get: () => ({ value: "a".repeat(43) }) };
  return request;
}

test("POST cannot create factories without a valid request boundary and Super Admin", async () => {
  const previous = process.env.NODE_ENV;
  process.env.NODE_ENV = "development";
  try {
    for (const request of [createRequest("bad"), createRequest("a".repeat(43), "https://other.example")]) {
      assert.equal((await POST(request)).status, 403);
    }
    assert.deepEqual(state.calls, []);
    state.session = false;
    assert.equal((await POST(createRequest())).status, 401);
    state.session = true;
    state.activeAdmin = false;
    assert.equal((await POST(createRequest())).status, 403);
    assert.ok(state.calls.every((call) => !Array.isArray(call) || call[1] !== "write"));
  } finally {
    if (previous === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previous;
  }
});

test("factory creation pins the verified Firebase UID and ignores caller-supplied roles and UID",async()=>{
  const previous=process.env.NODE_ENV;
  process.env.NODE_ENV="development";
  const request=()=>createRequest(undefined,undefined,undefined,{code:"XX",name:"Fixture",adminEmail:"ADMIN@example.test",adminUid:"forged",role:"owner"});
  try{
    assert.equal((await POST(createRequest())).status,400);
    state.lookupFails=true;
    assert.equal((await POST(request())).status,400);
    assert.ok(!state.calls.some(c=>c[1]==="write"));
    state.lookupFails=false;
    assert.equal((await POST(request())).status,201);
    const [,actor,details]=state.calls.find(c=>c[0]==="audit");
    assert.equal(actor,"fixture-uid");
    assert.equal(details.adminUid,"resolved-admin");
    assert.equal(details.adminEmail,"admin@example.test");
    assert.equal(details.role,undefined);
  }finally{
    if(previous===undefined)delete process.env.NODE_ENV;
    else process.env.NODE_ENV=previous;
  }
});

test("platform login requires request gates, verified email and active admin before session creation", async () => {
  const previous = process.env.NODE_ENV;
  process.env.NODE_ENV = "development";
  const request = (csrf = "a".repeat(43), origin = "http://localhost:3001") =>
    createRequest(csrf, origin, "/api/platform-admin/auth/login", { idToken: "synthetic-id-token" });
  try {
    assert.equal((await login(request("bad"))).status, 403);
    assert.equal((await login(request("a".repeat(43), "https://other.example"))).status, 403);
    assert.deepEqual(state.calls, []);
    for (const flags of [
      { revoked: true }, { verifiedEmail: false }, { activeAdmin: false },
    ]) {
      Object.assign(state, { revoked: false, verifiedEmail: true, activeAdmin: true, calls: [] }, flags);
      const response = await login(request());
      assert.equal(response.status, 401);
      assert.equal(response.cookies.get("ionflow_platform_session"), undefined);
      assert.ok(!state.calls.some((call) => Array.isArray(call) && call[0] === "create-session"));
    }
    Object.assign(state, { revoked: false, verifiedEmail: true, activeAdmin: true, calls: [] });
    const response = await login(request());
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.equal((await response.json()).redirectTo, "/admin/factories");
    assert.deepEqual(state.calls.at(-1), ["create-session", 8 * 60 * 60 * 1000]);
    assert.equal(response.cookies.get("ionflow_factory_session").maxAge,0);
    const session = response.cookies.get("ionflow_platform_session");
    assert.equal(session.httpOnly, true);
    assert.equal(session.sameSite, "strict");
  } finally {
    if (previous === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previous;
  }
});

test("factories page preserves its server-only guard and does not protect the login page", () => {
  const page = readFileSync(new URL("../app/(platform-admin)/admin/factories/page.tsx", import.meta.url), "utf8");
  const login = readFileSync(new URL("../app/(platform-admin)/admin/login/page.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(page, /["']use client["']/);
  assert.match(page, /<Suspense\b/);
  assert.match(page, /await readCurrentPlatformAdmin\(\);\s*if \(!admin\) \{\s*redirect\("\/admin\/login"\);\s*\}\s*return <FactoryManagementClient\s*\/>/);
  assert.doesNotMatch(login, /requireAuthenticatedPlatformAdmin|readCurrentPlatformAdmin/);
});

test("PATCH checks origin, CSRF, Super Admin and version before suspension",async()=>{
  const old=process.env.NODE_ENV;
  process.env.NODE_ENV="development";
  try {
    const id="11111111-1111-4111-8111-111111111111";
    const updatedAt="2026-12-27T00:00:00.000Z";
    const body={id,suspended:true,updatedAt};
    const patch=(data=body,csrf,origin)=>PATCH(createRequest(csrf,origin,undefined,data));
    assert.equal((await patch(body,"bad")).status,403);
    assert.equal((await patch(body,undefined,"https://other.example")).status,403);
    state.activeAdmin=false;
    assert.equal((await patch()).status,403);
    state.activeAdmin=true;
    assert.equal((await patch({...body,uid:"forged"})).status,400);
    assert.equal((await patch({...body,updatedAt:"invalid"})).status,400);
    assert.equal(state.calls.some(c=>c[0]==="suspension"),false);
    state.changed=false;
    assert.equal((await patch()).status,409);
    state.changed=true;
    assert.equal((await patch()).status,200);
    assert.deepEqual(state.calls.at(-1),["suspension",[id,"fixture-uid",true,updatedAt]]);
  } finally {
    if(old===undefined)delete process.env.NODE_ENV;else process.env.NODE_ENV=old;
  }
});

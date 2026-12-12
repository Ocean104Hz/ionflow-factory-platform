import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import pg from "pg";
import { findFactoryUserByUid } from "../src/server/auth/access-repository.ts";
import { createMembershipGuards } from "../src/server/factories/membership.ts";

const dir = process.env.REGISTRY_TEST_PGDATA;
const password = process.env.REGISTRY_TEST_PASSWORD;
const config = { host: "127.0.0.1", port: 59637, database: "production",
  user: "foliar_fertilizer_owner", password, ssl: false, connectionTimeoutMillis: 3000 };
let owner;
let runtime;
let role;
let admin;
const denied = { status: 403 };

before(async () => {
  assert.ok(dir && password && path.dirname(dir) === path.resolve(tmpdir()));
  assert.match(path.basename(dir), /^registry-test-[0-9a-f-]{36}$/);
  assert.equal(globalThis.foliarAccessPool, undefined);
  owner = new pg.Client(config);
  await owner.connect();
  const { rows: [identity] } = await owner.query(
    "SELECT current_setting('data_directory') AS dir,to_regnamespace('foliar_fertilizer') AS existing");
  assert.equal(path.resolve(identity.dir), dir);
  assert.equal(identity.existing, null);
  await owner.query("CREATE ROLE foliar_fertilizer_app; CREATE SCHEMA foliar_fertilizer");
  for (const migration of ["0001_foliar_fertilizer_access", "0030_company_factory_foundation", "0031_factory_membership"]) {
    await owner.query(await readFile(new URL("../migrations/" + migration + ".up.sql", import.meta.url), "utf8"));
  }
  // Exercise the existing session lookup and the scoped repository against the same real pool.
  runtime = new pg.Pool({ ...config, options: "-c role=foliar_fertilizer_app -c search_path=pg_catalog" });
  assert.equal((await runtime.query("SELECT current_user")).rows[0].current_user, "foliar_fertilizer_app");
  globalThis.foliarAccessPool = runtime;
  admin = (await owner.query("SELECT id FROM foliar_fertilizer.app_roles WHERE code='factory_admin'")).rows[0].id;
  await owner.query("ALTER TABLE foliar_fertilizer.app_users ALTER COLUMN id RESTART WITH 9007199254740993");
  await owner.query("ALTER TABLE foliar_fertilizer.app_roles ALTER COLUMN id RESTART WITH 9007199254740993");
  role = (await owner.query("INSERT INTO foliar_fertilizer.app_roles(code,name) VALUES ('buyer','Buyer') RETURNING id")).rows[0].id;
  await owner.query("INSERT INTO foliar_fertilizer.app_role_modules(role_id,module_key) VALUES ($1,'pr')", [role]);
});
after(async () => {
  if (globalThis.foliarAccessPool === runtime) delete globalThis.foliarAccessPool;
  await runtime?.end();
  await owner?.end();
});

async function user(global = true) {
  const uid = crypto.randomUUID();
  const { rows: [{ id }] } = await owner.query(
    "INSERT INTO foliar_fertilizer.app_users(firebase_uid,email,display_name) VALUES ($1,$2,'Test') RETURNING id",
    [uid, uid + "@example.test"]);
  if (global) await owner.query("INSERT INTO foliar_fertilizer.app_user_roles(user_id,role_id) VALUES ($1,$2)", [id, admin]);
  return { id, uid };
}

const assign = (id, factory, roleId) => owner.query(
  "INSERT INTO foliar_fertilizer.user_factory_roles(user_id,factory_id,role_id) VALUES ($1,$2,$3)", [id, factory, roleId]);
const join = (id, factory) => owner.query(
  "INSERT INTO foliar_fertilizer.user_factory_access(user_id,factory_id) VALUES ($1,$2)", [id, factory]);
const activate = (id, factory) => owner.query(
  "UPDATE foliar_fertilizer.user_factory_access SET is_active=true WHERE user_id=$1 AND factory_id=$2", [id, factory]);

async function fixture() {
  const { id, uid } = await user();
  const { rows: [{ id: company }] } = await owner.query(
    "INSERT INTO foliar_fertilizer.companies(code,name,status) VALUES ($1,'Test','ACTIVE') RETURNING id", [uid.toUpperCase()]);
  const { rows: [a,b] } = await owner.query(
    "INSERT INTO foliar_fertilizer.factories(company_id,code,name,status) VALUES ($1,$2,'Test','ACTIVE'),($1,$3,'Test','ACTIVE') RETURNING id",
    [company, "A-" + id, "B-" + id]);
  await join(id, a.id);
  await activate(id, a.id);
  await assign(id, a.id, role);
  const guards = createMembershipGuards(() => findFactoryUserByUid(uid));
  return { id, uid, company, a: a.id, b: b.id, guards };
}

test("empty registry keeps legacy sign-in and active global role requirement", async () => {
  const { uid } = await user();
  const identity = await findFactoryUserByUid(uid);
  assert.deepEqual(identity.roles, ["factory_admin"]);
  assert.deepEqual(await createMembershipGuards(async () => identity).listAuthorizedFactories(), []);
  assert.equal(await findFactoryUserByUid((await user(false)).uid), null);
});

test("only factory A is listed, no global admin fallback or forged selector", async () => {
  const { id, company, a, b, guards } = await fixture();
  assert.ok(BigInt(id) > BigInt(Number.MAX_SAFE_INTEGER));
  const context = await guards.requireScopedFactoryModule(a, "pr");
  assert.equal(context.userId, id);
  assert.equal(context.companyId, company);
  assert.equal(context.factoryCode, "A-" + id);
  assert.deepEqual(context.roles, ["buyer"]);
  assert.deepEqual(context.modules, ["pr"]);
  assert.deepEqual(await guards.listAuthorizedFactories(), [context]);
  await assert.rejects(guards.requireScopedFactoryRole(a, "factory_admin"), denied);
  await assert.rejects(guards.requireFactoryAccess(b), denied);
  await assert.rejects(guards.requireFactoryAccess(crypto.randomUUID()), denied);
  await assert.rejects(guards.requireFactoryAccess(JSON.parse(JSON.stringify(context))), denied);
  assert.throws(() => context.roles.push("factory_admin"), TypeError);
});

test("multiple factories, multiple roles, inactive default and role removal", async () => {
  const { id, a, b, guards } = await fixture();
  await join(id, b);
  await assign(id, b, admin);
  await assert.rejects(guards.requireFactoryAccess(b), denied);
  await activate(id, b);
  await assign(id, b, role);
  assert.equal((await guards.listAuthorizedFactories()).length, 2);
  assert.deepEqual((await guards.requireScopedFactoryRole(b, "factory_admin")).roles, ["buyer","factory_admin"]);
  await guards.requireScopedFactoryModule(b, "bom");
  await assert.rejects(guards.requireScopedFactoryModule(a, "bom"), denied);
  await assert.rejects(guards.requireScopedFactoryRole(a, "factory_admin"), denied);
  await owner.query("DELETE FROM foliar_fertilizer.user_factory_roles WHERE user_id=$1 AND factory_id=$2 AND role_id=$3", [id,b,admin]);
  await assert.rejects(guards.requireScopedFactoryModule(b, "bom"), denied);
});

test("PKs and foreign keys reject duplicates, invalid IDs and wrong membership", async () => {
  const { id, a, b } = await fixture();
  await assert.rejects(join(id,a), { code: "23505" });
  await assert.rejects(assign(id,a,role), { code: "23505" });
  await assert.rejects(assign(id,b,role), { code: "23503" });
  await assert.rejects(assign(id,a,"-1"), { code: "23503" });
  await assert.rejects(join("-1",b), { code: "23503" });
  await assert.rejects(join(id,crypto.randomUUID()), { code: "23503" });
});

test("revoking membership invalidates the next call even with a previous context", async () => {
  const { id, a, guards } = await fixture();
  const prior = await guards.requireFactoryAccess(a);
  await owner.query("UPDATE foliar_fertilizer.user_factory_access SET is_active=false WHERE user_id=$1", [id]);
  await assert.rejects(guards.requireFactoryAccess(prior.factoryId), denied);
  assert.deepEqual(await guards.listAuthorizedFactories(), []);
});

test("inactive user denied even if the session boundary still returns the old identity", async () => {
  const { id, uid, a } = await fixture();
  const identity = await findFactoryUserByUid(uid);
  await owner.query("UPDATE foliar_fertilizer.app_users SET is_active=false WHERE id=$1", [id]);
  await assert.rejects(createMembershipGuards(async () => identity).requireFactoryAccess(a), denied);
  assert.equal(await findFactoryUserByUid(uid), null);
});

test("inactive company and draft or inactive factory deny access", async () => {
  const { a, company, guards } = await fixture();
  for (const status of ["DRAFT","INACTIVE","ACTIVE"]) {
    await owner.query("UPDATE foliar_fertilizer.factories SET status=$1 WHERE id=$2", [status,a]);
    if (status !== "ACTIVE") await assert.rejects(guards.requireFactoryAccess(a), denied);
  }
  await guards.requireFactoryAccess(a);
  await owner.query("UPDATE foliar_fertilizer.companies SET status='INACTIVE' WHERE id=$1", [company]);
  await assert.rejects(guards.requireFactoryAccess(a), denied);
});

test("request identity changes and parallel calls never reuse a previous user's context", async () => {
  const left = await fixture();
  const right = await fixture();
  const ids = [left.uid, right.uid];
  const guards = createMembershipGuards(() => findFactoryUserByUid(ids.shift()));
  const [a,b] = await Promise.all([guards.requireFactoryAccess(left.a), guards.requireFactoryAccess(right.a)]);
  assert.equal(a.userId, left.id);
  assert.equal(b.userId, right.id);
  await assert.rejects(right.guards.requireFactoryAccess(left.a), denied);
});

test("runtime cannot insert, update or delete either membership table", async () => {
  const { id, b } = await fixture();
  for (const table of ["user_factory_access","user_factory_roles"]) {
    for (const op of ["DELETE FROM", "UPDATE"]) {
      const suffix = op === "UPDATE" ? " SET created_at=now()" : "";
      await assert.rejects(runtime.query(`${op} foliar_fertilizer.${table}${suffix} WHERE false`), { code: "42501" });
    }
  }
  await assert.rejects(runtime.query("INSERT INTO foliar_fertilizer.user_factory_access(user_id,factory_id) VALUES ($1,$2)", [id,b]), { code: "42501" });
  await assert.rejects(runtime.query("INSERT INTO foliar_fertilizer.user_factory_roles(user_id,factory_id,role_id) VALUES ($1,$2,$3)", [id,b,role]), { code: "42501" });
});

test("inactive module and role do not grant access", async () => {
  const { a, guards } = await fixture();
  try {
    await owner.query("UPDATE foliar_fertilizer.app_modules SET is_active=false WHERE module_key='pr'");
    await assert.rejects(guards.requireScopedFactoryModule(a,"pr"), denied);
    assert.deepEqual((await guards.requireFactoryAccess(a)).modules, []);
    await owner.query("UPDATE foliar_fertilizer.app_roles SET is_active=false WHERE id=$1", [role]);
    await assert.rejects(guards.requireFactoryAccess(a), denied);
  } finally {
    await owner.query("UPDATE foliar_fertilizer.app_roles SET is_active=true WHERE id=$1", [role]);
    await owner.query("UPDATE foliar_fertilizer.app_modules SET is_active=true WHERE module_key='pr'");
  }
});

test("real SQL permission failure is closed, without a cached fallback", async () => {
  const { a, guards } = await fixture();
  await guards.requireFactoryAccess(a);
  await owner.query("REVOKE SELECT ON foliar_fertilizer.user_factory_access FROM foliar_fertilizer_app");
  await assert.rejects(guards.requireFactoryAccess(a), { status: 503, message: "AUTH_UNAVAILABLE" });
});

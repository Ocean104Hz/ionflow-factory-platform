import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import pg from "pg";
import { findFactoryUserByUid } from "../src/server/auth/access-repository.ts";
import { createFactoryTransactions } from "../src/server/database/factory-transaction.ts";
import { readinessChecks } from "../src/server/factories/activation.ts";

const dir = process.env.REGISTRY_TEST_PGDATA;
const password = process.env.REGISTRY_TEST_PASSWORD;
const appPassword = crypto.randomUUID();
const config = { host:"127.0.0.1", port:59637, database:"production", ssl:false, connectionTimeoutMillis:3000 };
let owner, pool, a, b, alice, bob, contextA, contextB;
const denied = { status:403 };
const ready = Object.freeze(Object.fromEntries(readinessChecks.map(k => [k,true])));
const policy = async (_,mode) => ({
  readiness:ready,
  operation:{module:"pr", action:mode === "read" ? "fixture.view" : "fixture.edit",
    role:mode === "read" ? "fixture_reader" : "fixture_editor", mode},
});
const session = uid => () => findFactoryUserByUid(uid);
const boundary = uid => createFactoryTransactions(session(uid),policy);

async function changePool(max) {
  await pool?.end();
  pool = new pg.Pool({ ...config, max, user:"foliar_fertilizer_app", password:appPassword,
    options:"-c search_path=pg_catalog -c statement_timeout=5000" });
  globalThis.foliarAccessPool = pool;
}

before(async () => {
  assert.ok(dir && password && path.dirname(dir) === path.resolve(tmpdir()));
  assert.match(path.basename(dir), /^registry-test-[0-9a-f-]{36}$/);
  assert.equal(globalThis.foliarAccessPool, undefined);
  owner = new pg.Client({ ...config, user:"foliar_fertilizer_owner", password });
  await owner.connect();
  const { rows:[identity] } = await owner.query(
    "SELECT current_setting('data_directory') AS dir,to_regnamespace('foliar_fertilizer') AS existing");
  assert.equal(path.resolve(identity.dir),dir);
  assert.equal(identity.existing,null);
  // A new local login, with a random fixture-only password. No SET ROLE or owner pool.
  const { rows:[login] } = await owner.query(
    "SELECT format('CREATE ROLE foliar_fertilizer_app LOGIN PASSWORD %L',$1::text) AS ddl", [appPassword]);
  await owner.query(login.ddl);
  await owner.query("CREATE SCHEMA foliar_fertilizer");
  for (const file of ["0001_foliar_fertilizer_access","0030_company_factory_foundation","0031_factory_membership"]) {
    await owner.query(await readFile(new URL("../migrations/" + file + ".up.sql",import.meta.url),"utf8"));
  }
  await owner.query(await readFile(new URL("./fixtures/factory-isolation.sql",import.meta.url),"utf8"));
  ({rows:[a,b]} = await owner.query(`SELECT factory_id, id FROM foliar_fertilizer.isolation_header h
    ORDER BY (SELECT code FROM foliar_fertilizer.factories WHERE id=h.factory_id)`));
  await changePool(1);
  alice=boundary("alice");
  bob=boundary("bob");
  contextA=await alice.resolveFactoryContext(a.factory_id);
  contextB=await bob.resolveFactoryContext(b.factory_id);
});
after(async () => {
  if (globalThis.foliarAccessPool === pool) delete globalThis.foliarAccessPool;
  await pool?.end();
  await owner?.end();
});

async function checkClean() {
  const {rows:[state]} = await pool.query(`SELECT pg_backend_pid() pid,
    nullif(current_setting('ionflow.user_id',true),'') u,
    nullif(current_setting('ionflow.factory_id',true),'') f,
    nullif(current_setting('ionflow.company_id',true),'') c`);
  assert.deepEqual([state.u,state.f,state.c],[null,null,null]);
  return state.pid;
}
const allHeaders = db => db.query`SELECT * FROM foliar_fertilizer.isolation_header`;

test("non-owner runtime login, FORCE RLS on both fixtures, no context cannot read or write", async () => {
  const {rows} = await pool.query(`SELECT current_user=session_user AND NOT r.rolsuper AND NOT r.rolbypassrls
    AND c.relowner<>r.oid AND c.relrowsecurity AND c.relforcerowsecurity AS ok
    FROM pg_class c JOIN pg_roles r ON r.rolname=current_user
    WHERE c.oid IN ('foliar_fertilizer.isolation_header'::regclass,'foliar_fertilizer.isolation_detail'::regclass)`);
  assert.deepEqual(rows,[{ok:true},{ok:true}]);
  assert.equal((await pool.query("SELECT * FROM foliar_fertilizer.isolation_header")).rowCount,0);
  await assert.rejects(pool.query("INSERT INTO foliar_fertilizer.isolation_header(factory_id,document_no) VALUES ($1,'X')",[a.factory_id]),{code:"42501"});
});

test("invalid, empty and mismatched GUC values deny both operations", async () => {
  const client=await pool.connect();
  try {
    for (const [f,c,u] of [["",contextA.companyId,contextA.userId],["bad",contextA.companyId,contextA.userId],
      [a.factory_id,contextB.companyId,contextA.userId],[a.factory_id,contextA.companyId,"bad"],
      [a.factory_id,contextA.companyId,contextB.userId]]) {
      await client.query("BEGIN");
      try {
        await client.query("SELECT set_config('ionflow.factory_id',$1,true),set_config('ionflow.company_id',$2,true),set_config('ionflow.user_id',$3,true)",[f,c,u]);
        assert.equal((await client.query("SELECT * FROM foliar_fertilizer.isolation_header")).rowCount,0);
        await assert.rejects(client.query("INSERT INTO foliar_fertilizer.isolation_header(factory_id,document_no) VALUES ($1,'X')",[a.factory_id]),{code:"42501"});
      } finally { await client.query("ROLLBACK"); }
    }
  } finally { client.release(); }
});

test("invalid factory, unauthorized user, serialized context and swapped session denied", async () => {
  await assert.rejects(alice.resolveFactoryContext("invalid"),denied);
  await assert.rejects(alice.resolveFactoryContext(b.factory_id),denied);
  await assert.rejects(boundary("eve").resolveFactoryContext(a.factory_id),denied);
  await assert.rejects(alice.withFactoryRead(structuredClone(contextA),allHeaders),denied);
  await assert.rejects(alice.withFactoryRead(contextB,allHeaders),denied);
  let uid="alice";
  const guard=createFactoryTransactions(() => findFactoryUserByUid(uid),policy);
  const issued=await guard.resolveFactoryContext(a.factory_id);
  uid="bob";
  await assert.rejects(guard.withFactoryRead(issued,allHeaders),denied);
});

test("no production policy, missing readiness and read-only grants never authorize writes", async () => {
  for (const gate of [undefined,async (_,mode) => ({...await policy(_,mode),readiness:{...ready,legacyRoutesProtected:false}})]) {
    const tx=createFactoryTransactions(session("alice"),gate);
    const context=await tx.resolveFactoryContext(a.factory_id);
    await assert.rejects(tx.withFactoryWrite(context,assert.fail),denied);
    await assert.rejects(tx.withFactoryRead(context,assert.fail),denied);
  }
  const reader=boundary("reader");
  const context=await reader.resolveFactoryContext(a.factory_id);
  assert.ok(context.modules.includes("pr"));
  await assert.rejects(reader.withFactoryWrite(context,assert.fail),denied);
});

test("A and B use one physical connection, commit clears context and RLS covers omitted predicates", async t => {
  const pid=await checkClean();
  for (const [service,ctx] of [[alice,contextA],[bob,contextB],[alice,contextA]]) {
    await service.withFactoryRead(ctx,async db => {
      const [identity]=await db.query`SELECT pg_backend_pid() pid, current_setting('ionflow.factory_id') f,
        current_setting('ionflow.company_id') c,current_setting('ionflow.user_id') u`;
      assert.deepEqual(identity,{pid,f:ctx.factoryId,c:ctx.companyId,u:ctx.userId});
      assert.deepEqual((await allHeaders(db)).map(x=>x.factory_id),[ctx.factoryId]);
      assert.equal((await db.query`SELECT * FROM foliar_fertilizer.isolation_detail`).length,1);
      assert.equal((await db.query`SELECT * FROM foliar_fertilizer.isolation_header WHERE factory_id=${db.factoryId}`).length,1);
    });
    assert.equal(await checkClean(),pid);
  }
  t.diagnostic("max=1 commit A/B/A backend PID "+pid);
});

test("read-only blocks DML, rollback clears GUC and callback expires", async t => {
  const pid=await checkClean();
  let escaped;
  await assert.rejects(alice.withFactoryRead(contextA,db => {
    escaped=db;
    return db.query`DELETE FROM foliar_fertilizer.isolation_header WHERE false`;
  }),{code:"25006"});
  await assert.rejects(allHeaders(escaped),denied);
  assert.equal(await checkClean(),pid);
  await assert.rejects(alice.withFactoryWrite(contextA,async db => {
    await db.query`INSERT INTO foliar_fertilizer.isolation_header(factory_id,document_no) VALUES (${db.factoryId},'ROLL')`;
    throw new Error("abort");
  }),/abort/);
  assert.equal(await checkClean(),pid);
  await alice.withFactoryRead(contextA,async db => { escaped=db; assert.equal((await allHeaders(db)).length,1); });
  await assert.rejects(allHeaders(escaped),denied);
  t.diagnostic("max=1 rollback and reuse backend PID "+pid);
});

test("foreign reads, updates and deletes are invisible, cross-owner writes fail WITH CHECK", async () => {
  await alice.withFactoryWrite(contextA,async db => {
    assert.deepEqual(await db.query`SELECT * FROM foliar_fertilizer.isolation_header WHERE id=${b.id}`,[]);
    assert.deepEqual(await db.query`UPDATE foliar_fertilizer.isolation_header SET document_no='NO' WHERE id=${b.id} RETURNING id`,[]);
    assert.deepEqual(await db.query`DELETE FROM foliar_fertilizer.isolation_header WHERE id=${b.id} RETURNING id`,[]);
  });
  await assert.rejects(alice.withFactoryWrite(contextA,db =>
    db.query`INSERT INTO foliar_fertilizer.isolation_header(factory_id,document_no) VALUES (${b.factory_id},'NO')`),{code:"42501"});
  await assert.rejects(alice.withFactoryWrite(contextA,db =>
    db.query`UPDATE foliar_fertilizer.isolation_header SET factory_id=${b.factory_id},document_no='OTHER' WHERE id=${a.id}`),{code:"42501"});
  assert.equal((await bob.withFactoryRead(contextB,allHeaders))[0].document_no,"SAME");
});

test("composite FK rejects hidden parent and uniqueness applies only within a factory", async () => {
  await assert.rejects(alice.withFactoryWrite(contextA,db =>
    db.query`INSERT INTO foliar_fertilizer.isolation_detail VALUES (${db.factoryId},${b.id},2)`),{code:"23503"});
  await assert.rejects(alice.withFactoryWrite(contextA,db =>
    db.query`INSERT INTO foliar_fertilizer.isolation_header(factory_id,document_no) VALUES (${db.factoryId},'SAME')`),{code:"23505"});
  await alice.withFactoryWrite(contextA,async db => {
    const [row]=await db.query`INSERT INTO foliar_fertilizer.isolation_header(factory_id,document_no) VALUES (${db.factoryId},'VALID') RETURNING id`;
    assert.equal((await db.query`DELETE FROM foliar_fertilizer.isolation_header WHERE factory_id=${db.factoryId} AND id=${row.id} RETURNING id`).length,1);
  });
});

test("revocation after issuance denies the next transaction", async () => {
  await owner.query("UPDATE foliar_fertilizer.user_factory_access SET is_active=false WHERE user_id=$1",[contextA.userId]);
  try { await assert.rejects(alice.withFactoryRead(contextA,assert.fail),denied); }
  finally { await owner.query("UPDATE foliar_fertilizer.user_factory_access SET is_active=true WHERE user_id=$1",[contextA.userId]); }
});

test("failed rollback discards the actual checked-out backend", async t => {
  const pid=await checkClean();
  // Inject only the rollback transport fault; BEGIN, membership and release use real pg.
  const fault=client => {
    const query=client.query.bind(client);
    client.query=(sql,...args) => {
      if (sql==="ROLLBACK") throw new Error("rollback transport failure");
      return query(sql,...args);
    };
  };
  let pinned;
  const capture=client => { pinned=client; };
  pool.on("acquire",capture);
  try {
    await assert.rejects(alice.withFactoryWrite(contextA,async () => {
      fault(pinned);
      throw new Error("abort work");
    }),/abort work/);
  } finally { pool.off("acquire",capture); }
  const replacement=await checkClean();
  assert.notEqual(pid,replacement);
  t.diagnostic("discarded "+pid+" replacement "+replacement);
});

test("overlapping requests on separate connections keep their own factory", async t => {
  await changePool(2);
  const pids=new Set();
  await Promise.all(Array.from({length:12},async (_,i) => {
    const [service,ctx]=i%2?[alice,contextA]:[bob,contextB];
    await service.withFactoryRead(ctx,async db => {
      const [row]=await db.query`SELECT factory_id,pg_backend_pid() pid,pg_sleep(0.02) FROM foliar_fertilizer.isolation_header`;
      assert.equal(row.factory_id,ctx.factoryId);
      pids.add(row.pid);
    });
  }));
  assert.equal(pids.size,2);
  t.diagnostic("12 requests, backend PIDs "+Array.from(pids));
});

import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { readFile, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import pg from "pg";
import { loadPreview } from "../src/server/factories/preview.ts";

const dir = process.env.REGISTRY_TEST_PGDATA;
const password = process.env.REGISTRY_TEST_PASSWORD;
const cluster = process.env.FACTORY_PREVIEW_CLUSTER;
const cutover =
  process.env.TEST_CUTOVER === "1"
    ? await import("./factory-cutover.cases.mjs")
    : null;
const actions =
  process.env.TEST_MASTER_ACTIONS === "1"
    ? await import("./factory-master-actions.cases.mjs")
    : null;
const masters =
  process.env.TEST_MASTER_WORKSPACE === "1"
    ? await import("./factory-master-workspace.cases.mjs")
    : null;
const management =
  process.env.TEST_MANAGEMENT === "1"
    ? await import("./factory-management.cases.mjs")
    : null;
const config = {
  host: "127.0.0.1",
  port: 59637,
  user: "foliar_fertilizer_owner",
  password,
  ssl: false,
};
let owner, a, b, hidden;
const session = (uid) => async () => uid;
const preview = (id) => loadPreview(session("alice"), id);
const setActive = async (value) =>
  owner.query(
    "UPDATE foliar_fertilizer.user_factory_access SET is_active=$1 WHERE factory_id=$2 AND user_id=(SELECT id FROM foliar_fertilizer.app_users WHERE firebase_uid='alice')",
    [value, b],
  );

before(async () => {
  assert.equal(process.env.NODE_ENV, "test");
  assert.ok(dir && password && path.dirname(dir) === path.resolve(tmpdir()));
  assert.match(path.basename(dir), /^registry-test-[0-9a-f-]{36}$/);
  assert.match(cluster, /^preview-[0-9a-f]{32}$/);
  async function connect(database) {
    owner = new pg.Client({ ...config, database });
    await owner.connect();
    const {
      rows: [row],
    } = await owner.query(
      "SELECT current_setting('data_directory') dir,current_setting('cluster_name') name",
    );
    assert.equal(path.resolve(row.dir), dir);
    assert.equal(row.name, cluster);
  }
  await connect("production");
  assert.equal(
    (await owner.query("SELECT to_regnamespace('foliar_fertilizer') n")).rows[0]
      .n,
    null,
  );
  const pass = crypto.randomUUID();
  const {
    rows: [login],
  } = await owner.query(
    "SELECT format('CREATE ROLE foliar_fertilizer_app LOGIN PASSWORD %L',$1::text) ddl",
    [pass],
  );
  await owner.query(login.ddl);
  await owner.query("CREATE SCHEMA foliar_fertilizer");
  for (const migration of [
    "0001_foliar_fertilizer_access",
    ...(cutover ? ["0002_factory_settings"] : []),
    "0030_company_factory_foundation",
    "0031_factory_membership",
    "0032_factory_management",
    "0033_factory_module_configuration",
    ...(masters ? ["0034_factory_scoped_masters"] : []),
    ...(actions ? ["0035_factory_master_revisions"] : []),
  ])
    await owner.query(
      await readFile(
        new URL("../migrations/" + migration + ".up.sql", import.meta.url),
        "utf8",
      ),
    );
  await owner.query(
    await readFile(
      new URL("./fixtures/factory-isolation.sql", import.meta.url),
      "utf8",
    ),
  );
  await owner.end();
  await connect("postgres");
  await owner.query("ALTER DATABASE production RENAME TO factory_preview");
  await owner.end();
  await connect("factory_preview");
  await owner.query(`
    SET search_path TO foliar_fertilizer,pg_catalog;
    GRANT SELECT ON factory_modules TO foliar_fertilizer_app;
    UPDATE companies SET name=CASE code WHEN 'A' THEN 'บริษัทตัวอย่างภาคเหนือ' ELSE 'บริษัทตัวอย่างภาคกลาง' END;
    UPDATE factories SET name=CASE code WHEN 'A' THEN 'โรงงานเชียงใหม่' ELSE 'โรงงานสระบุรี' END;
    UPDATE app_users SET display_name='ผู้ทดสอบระบบ' WHERE firebase_uid='alice';
    INSERT INTO factories(code,name,company_id,status) SELECT 'C','Private',id,'ACTIVE' FROM companies WHERE code='B';
    INSERT INTO user_factory_access(user_id,factory_id,is_active)
      SELECT u.id,f.id,true FROM app_users u CROSS JOIN factories f WHERE u.firebase_uid='alice' AND f.code='B';
    INSERT INTO user_factory_roles(user_id,factory_id,role_id)
      SELECT u.id,f.id,r.id FROM app_users u CROSS JOIN factories f CROSS JOIN app_roles r
      WHERE u.firebase_uid='alice' AND f.code='B' AND r.code='fixture_reader';
  `);
  [a, b, hidden] = (
    await owner.query("SELECT id FROM factories ORDER BY code")
  ).rows.map((r) => r.id);
  process.env.FACTORY_PREVIEW_PASSWORD = pass;
  process.env.FACTORY_PREVIEW = "enabled";
  if (management) await management.setup(owner);
  if (cutover)
    await (await import("./factory-management.cases.mjs")).setup(owner);
  else if (masters) await masters.setup(owner, a, b);
  if (actions) await actions.setup(owner);
  if (cutover) await cutover.setup(owner, a, b);
});
after(async () => {
  await owner?.end();
});

test("mismatched cluster denies and missing session has no DTO", async () => {
  assert.deepEqual(await loadPreview(session(null)), { state: "signedOut" });
  process.env.FACTORY_PREVIEW_CLUSTER = "preview-" + "0".repeat(32);
  try {
    assert.deepEqual(await preview(), { state: "disabled" });
  } finally {
    process.env.FACTORY_PREVIEW_CLUSTER = cluster;
  }
});
test("empty, single and multiple memberships, only display fields", async () => {
  assert.deepEqual((await loadPreview(session("eve"))).data.factories, []);
  assert.deepEqual(
    (await loadPreview(session("bob"))).data.factories.map((f) => f.id),
    [b],
  );
  const { data } = await preview();
  assert.deepEqual(
    data.factories.map((f) => f.id),
    [a, b],
  );
  assert.deepEqual(Object.keys(data).sort(), [
    "current",
    "displayName",
    "factories",
  ]);
  for (const f of data.factories)
    assert.deepEqual(Object.keys(f).sort(), [
      "code",
      "company",
      "companyId",
      "id",
      "name",
      "roles",
    ]);
  assert.ok(!JSON.stringify(data).includes(hidden));
});
test("direct URLs and switching check membership, lifecycle and role independently", async () => {
  for (const id of [hidden, crypto.randomUUID(), "forged"])
    assert.deepEqual(await preview(id), { state: "denied" });
  for (const status of ["DRAFT", "INACTIVE"]) {
    await owner.query("UPDATE factories SET status=$1 WHERE id=$2", [
      status,
      b,
    ]);
    assert.deepEqual(await preview(b), { state: "denied" });
    assert.deepEqual(
      (await preview()).data.factories.map((f) => f.id),
      [a],
    );
  }
  await owner.query("UPDATE factories SET status='ACTIVE' WHERE id=$1", [b]);
  const results = await Promise.all([preview(a), preview(b)]);
  assert.deepEqual(
    results.map((r) => r.data.current),
    [a, b],
  );
  assert.deepEqual(results[1].data.factories[1].roles, ["fixture_reader"]);
  await setActive(false);
  try {
    assert.deepEqual(await preview(b), { state: "denied" });
  } finally {
    await setActive(true);
  }
});
test("real database failure returns no fallback", async () => {
  await owner.query("ALTER TABLE factories RENAME TO fixture_offline");
  try {
    assert.deepEqual(await preview(), { state: "error" });
  } finally {
    await owner.query("ALTER TABLE fixture_offline RENAME TO factories");
  }
});
if (cutover)
  cutover.cases(() => ({
    owner,
    a,
    b,
    config: { ...config, database: "factory_preview" },
  }));
else {
  masters?.cases(() => ({ owner, a, b, hidden }));
  actions?.cases(() => ({ owner, a, b, hidden }));
}
management?.cases(() => owner);
if (management)
  (await import("./factory-modules.cases.mjs")).moduleCases(() => owner);
if (process.env.PREVIEW_BROWSER === "1")
  test("Next preview browser verification", async (t) => {
    const folder = path.resolve(".next");
    await mkdir(folder, { recursive: true });
    const temp = await mkdtemp(path.join(folder, "preview-"));
    t.after(async () => {
      if (
        path.dirname(temp) === folder &&
        /^preview-\w{6}$/.test(path.basename(temp))
      )
        await rm(temp, { recursive: true, force: true, maxRetries: 4 });
    });
    const env = {
      ...process.env,
      NODE_ENV: "development",
      PREVIEW_A: a,
      PREVIEW_B: b,
      PREVIEW_HIDDEN: hidden,
      PREVIEW_TEMP: temp,
    };
    delete env.REGISTRY_TEST_PASSWORD;
    delete env.PGPASSWORD;
    const child = execFile(
      process.execPath,
      ["scripts/factory-preview.browser.mjs"],
      {
        env,
        timeout:
          (env.PREVIEW_INTERACTIVE === "1" ? 800000 : 145000) +
          (management ? 180000 : 0),
        windowsHide: true,
      },
    );
    let readbackError;
    let verified = false,
      modulesVerified = false;
    child.stdout.on("data", async (chunk) => {
      if (management && chunk.includes("MANAGEMENT_SAVED")) {
        const { rows } =
          await owner.query(`SELECT f.name,c.name company,s.timezone,s.primary_color,a.is_active,r.code,
        (SELECT count(*)::int FROM factory_management_audit_logs l WHERE l.factory_id=f.id AND l.actor_user_id=u.id) changes
        FROM factories f JOIN companies c ON c.id=f.company_id JOIN factory_settings s ON s.factory_id=f.id
        JOIN user_factory_access a ON a.factory_id=f.id JOIN user_factory_roles ur ON ur.user_id=a.user_id AND ur.factory_id=a.factory_id
        JOIN app_roles r ON r.id=ur.role_id JOIN app_users u ON u.id=a.user_id WHERE f.code='SITE-1' AND u.firebase_uid='alice'`);
        assert.deepEqual(rows, [
          {
            name: "โรงงานตัวอย่างฝั่งเหนือ",
            company: "บริษัท สาธิตกลาง จำกัด",
            timezone: "Asia/Tokyo",
            primary_color: "#306caa",
            is_active: false,
            code: "factory_user",
            changes: 7,
          },
        ]);
        verified = true;
        child.stdin.write("done\n");
      }
      t.diagnostic(chunk.toString());
      if (management && chunk.includes("MODULES_SAVED")) {
        const result =
          await owner.query(`SELECT f.code,m.module_key FROM factory_modules m JOIN factories f ON f.id=m.factory_id
          WHERE m.is_enabled AND f.code IN ('A','B') ORDER BY f.code,m.module_key`);
        assert.deepEqual(result.rows, [
          { code: "A", module_key: "bom" },
          { code: "A", module_key: "pr" },
          { code: "B", module_key: "bom" },
        ]);
        modulesVerified = true;
        child.stdin.write("done\n");
      }
      if (actions && chunk.includes("MASTER_ACTIONS_SAVED")) {
        try {
          await actions.verifySaved(owner, a);
          verified = true;
          t.diagnostic(
            "PostgreSQL verified WEBWH revision 3 under WEBST, audit create/update/deactivate",
          );
        } catch (error) {
          readbackError = error;
        }
        child.stdin.write("done\n");
      }
      if (masters && chunk.includes("MASTERS_ADMIN")) {
        await masters.browserSetup(owner);
        child.stdin.write("done\n");
      }
      if (chunk.includes("RESET_DEMO_USER")) {
        await owner.query(
          "UPDATE user_factory_access SET is_active=true WHERE user_id=(SELECT id FROM app_users WHERE firebase_uid='alice')",
        );
        child.stdin.write("done\n");
      }
      if (chunk.includes("REVOKE_B")) {
        await setActive(false);
        child.stdin.write("done\n");
      }
      if (chunk.includes("EMPTY_USER")) {
        await owner.query(
          "UPDATE user_factory_access SET is_active=false WHERE user_id=(SELECT id FROM app_users WHERE firebase_uid='alice')",
        );
        child.stdin.write("done\n");
      }
      if (chunk.includes("FAIL_DB")) {
        await owner.query("ALTER TABLE factories RENAME TO fixture_offline");
        child.stdin.write("done\n");
      }
      if (chunk.includes("RESTORE_DB")) {
        await owner.query("ALTER TABLE fixture_offline RENAME TO factories");
        child.stdin.write("done\n");
      }
    });
    let stderr = "";
    child.stderr.on("data", (s) => {
      stderr += s;
    });
    await new Promise((resolve, reject) =>
      child.on("close", (code) =>
        code === 0 ? resolve() : reject(new Error(stderr.slice(-3000))),
      ),
    );
    if (management) assert.ok(modulesVerified, "Missing module readback");
    if (readbackError) throw readbackError;
    if (management || (actions && !cutover))
      assert.ok(verified, "Missing PostgreSQL readback");
  });

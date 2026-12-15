import { reconcileApproved } from "./master-reconciliation.mjs";
import { isDeepStrictEqual } from "node:util";
export async function source(db) {
  return (
    await db.query(`SELECT id AS ref,id,kind,code,payload,version::text,
to_char(updated_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') updated_at
FROM foliar_fertilizer.settings_masters WHERE kind IN ('sites','warehouses') ORDER BY id`)
  ).rows;
}
export async function inspect(db, approvals) {
  const input = await source(db);
  const { valid, report } = await reconcileApproved(db, input, approvals);
  const target = (
    await db.query(`SELECT source_ref AS ref,id,kind,code,payload,version::text,factory_id AS factory,revision::text,
to_char(updated_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') updated_at
FROM foliar_fertilizer.factory_scoped_masters ORDER BY source_ref`)
  ).rows;
  const missing = [],
    unexpected = [],
    conflicts = [];
  for (const r of valid) {
    const existing = target.find((x) => x.ref === r.ref);
    if (!existing) missing.push(r.ref);
    else if (!isDeepStrictEqual(existing, { ...r, revision: "1" }))
      conflicts.push(r.ref);
  }
  for (const r of target)
    if (!valid.some((x) => x.ref === r.ref)) unexpected.push(r.ref);
  return {
    report,
    valid,
    missing,
    unexpected,
    conflicts,
    total: target.length,
  };
}
export async function rehearse(
  db,
  approvals,
  mode,
  { beforeCommit, afterSite } = {},
) {
  if (
    !["backfill", "cutover", "recover"].includes(mode) ||
    process.env.NODE_ENV !== "test" ||
    process.env.TEST_CUTOVER !== "1"
  )
    throw Error("Unsupported rehearsal");
  await db.query("BEGIN");
  try {
    const ok = await db.query(
      `SELECT FROM pg_namespace WHERE nspname='foliar_fertilizer' AND nspowner=current_user::regrole AND current_user='foliar_fertilizer_owner'
AND current_database()='factory_preview' AND current_setting('cluster_name')=$1
AND inet_server_addr()='127.0.0.1' AND inet_server_port()=59637 AND current_setting('data_directory') ~ 'registry-test-[0-9a-f-]{36}$'`,
      [process.env.FACTORY_PREVIEW_CLUSTER],
    );
    if (!ok.rowCount) throw Error("Unsafe target");
    await db.query("SET LOCAL search_path=pg_catalog,foliar_fertilizer");
    await db.query("SET LOCAL lock_timeout='4s'");
    await db.query(
      "LOCK TABLE settings_masters,factory_scoped_masters,factory_master_audit IN SHARE ROW EXCLUSIVE MODE",
    );
    await db.query("LOCK TABLE factories,companies IN SHARE MODE");
    const state = (
      await db.query(
        "SELECT phase FROM rehearsal_state WHERE singleton FOR UPDATE",
      )
    ).rows[0];
    if (state.phase !== (mode === "recover" ? "scoped" : "legacy"))
      throw Error("Wrong writer");
    let result = await inspect(db, approvals);
    function check() {
      if (
        !result.valid.length ||
        result.report.source !== result.valid.length ||
        result.report.missingSource.length ||
        result.conflicts.length ||
        result.unexpected.length
      )
        throw Error("Reconciliation conflict");
    }
    check();
    let inserted = 0;
    if (mode === "backfill") {
      await db.query("SET LOCAL rehearsal.import='on'");
      for (const kind of ["sites", "warehouses"]) {
        for (const r of result.valid.filter(
          (x) => x.kind === kind && result.missing.includes(x.ref),
        )) {
          await db.query(
            "INSERT INTO factory_scoped_masters(factory_id,id,kind,code,payload,source_ref,version,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8)",
            [
              r.factory,
              r.id,
              r.kind,
              r.code,
              r.payload,
              r.ref,
              r.version,
              r.updated_at,
            ],
          );
          inserted++;
        }
        if (kind === "sites") await afterSite?.();
      }
      result = await inspect(db, approvals);
      check();
    }
    if (result.missing.length || result.total !== result.valid.length)
      throw Error("Missing target");
    if (
      mode === "recover" &&
      (await db.query("SELECT FROM factory_master_audit LIMIT 1")).rowCount
    )
      throw Error("Forward fix required");
    if (mode !== "backfill")
      await db.query("UPDATE rehearsal_state SET phase=$1 WHERE singleton", [
        mode === "recover" ? "legacy" : "scoped",
      ]);
    await beforeCommit?.();
    await db.query("COMMIT");
    return { inserted, total: result.total };
  } catch (e) {
    await db.query("ROLLBACK").catch(() => {});
    throw e;
  }
}

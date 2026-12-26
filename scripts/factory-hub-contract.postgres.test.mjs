import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { scratchDatabase } from "./fixtures/factory-postgres.mjs";

test("Hub migration keeps existing events and separates platform receipts and driver events", async (t) => {
  if (!process.env.PG18_BIN || !process.env.SALES_HUB_CHECKOUT)
    return t.skip("Needs PG18_BIN and SALES_HUB_CHECKOUT");
  const read = (path) =>
    readFileSync(process.env.SALES_HUB_CHECKOUT + "/" + path, "utf8")
      .replaceAll("\r", "")
      .trim();
  // Both repos must derive exactly the same OIDC identity for all UUIDs.
  const shared = read("src/server/platform-factories/identity.ts");
  const here = readFileSync(
    "src/server/factory-runtime/service-identity.ts",
    "utf8",
  ).replace('import "server-only";', "");
  assert.equal(shared, here.replaceAll("\r", "").trim());
  const migration = read(
    "prisma/migrations/20261226170000_platform_factory_events/migration.sql",
  );
  const db = await (await scratchDatabase(t))();
  try {
    await db.query(`CREATE SCHEMA ionflow_sales_hub;
 SET search_path=ionflow_sales_hub,pg_catalog;
 CREATE TABLE factory_event_receipts(factory_code varchar(32) NOT NULL,caller_identity text NOT NULL,envelope_json jsonb NOT NULL,
 CONSTRAINT factory_event_receipts_factory_check CHECK(factory_code IN ('W1-IC','W1-IT','W3-IF','W1-FF')));
 CREATE TYPE "FactoryBusinessEventType" AS ENUM ('DRIVER_INFORMATION_UPDATED','MATERIAL_READY');
 CREATE TABLE factory_business_events(factory_code text NOT NULL,source text NOT NULL,caller_identity text NOT NULL,
 event_type "FactoryBusinessEventType" NOT NULL,event_version int DEFAULT 1,aggregate_version int DEFAULT 1,actor_type text DEFAULT 'USER',
 actor_id text DEFAULT 'operator',recorded_at timestamptz DEFAULT now(),occurred_at timestamptz DEFAULT now(),
 CONSTRAINT factory_business_events_contract_check CHECK (source='foliar'));
 INSERT INTO factory_event_receipts VALUES('W1-FF','legacy','{}');
 INSERT INTO factory_business_events(factory_code,source,caller_identity,event_type) VALUES('W1-FF','foliar','legacy','MATERIAL_READY')`);
    await db.query(migration);
    const caller = "fh-" + "a".repeat(25) + "@fixture.iam.gserviceaccount.com";
    const receipt = (code, source, name = caller) =>
      db.query("INSERT INTO factory_event_receipts VALUES($1,$2,$3)", [
        code,
        name,
        { source, factory_code: code },
      ]);
    const event = (code, type) =>
      db.query(
        "INSERT INTO factory_business_events(factory_code,source,caller_identity,event_type) VALUES($1,'platform',$2,$3)",
        [code, caller, type],
      );
    await receipt("QA-1", "platform");
    await event("QA-1", "DRIVER_INFORMATION_UPDATED");
    await assert.rejects(receipt("QA-1", "foliar"), { code: "23514" });
    await assert.rejects(receipt("W1-FF", "platform"), { code: "23514" });
    await assert.rejects(receipt("QA-1", "platform", "legacy"), {
      code: "23514",
    });
    await assert.rejects(event("W1-FF", "DRIVER_INFORMATION_UPDATED"), {
      code: "23514",
    });
    await assert.rejects(event("QA-1", "MATERIAL_READY"), { code: "23514" });
    assert.equal(
      (await db.query("SELECT * FROM factory_event_receipts")).rowCount,
      2,
    );
  } finally {
    await db.end();
  }
});

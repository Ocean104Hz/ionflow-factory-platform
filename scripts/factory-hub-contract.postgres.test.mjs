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
 CREATE TYPE "FactoryBusinessEventType" AS ENUM ('DRIVER_INFORMATION_UPDATED','MATERIAL_READY','MATERIAL_NOT_READY','FACTORY_ORDER_APPROVED','FACTORY_ORDER_REJECTED','PRODUCTION_STARTED','OTHER');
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
    await db.query(
      read(
        "prisma/migrations/20261226180000_platform_order_status_events/migration.sql",
      ),
    );
    for (const type of [
      "MATERIAL_READY",
      "MATERIAL_NOT_READY",
      "FACTORY_ORDER_APPROVED",
      "FACTORY_ORDER_REJECTED",
      "PRODUCTION_STARTED",
    ]) {
      await event("QA-1", type);
      await assert.rejects(event("W1-FF", type), { code: "23514" });
    }
    await assert.rejects(event("QA-1", "OTHER"), { code: "23514" });
    assert.equal(
      (await db.query("SELECT * FROM factory_business_events")).rowCount,
      7,
    );
    const previous = read(
      "prisma/migrations/20261125120000_foliar_factory_orders/migration.sql",
    );
    await db.query(`ALTER TABLE factory_business_events ADD factory_order_id uuid, ADD route_id text;
      CREATE TABLE invoice_projections(source_system text CONSTRAINT invoice_projections_source_system_check CHECK(source_system='FOLIAR'));
      INSERT INTO invoice_projections VALUES ('FOLIAR');
      CREATE TABLE delivery_orders(id uuid DEFAULT gen_random_uuid(),factory_order_id uuid,source_system text CONSTRAINT delivery_orders_source_identity_check CHECK(source_system='FOLIAR'),
        icon_delivery_order_id uuid,icon_factory_order_id uuid,created_by_user_profile_id uuid,updated_by_user_profile_id uuid,
        create_idempotency_key_hash text,create_request_hash text,source_actor_identity text,last_icon_event_sequence int);
      CREATE TABLE delivery_order_events(delivery_order_id uuid,event_type text,aggregate_version int,envelope_json jsonb,caller_identity text);
      CREATE TABLE factory_orders(id uuid DEFAULT gen_random_uuid(),factory_id uuid DEFAULT gen_random_uuid(),document_revision int DEFAULT 1,last_factory_event_sequence int DEFAULT 0,
        order_number text,company_id text,created_by_user_profile_id text,created_by_name_snapshot text,created_by_email_snapshot text,
        company_code_snapshot text,company_name_snapshot text,create_operation text,create_idempotency_key_hash text,create_request_hash text,created_at text,
        route_id text,lifecycle_status text,integration_status text,factory_code_snapshot text,factory_name_snapshot text,factory_assigned_at text,
        production_status text,material_status text,factory_decision_status text,cancellation_status text);
      ${previous.slice(previous.indexOf("CREATE FUNCTION"), previous.indexOf("COMMIT;"))}
      CREATE TRIGGER order_guard BEFORE UPDATE ON factory_orders FOR EACH ROW EXECUTE FUNCTION protect_factory_order_immutable_fields();
      INSERT INTO factory_orders(route_id,lifecycle_status,integration_status,factory_code_snapshot,production_status,material_status,factory_decision_status,cancellation_status)
      VALUES ('route-a','RECEIVED_BY_FACTORY','RECEIPT_CONFIRMED','QA-1','NOT_STARTED','READY','APPROVED','NONE')`);
    const docs = read(
      "prisma/migrations/20261226190000_platform_documents/migration.sql",
    );
    await db.query(docs);
    await db.query(
      "INSERT INTO invoice_projections VALUES('PLATFORM'),('FOLIAR')",
    );
    await assert.rejects(
      db.query("INSERT INTO invoice_projections VALUES('UNKNOWN')"),
      { code: "23514" },
    );
    const start = () =>
      db.query(
        "UPDATE factory_orders SET production_status='IN_PRODUCTION',last_factory_event_sequence=1",
      );
    await assert.rejects(start(), { code: "23514" });
    await db.query(
      "UPDATE factory_business_events SET factory_order_id=(SELECT id FROM factory_orders),route_id='route-b' WHERE event_type='PRODUCTION_STARTED'",
    );
    await assert.rejects(start(), { code: "23514" });
    await db.query(
      "UPDATE factory_business_events SET route_id='route-a' WHERE event_type='PRODUCTION_STARTED'",
    );
    assert.equal((await start()).rowCount, 1);
    const close = () =>
      db.query("UPDATE factory_orders SET production_status='COMPLETED'");
    await assert.rejects(close(), { code: "23514" });
    await db.query(`INSERT INTO delivery_orders(factory_order_id,source_system,icon_factory_order_id,icon_delivery_order_id,source_actor_identity,last_icon_event_sequence)
      SELECT id,'PLATFORM',gen_random_uuid(),gen_random_uuid(),'test',1 FROM factory_orders;
      INSERT INTO delivery_order_events SELECT id,'DELIVERY_ORDER_CREATED',1,
      jsonb_build_object('factory_code','QA-2','source','platform','hub_order_id',factory_order_id,'factory_order_id',icon_factory_order_id,
      'delivery_order_id',icon_delivery_order_id,'route_id','route-a','payload','{"productionOrder":{"productionStatus":"COMPLETED","completedAt":"2026-12-27"}}'::jsonb),
      '${caller}' FROM delivery_orders`);
    await assert.rejects(close(), { code: "23514" });
    await db.query(
      `UPDATE delivery_order_events SET envelope_json=envelope_json||'{"factory_code":"QA-1"}'::jsonb`,
    );
    assert.equal((await close()).rowCount, 1);
    await assert.rejects(db.query(docs), /Unexpected factory order contract/);
    await db.query("ROLLBACK");
  } finally {
    await db.end();
  }
});

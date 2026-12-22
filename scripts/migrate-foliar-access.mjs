import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import pg from "pg";

const password = process.env.FACTORY_DB_OWNER_PASSWORD;
if (!password) throw new Error("กรุณาตั้ง FACTORY_DB_OWNER_PASSWORD ใน .env.local");
if (process.env.NODE_ENV === "production")
  throw new Error("สคริปต์นี้รองรับเฉพาะการรันผ่าน Cloud SQL Proxy ในเครื่อง");

const client = new pg.Client({
  host: "127.0.0.1",
  port: 5433,
  database: "production",
  user: "foliar_fertilizer_owner",
  password,
  application_name: "foliar-access-migration",
  ssl: false,
});

try {
  await client.connect();
  const prdMigration = process.argv[2] === "--production-order-doc-no";

  if (process.argv[2] === "--receiving-images") {
    const checkOnly = process.argv.includes("--check");

    const identity = await client.query(`
    SELECT
      current_database() AS db,
      current_user AS role,
      to_regclass(
        'foliar_fertilizer.warehouse_receipts'
      ) IS NOT NULL AS base,
      to_regclass(
        'foliar_fertilizer.warehouse_receipt_images'
      ) IS NOT NULL AS applied,
      EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'foliar_fertilizer'
          AND table_name = 'warehouse_receipts'
          AND column_name = 'deleted_at'
      ) AS soft_delete_ready,
      has_schema_privilege(
        current_user,
        'foliar_fertilizer',
        'CREATE'
      ) AS can_create,
      has_table_privilege(
        current_user,
        to_regclass('foliar_fertilizer.warehouse_receipts'),
        'REFERENCES'
      ) AS can_reference,
      EXISTS (
        SELECT 1 FROM pg_roles
        WHERE rolname = 'foliar_fertilizer_app'
      ) AS app_role_exists
  `);

    const target = identity.rows[0];

    console.log("Receiving images migration target:", target);

    if (
      target.db !== "production" ||
      target.role !== "foliar_fertilizer_owner" ||
      !target.base ||
      !target.soft_delete_ready ||
      !target.can_create ||
      !target.can_reference ||
      !target.app_role_exists
    ) {
      throw new Error(
        "Receiving images migration preflight failed"
      );
    }

    async function verifyReceivingImages() {
      const verification = await client.query(`
      SELECT
        to_regclass(
          'foliar_fertilizer.warehouse_receipt_images'
        ) IS NOT NULL AS applied,
        to_regclass(
          'foliar_fertilizer.warehouse_receipt_images_active'
        ) IS NOT NULL AS index_created,
        has_table_privilege(
          'foliar_fertilizer_app',
          to_regclass('foliar_fertilizer.warehouse_receipt_images'),
          'SELECT'
        ) AS can_select,
        has_table_privilege(
          'foliar_fertilizer_app',
          to_regclass('foliar_fertilizer.warehouse_receipt_images'),
          'INSERT'
        ) AS can_insert,
        has_table_privilege(
          'foliar_fertilizer_app',
          to_regclass('foliar_fertilizer.warehouse_receipt_images'),
          'UPDATE'
        ) AS can_update
    `);

      const result = verification.rows[0];

      console.log("Receiving images verification:", result);

      if (
        !result.applied ||
        !result.index_created ||
        !result.can_select ||
        !result.can_insert ||
        !result.can_update
      ) {
        throw new Error(
          "Receiving images migration verification failed"
        );
      }
    }

    if (checkOnly) {
      if (target.applied) {
        await verifyReceivingImages();
      }

      console.log("Preflight passed. No changes made.");
    } else {
      if (!process.argv.includes("--confirm-target")) {
        throw new Error(
          "Verify target and backups first; --confirm-target is required"
        );
      }

      if (!target.applied) {
        const sql = await readFile(
          resolve(
            "migrations/0033_warehouse_receipt_images.up.sql"
          ),
          "utf8"
        );

        await client.query(sql);

        console.log("Migration 0033 applied.");
      } else {
        console.log("Migration 0033 table already exists.");
      }

      await verifyReceivingImages();

      console.log("Receiving images migration verified.");
    }
  } else if (process.argv[2] === "--sample-submission-log-attachments") {

    const identity = await client.query(`
    SELECT
      current_database() AS db,
      current_user AS role,
      to_regclass(
        'foliar_fertilizer.qc_documents'
      ) IS NOT NULL AS base,
      to_regclass(
        'foliar_fertilizer.sample_submission_log_attachments'
      ) IS NOT NULL AS applied,
      has_schema_privilege(
        current_user, 'foliar_fertilizer', 'CREATE'
      ) AS can_create,
      has_table_privilege(
        current_user,
        to_regclass('foliar_fertilizer.qc_documents'),
        'REFERENCES'
      ) AS can_reference
  `);

    const target = identity.rows[0];

    console.log("Sample attachment migration target:", target);

    if (
      target.db !== "production" ||
      target.role !== "foliar_fertilizer_owner" ||
      !target.base ||
      !target.can_create ||
      !target.can_reference
    ) {
      throw new Error("Sample attachment migration preflight failed");
    }

    if (process.argv.includes("--check")) {
      console.log("Preflight passed. No changes made.");
    } else {
      if (!process.argv.includes("--confirm-target")) {
        throw new Error("Verify target and backups first; --confirm-target is required");
      }

      if (!target.applied) {
        const sql = await readFile(
          resolve(
            "migrations/0014_sample_submission_log_attachments.up.sql"
          ),
          "utf8"
        );

        await client.query(sql);
      }

      const verification = await client.query(`
      SELECT
        to_regclass(
          'foliar_fertilizer.sample_submission_log_attachments'
        ) IS NOT NULL AS applied,
        to_regclass(
          'foliar_fertilizer.sample_submission_log_attachments_document_idx'
        ) IS NOT NULL AS index_created
    `);

      if (
        !verification.rows[0].applied ||
        !verification.rows[0].index_created
      ) {
        throw new Error("Attachment migration verification failed");
      }

      console.log("Sample attachment migration verified.");
    }
  } else if (prdMigration) {
    const identity = await client.query(`SELECT current_database() AS db, current_user AS role,
      to_regclass('foliar_fertilizer.production_v1_documents') IS NOT NULL AS base,
      to_regclass('foliar_fertilizer.production_order_doc_no_counters') IS NOT NULL AS counters,
      to_regclass('foliar_fertilizer.production_order_doc_no_reservations') IS NOT NULL AS reservations`);
    const target = identity.rows[0];
    console.log("PRD migration target:", target);
    if (target.db !== "production" || target.role !== "foliar_fertilizer_owner" || !target.base || target.counters !== target.reservations) throw new Error("PRD migration preflight failed");
    if (process.argv.includes("--check")) process.exitCode = 0;
    else if (!process.argv.includes("--confirm-target")) throw new Error("Verify target and backups first; --confirm-target is required");
    if (!process.argv.includes("--check") && !target.counters) {
      const sql = await readFile(resolve("migrations/0012_production_order_doc_no.up.sql"), "utf8");
      await client.query(sql);
      const verification = await client.query(`SELECT to_regclass('foliar_fertilizer.production_order_doc_no_counters') IS NOT NULL AS counters,
        to_regclass('foliar_fertilizer.production_order_doc_no_reservations') IS NOT NULL AS reservations`);
      if (!verification.rows[0].counters || !verification.rows[0].reservations) throw new Error("PRD migration verification failed");
      console.log("PRD migration applied; both tables present.");
    }
  } else {
    const migration = process.argv[2] === "--warehouse"
      ? ["warehouse_receipts", "0010_factory_warehouse_documents"]
      : process.argv[2] === "--qc"
        ? ["qc_documents", "0009_factory_qc"]
        : process.argv[2] === "--delivery-evidence"
          ? ["hub_delivery_evidence", "0008_factory_delivery_evidence"]
          : process.argv[2] === "--sales-documents"
            ? ["hub_documents", "0007_factory_sales_documents"]
            : process.argv[2] === "--sales-hub"
              ? ["hub_orders", "0006_factory_sales_hub"]
              : process.argv[2] === "--packaging"
                ? ["packaging_reports", "0005_factory_packaging"]
                : process.argv[2] === "--organic"
                  ? ["organic_documents", "0004_factory_organic"]
                  : process.argv[2] === "--production-v1"
                    ? ["production_v1_documents", "0003_factory_production_v1"]
                    : process.argv[2] === "--settings"
                      ? ["settings_masters", "0002_factory_settings"]
                      : ["app_users", "0001_foliar_fertilizer_access"];
    const exists = await client.query(
      "SELECT to_regclass($1) IS NOT NULL AS applied",
      [`foliar_fertilizer.${migration[0]}`],
    );
    if (exists.rows[0].applied) {
      console.log(`Migration ${migration[1]} ถูกใช้งานแล้ว`);
    } else {
      const sql = await readFile(
        resolve(`migrations/${migration[1]}.up.sql`),
        "utf8",
      );
      await client.query(sql);
      console.log(`ลง migration ${migration[1]} สำเร็จ`);
    }
  }
} finally {
  await client.end();
}

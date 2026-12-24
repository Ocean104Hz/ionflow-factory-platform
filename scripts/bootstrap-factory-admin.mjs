
import pg from "pg";
import { applicationDefault, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import {
  getFactoryDbConfig,
  quoteIdentifier,
} from "./factory-db-config.mjs";

const config = getFactoryDbConfig({ owner: true });
const schema = quoteIdentifier(config.schema);

const email = process.env.FACTORY_BOOTSTRAP_ADMIN_EMAIL
  ?.trim()
  .toLowerCase();

const ownerPassword = process.env.FACTORY_DB_OWNER_PASSWORD;

if (!email) {
  throw new Error(
    "กรุณาตั้ง FACTORY_BOOTSTRAP_ADMIN_EMAIL ใน .env.local"
  );
}

if (!ownerPassword) {
  throw new Error(
    "กรุณาตั้ง FACTORY_DB_OWNER_PASSWORD ใน .env.local"
  );
}

if (process.env.FIREBASE_PROJECT_ID !== "ionflow-central-identity") {
  throw new Error(
    "FIREBASE_PROJECT_ID ต้องเป็น ionflow-central-identity"
  );
}

const checkOnly = process.argv.includes("--check");
const confirmTarget = process.argv.includes("--confirm-target");

if (!checkOnly && !confirmTarget) {
  throw new Error("--confirm-target is required");
}

const client = new pg.Client({
  ...config.connection,
  application_name: "factory-bootstrap-admin",
});

async function main() {
  let transactionStarted = false;

  try {
    await client.connect();

    // ตรวจสอบฐานข้อมูลเป้าหมาย
    const verification = await client.query(
      `SELECT
        current_database() AS database,
        current_user AS role,
        to_regnamespace($1) IS NOT NULL AS schema_ok,
        has_schema_privilege(
          current_user,
          to_regnamespace($1),
          'USAGE'
        ) AS schema_access`,
      [config.schema]
    );

    const target = verification.rows[0];

    if (
      target.database !== config.connection.database ||
      target.role !== config.connection.user ||
      !target.schema_ok ||
      !target.schema_access
    ) {
      throw new Error("Invalid bootstrap database target");
    }

    console.log({
      database: target.database,
      role: target.role,
      schema: config.schema,
    });

    // ตรวจสอบ Role ผู้ดูแลระบบ
    const role = await client.query(
      `SELECT id
       FROM ${schema}.app_roles
       WHERE code = 'factory_admin'
         AND is_active
         AND is_system`
    );

    let roleId = role.rows[0]?.id;

    if (!roleId) {
      throw new Error(
        "ไม่พบ Role factory_admin ที่เปิดใช้งาน"
      );
    }

    // ตรวจสอบบัญชี Identity Platform
    const identity = await getAuth(
      initializeApp({
        credential: applicationDefault(),
        projectId: "ionflow-central-identity",
      })
    ).getUserByEmail(email);

    if (identity.disabled || !identity.emailVerified) {
      throw new Error(
        "บัญชี Identity Platform ต้องเปิดใช้งานและยืนยันอีเมลแล้ว"
      );
    }

    // ตรวจสอบอย่างเดียว ไม่เขียนข้อมูล
    if (checkOnly) {
      console.log("Preflight passed. No changes made.");
      return;
    }

    // เริ่ม Transaction
    await client.query(
      "BEGIN ISOLATION LEVEL READ COMMITTED READ WRITE"
    );

    transactionStarted = true;

    await client.query(
      "SET LOCAL search_path TO pg_catalog"
    );

    // ใช้ Lock เดียวกับระบบจัดการ User และ Role
    await client.query(
      "SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext($1::text), pg_catalog.hashtext($2::text))",
      [config.schema, "factory-access-management"]
    );

    // ตรวจสอบ Role อีกครั้งหลังได้รับ Lock
    const lockedRole = await client.query(
      `SELECT id
   FROM ${schema}.app_roles
   WHERE code = 'factory_admin'
     AND is_active
     AND is_system`
    );

    roleId = lockedRole.rows[0]?.id;

    if (!roleId) {
      throw new Error(
        "ไม่พบ Role factory_admin ที่เปิดใช้งาน"
      );
    }

    // เพิ่มหรืออัปเดตผู้ใช้งาน
    const saved = await client.query(
      `INSERT INTO ${schema}.app_users (
        firebase_uid,
        email,
        display_name,
        is_active
      )
      VALUES ($1, $2, $3, true)
      ON CONFLICT (firebase_uid)
      DO UPDATE SET
        email = excluded.email,
        display_name = excluded.display_name,
        is_active = true,
        updated_at = clock_timestamp()
      RETURNING id`,
      [
        identity.uid,
        email,
        identity.displayName || email,
      ]
    );

    // กำหนดสิทธิ์ผู้ดูแลระบบ
    await client.query(
      `INSERT INTO ${schema}.app_user_roles (
        user_id,
        role_id
      )
      VALUES ($1, $2)
      ON CONFLICT DO NOTHING`,
      [saved.rows[0].id, roleId]
    );

    // บันทึกข้อมูล
    await client.query("COMMIT");
    transactionStarted = false;

    console.log(
      `กำหนด ${email} เป็นผู้ดูแล ${config.schema} แล้ว`
    );

  } catch (error) {
    // ยกเลิก Transaction เมื่อเกิดข้อผิดพลาด
    if (transactionStarted) {
      await client.query("ROLLBACK").catch(() => undefined);
    }

    throw error;

  } finally {
    // ปิดการเชื่อมต่อฐานข้อมูล
    await client.end().catch(() => undefined);
  }
}

await main();

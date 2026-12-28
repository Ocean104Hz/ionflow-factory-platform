
import "server-only";

import { withPlatformTransaction } from "./database.ts";

export type FactoryStatus =
  | "PROVISIONING"
  | "ACTIVE"
  | "INACTIVE"
  | "FAILED";

export type FactoryRecord = {
  id: string;
  code: string;
  name: string;
  company: string | null;
  location: string | null;
  adminEmail: string | null;
  status: FactoryStatus;
  createdAt: string;
  updatedAt: string;
};

export type CreateFactoryInput = {
  code: string;
  name: string;
  company: string | null;
  location: string | null;
  adminEmail: string;
};

export type CreateFactoryResult = {
  factory: FactoryRecord;
  jobId: string;
};

type FactoryRow = {
  id: string;
  code: string;
  name: string;
  company: string | null;
  location: string | null;
  admin_email: string | null;
  status: FactoryStatus;
  created_at: Date;
  updated_at: Date;
};

export class FactoryCodeConflictError extends Error {
  constructor() {
    super("Factory code already exists");
    this.name = "FactoryCodeConflictError";
  }
}

export class FactoryCreationForbiddenError extends Error {
  constructor() {
    super("Platform administrator access required");
    this.name = "FactoryCreationForbiddenError";
  }
}

function mapFactory(row: FactoryRow): FactoryRecord {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    company: row.company,
    location: row.location,
    adminEmail: row.admin_email,
    status: row.status,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

export async function listFactories():
  Promise<FactoryRecord[]> {

  return withPlatformTransaction(
    async (client) => {
      const { rows } = await client.query<FactoryRow>(
        `
        SELECT
          id,
          code,
          name,
          company,
          location,
          admin_email,
          status,
          created_at,
          updated_at
        FROM platform_admin.factories
        ORDER BY created_at DESC, id ASC
        `,
      );

      return rows.map(mapFactory);
    },
    "read",
  );
}

export async function findFactoryById(
  factoryId: string,
): Promise<FactoryRecord | null> {

  return withPlatformTransaction(
    async (client) => {
      const { rows } = await client.query<FactoryRow>(
        `
        SELECT
          id,
          code,
          name,
          company,
          location,
          admin_email,
          status,
          created_at,
          updated_at
        FROM platform_admin.factories
        WHERE id = $1
        LIMIT 1
        `,
        [factoryId],
      );

      return rows[0]
        ? mapFactory(rows[0])
        : null;
    },
    "read",
  );
}

export async function createFactory(
  input: CreateFactoryInput,
  actorUid: string,
  adminUid: string,
): Promise<CreateFactoryResult> {

  return withPlatformTransaction(
    async (client) => {

      // ตรวจสอบสิทธิ์ผู้สร้างโรงงานอีกครั้ง
      const adminResult = await client.query(
        `
        SELECT firebase_uid
        FROM platform_admin.platform_admins
        WHERE firebase_uid = $1
          AND is_active = true
        `,
        [actorUid],
      );

      if (adminResult.rows.length === 0) {
        throw new FactoryCreationForbiddenError();
      }

      // บันทึกโรงงานใหม่
      const factoryResult =
        await client.query<FactoryRow>(
          `
          INSERT INTO platform_admin.factories (
            code,
            name,
            company,
            location,
            admin_email
          )
          VALUES ($1, $2, $3, $4, $5)
          ON CONFLICT (code) DO NOTHING
          RETURNING
            id,
            code,
            name,
            company,
            location,
            admin_email,
            status,
            created_at,
            updated_at
          `,
          [
            input.code,
            input.name,
            input.company,
            input.location,
            input.adminEmail,
          ],
        );

      const factoryRow = factoryResult.rows[0];

      if (!factoryRow) {
        throw new FactoryCodeConflictError();
      }

      // โรงงานใหม่ต้องยังไม่พร้อมใช้งาน
      if (factoryRow.status !== "PROVISIONING") {
        throw new Error("Invalid initial factory status");
      }

      // สร้างงานสำหรับเตรียมฐานข้อมูล
      const jobResult = await client.query<{
        id: string;
        status: string;
      }>(
        `
        INSERT INTO
          platform_admin.factory_provisioning_jobs (
            factory_id
          )
        VALUES ($1)
        RETURNING id, status
        `,
        [factoryRow.id],
      );

      const job = jobResult.rows[0];

      if (!job || job.status !== "PENDING") {
        throw new Error("Invalid provisioning job");
      }

      // บันทึกประวัติการสร้างโรงงาน
      await client.query(
        `
        INSERT INTO platform_admin.factory_audit_logs (
          factory_id,
          actor_uid,
          action,
          details
        )
        VALUES ($1, $2, $3, $4::jsonb)
        `,
        [
          factoryRow.id,
          actorUid,
          "FACTORY_CREATED",
          JSON.stringify({
            code: factoryRow.code,
            name: factoryRow.name,
            status: factoryRow.status,
            jobId: job.id,
            adminUid,
            adminEmail: input.adminEmail,
          }),
        ],
      );

      return {
        factory: mapFactory(factoryRow),
        jobId: job.id,
      };
    },
    "write",
  );
}

export function setFactorySuspended(id: string, uid: string, suspended: boolean, updatedAt: string) {
  return withPlatformTransaction(async client => {
    const {rows} = await client.query<{changed: boolean}>(
      "SELECT platform_admin.set_factory_suspended($1,$2,$3,$4) AS changed",
      [id,uid,suspended,updatedAt],
    );
    return rows[0]?.changed === true;
  }, "write");
}

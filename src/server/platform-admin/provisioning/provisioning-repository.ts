
import "server-only";

import {
  withProvisioningTransaction,
} from "./provisioning-database.ts";

export type ProvisioningJob = {
  id: string;
  factoryId: string;
  factoryCode: string;
  factoryName: string;
  adminEmail: string | null;
};

type ProvisioningJobRow = {
  id: string;
  factory_id: string;
  factory_code: string;
  factory_name: string;
  admin_email: string | null;
};

export async function claimNextProvisioningJob():
  Promise<ProvisioningJob | null> {
  return withProvisioningTransaction(
    async (client) => {
      const { rows } =
        await client.query<ProvisioningJobRow>(`
          WITH next_job AS (
            SELECT j.id
            FROM platform_admin.factory_provisioning_jobs j
            JOIN platform_admin.factories f
              ON f.id = j.factory_id
            WHERE j.status = 'PENDING'
              AND f.status = 'PROVISIONING'
            ORDER BY j.created_at ASC, j.id ASC
            LIMIT 1
            FOR UPDATE OF j SKIP LOCKED
          ),
          claimed AS (
            UPDATE
              platform_admin.factory_provisioning_jobs j
            SET
              status = 'RUNNING',
              current_step = 'PREPARING',
              started_at = now(),
              error_code = NULL
            FROM next_job
            WHERE j.id = next_job.id
              AND j.status = 'PENDING'
            RETURNING j.id, j.factory_id
          )
          SELECT
            c.id,
            c.factory_id,
            f.code AS factory_code,
            f.name AS factory_name,
            f.admin_email
          FROM claimed c
          JOIN platform_admin.factories f
            ON f.id = c.factory_id
        `);

      const row = rows[0];

      if (!row) {
        return null;
      }

      return {
        id: row.id,
        factoryId: row.factory_id,
        factoryCode: row.factory_code,
        factoryName: row.factory_name,
        adminEmail: row.admin_email,
      };
    },
    "write",
  );
}

export type ProvisioningStep =
  | "PREPARING"
  | "CREATING_ROLES"
  | "CREATING_SCHEMA"
  | "RUNNING_MIGRATIONS"
  | "CONFIGURING_ACCESS"
  | "CONFIGURING_STORAGE"
  | "CONFIGURING_SALES_HUB"
  | "VERIFYING";

export async function updateProvisioningStep(
  jobId: string,
  step: ProvisioningStep,
): Promise<void> {
  await withProvisioningTransaction(
    async (client) => {
      const result = await client.query(
        `
          UPDATE
            platform_admin.factory_provisioning_jobs
          SET current_step = $2
          WHERE id = $1
            AND status = 'RUNNING'
        `,
        [jobId, step],
      );

      if (result.rowCount !== 1) {
        throw new Error(
          "PROVISIONING_JOB_NOT_RUNNING",
        );
      }
    },
    "write",
  );
}

export async function failProvisioningJob(
  jobId: string,
  errorCode: string,
): Promise<void> {
  if (!/^[A-Z0-9_]{1,100}$/.test(errorCode)) {
    throw new Error("INVALID_ERROR_CODE");
  }

  await withProvisioningTransaction(
    async (client) => {
      const result = await client.query<{
        factory_id: string;
      }>(
        `
          UPDATE
            platform_admin.factory_provisioning_jobs
          SET
            status = 'FAILED',
            error_code = $2,
            completed_at = now()
          WHERE id = $1
            AND status = 'RUNNING'
          RETURNING factory_id
        `,
        [jobId, errorCode],
      );

      const job = result.rows[0];

      if (!job) {
        throw new Error(
          "PROVISIONING_JOB_NOT_RUNNING",
        );
      }

      const factory = await client.query(
        `
          UPDATE platform_admin.factories
          SET
            status = 'FAILED',
            updated_at = now()
          WHERE id = $1
            AND status = 'PROVISIONING'
        `,
        [job.factory_id],
      );

      if (factory.rowCount !== 1) {
        throw new Error(
          "FACTORY_STATUS_CONFLICT",
        );
      }

      await client.query(
        `
          INSERT INTO
            platform_admin.factory_audit_logs
          (
            factory_id,
            actor_uid,
            action,
            details
          )
          VALUES ($1, $2, $3, $4::jsonb)
        `,
        [
          job.factory_id,
          "system:provisioning-worker",
          "FACTORY_PROVISIONING_FAILED",
          JSON.stringify({
            jobId,
            errorCode,
          }),
        ],
      );
    },
    "write",
  );
}

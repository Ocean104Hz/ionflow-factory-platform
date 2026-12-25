
import "server-only";

import {
  withProvisioningTransaction,
} from "./provisioning-database.ts";

import {
  type ProvisioningJob,
} from "./provisioning-repository.ts";

import {
  buildFactoryDatabaseNames,
} from "./factory-naming.ts";

const INSTANCE =
  "ionflow-data-prod:asia-southeast3:ionflow-central-postgres";

const DATABASE = "production";

export async function completeProvisioningJob(
  job: ProvisioningJob,
  secretReference: string,
): Promise<void> {
  const names = buildFactoryDatabaseNames(
    job.factoryId,
  );

  if (!secretReference.trim()) {
    throw new Error(
      "FACTORY_SECRET_REFERENCE_REQUIRED",
    );
  }

  await withProvisioningTransaction(
    async (client) => {
      const locked = await client.query(
        `
          SELECT j.id
          FROM platform_admin.factory_provisioning_jobs j
          JOIN platform_admin.factories f
            ON f.id = j.factory_id
          WHERE j.id = $1
            AND j.factory_id = $2
            AND j.status = 'RUNNING'
            AND j.current_step = 'VERIFYING'
            AND f.status = 'PROVISIONING'
          FOR UPDATE OF j, f
        `,
        [job.id, job.factoryId],
      );

      if (locked.rowCount !== 1) {
        throw new Error(
          "PROVISIONING_COMPLETION_CONFLICT",
        );
      }

      await client.query(
        `
          INSERT INTO
            platform_admin.factory_database_configs
          (
            factory_id,
            instance_connection_name,
            database_name,
            schema_name,
            owner_role,
            app_role,
            secret_reference
          )
          VALUES ($1, $2, $3, $4, $5, $6, $7)
        `,
        [
          job.factoryId,
          INSTANCE,
          DATABASE,
          names.schemaName,
          names.ownerRole,
          names.appRole,
          secretReference,
        ],
      );

      const factory = await client.query(
        `
          UPDATE platform_admin.factories
          SET
            status = 'ACTIVE',
            updated_at = now()
          WHERE id = $1
            AND status = 'PROVISIONING'
        `,
        [job.factoryId],
      );

      if (factory.rowCount !== 1) {
        throw new Error(
          "FACTORY_ACTIVATION_FAILED",
        );
      }

      const completed = await client.query(
        `
          UPDATE
            platform_admin.factory_provisioning_jobs
          SET
            status = 'COMPLETED',
            current_step = 'COMPLETED',
            error_code = NULL,
            completed_at = now()
          WHERE id = $1
            AND factory_id = $2
            AND status = 'RUNNING'
        `,
        [job.id, job.factoryId],
      );

      if (completed.rowCount !== 1) {
        throw new Error(
          "JOB_COMPLETION_FAILED",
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
          job.factoryId,
          "system:provisioning-worker",
          "FACTORY_PROVISIONING_COMPLETED",
          JSON.stringify({
            jobId: job.id,
            schemaName: names.schemaName,
          }),
        ],
      );
    },
    "write",
  );
}

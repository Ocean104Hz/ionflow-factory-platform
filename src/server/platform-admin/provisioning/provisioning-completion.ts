import "server-only";

import { buildFactoryDatabaseNames } from "./factory-naming.ts";
import { verifyFactoryDatabase } from "./database-gateway.ts";
import {
  JobCommitUncertain,
  withProvisioningTransaction,
} from "./provisioning-database.ts";
import type { ProvisioningJob } from "./provisioning-repository.ts";

type Evidence = { factoryId: string; ready: boolean };
export type FactoryVerification = {
  verifyAccess(
    job: ProvisioningJob,
  ): Promise<Evidence & { adminUid: string; secretReference: string }>;
  verifyStorage(job: ProvisioningJob): Promise<Evidence>;
  verifySalesHub(job: ProvisioningJob): Promise<Evidence>;
};

async function completionRecorded(job: ProvisioningJob, secret: string) {
  const names = buildFactoryDatabaseNames(job.factoryId);
  return withProvisioningTransaction(async (client) => {
    const { rowCount } = await client.query(
      `
      SELECT j.id FROM platform_admin.factory_provisioning_jobs j
      JOIN platform_admin.factories f ON f.id=j.factory_id
      JOIN platform_admin.factory_database_configs c ON c.factory_id=f.id
      WHERE j.id=$1 AND f.id=$2 AND j.attempt=$3 AND j.status='COMPLETED'
        AND j.current_step='COMPLETED' AND j.completed_at IS NOT NULL AND j.lease_until IS NULL
        AND j.error_code IS NULL AND f.status='ACTIVE' AND c.secret_reference=$4
        AND c.schema_name=$5 AND c.owner_role=$6 AND c.app_role=$7
        AND c.instance_connection_name='ionflow-data-prod:asia-southeast3:ionflow-central-postgres'
        AND c.database_name='production'
    `,
      [
        job.id,
        job.factoryId,
        job.attempt,
        secret,
        names.schemaName,
        names.ownerRole,
        names.appRole,
      ],
    );
    return rowCount === 1;
  });
}

export async function completeProvisioningJob(
  job: ProvisioningJob,
  services: FactoryVerification,
) {
  if (job.step !== "VERIFYING") throw new Error("INVALID_COMPLETION_STEP");
  await verifyFactoryDatabase(job.factoryId);
  const access = await services.verifyAccess(job);
  const storage = await services.verifyStorage(job);
  const hub = await services.verifySalesHub(job);
  if (
    ![access, storage, hub].every(
      (item) => item?.ready === true && item.factoryId === job.factoryId,
    ) ||
    typeof access.adminUid !== "string" ||
    !access.adminUid.trim() ||
    typeof access.secretReference !== "string" ||
    !/^projects\/[a-z0-9-]+\/secrets\/[A-Za-z0-9_-]+\/versions\/[1-9][0-9]*$/.test(
      access.secretReference,
    )
  ) {
    throw new Error("FACTORY_READINESS_INVALID");
  }
  const secret = access.secretReference;
  try {
    await withProvisioningTransaction(async (client) => {
      const {
        rows: [row],
      } = await client.query(
        "SELECT platform_admin.transition_factory_job($1,$2,$3,$4,'COMPLETE',NULL,$5) AS result",
        [job.id, job.factoryId, job.attempt, job.step, secret],
      );
      if (row?.result !== "COMPLETED")
        throw new Error("INVALID_COMPLETION_RESULT");
    }, "write");
  } catch (error) {
    if (!(error instanceof JobCommitUncertain)) throw error;
    // Never mark a possibly committed factory as failed. A missed reply is
    // success only when a separate read proves the entire final state.
    if (!(await completionRecorded(job, secret).catch(() => false)))
      throw error;
  }
}

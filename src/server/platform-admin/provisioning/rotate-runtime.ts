import "server-only";
import { withRuntimeTransaction } from "../../factory-runtime/membership.ts";
import { runtimeSecretReference } from "../../factory-runtime/secret.ts";
import { inspectRuntimeLogin } from "../../factory-runtime/runtime-role.ts";
import {
  assertCloudJob,
  operation,
  prepareCredential,
} from "./cloud-resources.ts";
import {
  lockVerifiedDatabase,
  verifyFactoryDatabase,
} from "./database-gateway.ts";
import {
  withJobTransaction,
  withProvisioningTransaction,
} from "./provisioning-database.ts";
import { scramVerifier } from "./runtime-access.ts";

async function login(factoryId: string, ref: string) {
  await withRuntimeTransaction(
    factoryId,
    ref,
    "read",
    async (client, schema, role) => {
      const result = await client.query(
        `SELECT 1 FROM "${schema}".app_roles WHERE current_user=$1 AND code='factory_admin' AND is_active AND is_system`,
        [role],
      );
      if (result.rowCount !== 1)
        throw new Error("ROTATION_VERIFICATION_FAILED");
    },
  );
}

// Operator-only job. Never accept a role, a project, a secret path or secret data.
export async function rotateRuntime(
  factoryId: string,
  expectedVersion: string,
) {
  assertCloudJob();
  const previous = runtimeSecretReference(factoryId, expectedVersion);
  const job = await withProvisioningTransaction(async (client) => {
    const result = await client.query<{ id: string }>(
      `SELECT j.id FROM platform_admin.factory_provisioning_jobs j
      JOIN platform_admin.factories f ON f.id=j.factory_id
      WHERE f.id=$1 AND f.status='INACTIVE' AND j.status='COMPLETED' AND j.current_step='COMPLETED'`,
      [factoryId],
    );
    if (result.rowCount !== 1) throw new Error("ROTATION_NOT_SUSPENDED");
    return { id: result.rows[0].id, factoryId, attempt: 0 };
  });
  await verifyFactoryDatabase(factoryId);
  const prepared = await prepareCredential(job, previous);
  if (prepared.published) return "ALREADY_ROTATED";
  const { ref, password } = prepared;
  return withProvisioningTransaction(async (worker) => {
    // Locks suspension and current reference until the verified switch commits.
    const pin = await operation(worker, job, previous, "READ");
    if (pin.ref !== ref) throw new Error("ROTATION_VERSION_CONFLICT");
    try {
      // Reconcile an acknowledged or uncertain ALTER before doing another write.
      await login(factoryId, ref);
    } catch (error) {
      if ((error as { code?: string })?.code !== "28P01") throw error;
      await login(factoryId, previous);
      const verifier = await scramVerifier(password);
      await withJobTransaction(
        "provisioner",
        async (client) => {
          const names = await lockVerifiedDatabase(client, factoryId);
          if (!(await inspectRuntimeLogin(client, names)))
            throw new Error("INVALID_FACTORY_RUNTIME_ROLE");
          await client.query(
            "SELECT set_config('ionflow.runtime_verifier',$1,true)",
            [verifier],
          );
          await client.query(`DO $rotate$ BEGIN
          EXECUTE format('ALTER ROLE %I PASSWORD %L','${names.schemaName}_login',current_setting('ionflow.runtime_verifier'));
        END $rotate$`);
          await operation(worker, job, previous, "READ");
        },
        "write",
      );
      await login(factoryId, ref);
    }
    await operation(worker, job, previous, "PUBLISH", ref);
    return "ROTATED";
  }, "write");
}

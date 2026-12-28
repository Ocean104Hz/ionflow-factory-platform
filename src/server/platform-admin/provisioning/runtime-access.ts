import "server-only";
import { createHash, createHmac, pbkdf2, randomBytes } from "node:crypto";
import { promisify } from "node:util";
import type { PoolClient } from "pg";
import { resolveFactoryAdmin } from "../../auth/firebase-admin.ts";
import { readAdminMembership } from "../../factory-runtime/membership.ts";
import { inspectRuntimeLogin } from "../../factory-runtime/runtime-role.ts";
import {
  operation,
  prepareCredential,
  verifyCredential,
} from "./cloud-resources.ts";
import { lockVerifiedDatabase } from "./database-gateway.ts";
import {
  withJobTransaction,
  withProvisioningTransaction,
} from "./provisioning-database.ts";
import type { ProvisioningJob } from "./provisioning-repository.ts";

// PostgreSQL SCRAM verifier for the restricted ASCII secret format. Never
// interpolate a plaintext password or verifier into a client SQL statement.
export async function scramVerifier(password: string) {
  const salt = randomBytes(16);
  const rounds = 16384;
  const key = await promisify(pbkdf2)(password, salt, rounds, 32, "sha256");
  const client = createHmac("sha256", key).update("Client Key").digest();
  const stored = createHash("sha256").update(client).digest("base64");
  const server = createHmac("sha256", key)
    .update("Server Key")
    .digest("base64");
  return [
    "SCRAM-SHA-256",
    rounds + ":" + salt.toString("base64"),
    stored + ":" + server,
  ].join("$");
}

async function identityFor(job: ProvisioningJob) {
  if (!job.adminEmail) throw new Error("FACTORY_ADMIN_MISSING");
  return resolveFactoryAdmin(job.adminEmail);
}
type Identity = Awaited<ReturnType<typeof identityFor>>;

async function fence(
  client: PoolClient,
  job: ProvisioningJob,
  identity: Identity,
) {
  const {
    rows: [row],
  } = await client.query(
    "SELECT platform_admin.lock_factory_access($1,$2,$3,$4,$5,$6) AS valid",
    [
      job.id,
      job.factoryId,
      job.attempt,
      job.step,
      identity.email,
      identity.uid,
    ],
  );
  if (row?.valid !== true) throw new Error("JOB_FENCE_REJECTED");
}

async function requireMembership(
  factoryId: string,
  ref: string,
  identity: Identity,
) {
  if (!(await readAdminMembership(factoryId, ref, identity)))
    throw new Error("FACTORY_ADMIN_NOT_READY");
}

export async function ensureAccess(job: ProvisioningJob) {
  if (job.step !== "CONFIGURING_ACCESS") throw new Error("INVALID_ACCESS_STEP");
  const identity = await identityFor(job);
  await withProvisioningTransaction(
    (worker) => fence(worker, job, identity),
    "write",
  );
  const prepared = await prepareCredential(job);
  if (prepared.published) throw new Error("INVALID_ACCESS_STEP");
  const { ref, password } = prepared;
  const verifier = await scramVerifier(password);
  await withProvisioningTransaction(async (worker) => {
    await fence(worker, job, identity);
    await withJobTransaction(
      "provisioner",
      async (client) => {
        const names = await lockVerifiedDatabase(client, job.factoryId);
        const { schemaName, appRole, ownerRole } = names;
        const login = schemaName + "_login";
        const exists = await inspectRuntimeLogin(client, names);
        if (!exists) {
          await client.query(
            "SELECT set_config('ionflow.runtime_verifier',$1,true)",
            [verifier],
          );
          await client.query(`DO $runtime$ BEGIN
          EXECUTE format('CREATE ROLE %I LOGIN NOINHERIT PASSWORD %L',
            '${login}',current_setting('ionflow.runtime_verifier'));
        END $runtime$`);
          await client.query(
            `GRANT "${appRole}" TO "${login}" WITH SET TRUE, INHERIT FALSE, ADMIN FALSE`,
          );
          if (!(await inspectRuntimeLogin(client, names)))
            throw new Error("INVALID_FACTORY_RUNTIME_ROLE");
        }
        await client.query(`SET LOCAL ROLE "${ownerRole}"`);
        await client.query(`LOCK TABLE "${schemaName}".app_users,"${schemaName}".app_roles,
        "${schemaName}".app_user_roles IN SHARE ROW EXCLUSIVE MODE`);
        if (!exists) {
          const grant = await client.query(
            `WITH first_user AS (
         INSERT INTO "${schemaName}".app_users(firebase_uid,email,display_name)
         SELECT $1,$2,left($2,120) WHERE NOT EXISTS(SELECT 1 FROM "${schemaName}".app_users)
         RETURNING id)
         INSERT INTO "${schemaName}".app_user_roles(user_id,role_id)
         SELECT u.id,r.id FROM first_user u,"${schemaName}".app_roles r
           WHERE r.code='factory_admin' AND r.is_active AND r.is_system`,
            [identity.uid, identity.email],
          );
          if (grant.rowCount !== 1) throw new Error("FACTORY_ADMIN_CONFLICT");
        }
        // A retry must not repair, reactivate or transfer an existing account.
        const state = await client.query(
          `SELECT 1 FROM "${schemaName}".app_users u
       JOIN "${schemaName}".app_user_roles ur ON ur.user_id=u.id
       JOIN "${schemaName}".app_roles r ON r.id=ur.role_id
       WHERE u.firebase_uid=$1 AND u.email=$2 AND u.is_active AND r.is_active
         AND r.code='factory_admin' AND r.is_system
         AND (SELECT count(*) FROM "${schemaName}".app_users)=1
         AND (SELECT count(*) FROM "${schemaName}".app_user_roles)=1`,
          [identity.uid, identity.email],
        );
        if (state.rowCount !== 1) throw new Error("FACTORY_ADMIN_CONFLICT");
        await fence(worker, job, identity);
      },
      "write",
    );
  }, "write");
  await requireMembership(job.factoryId, ref, identity);
}

export async function withAccessFence<T>(
  job: ProvisioningJob,
  work: (worker: PoolClient) => Promise<T>,
) {
  const identity = await identityFor(job);
  return withProvisioningTransaction(async (worker) => {
    await fence(worker, job, identity);
    const result = await work(worker);
    await fence(worker, job, identity);
    return result;
  }, "write");
}

export async function verifyAccess(job: ProvisioningJob) {
  if (
    !["VERIFYING", "CONFIGURING_STORAGE", "CONFIGURING_SALES_HUB"].includes(
      job.step,
    )
  )
    throw new Error("INVALID_ACCESS_STEP");
  const identity = await identityFor(job);
  const pin = await withProvisioningTransaction(async (worker) => {
    await fence(worker, job, identity);
    return operation(worker, job, "", "READ");
  }, "write");
  const secretReference = await verifyCredential(job, pin);
  await requireMembership(job.factoryId, secretReference, identity);
  await withProvisioningTransaction(
    (worker) => fence(worker, job, identity),
    "write",
  );
  return {
    factoryId: job.factoryId,
    secretReference,
    adminUid: identity.uid,
    ready: true,
  };
}

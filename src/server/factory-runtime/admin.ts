import "server-only";
import {
  assertFactoryIdentityReady,
  verifyFirebaseIdToken,
} from "../auth/firebase-admin.ts";
import { withPlatformTransaction } from "../platform-admin/database.ts";
import { buildFactoryDatabaseNames } from "../platform-admin/provisioning/factory-naming.ts";
import { runtimeInstance } from "./connection.ts";
import { readAdminMembership } from "./membership.ts";
import { runtimeSecretReference } from "./secret.ts";

export async function currentFactoryAdmin(factoryId: string, idToken: string) {
  assertFactoryIdentityReady();
  const token = await verifyFirebaseIdToken(idToken);
  if (token.email_verified !== true || !token.email || !token.uid) return null;
  const active = await activeFactory(factoryId);
  if (!active) return null;
  const member = await readAdminMembership(factoryId, active.ref, {
    uid: token.uid,
    email: token.email.toLowerCase(),
  });
  return member ? { member, jobId: active.jobId } : null;
}

export async function activeFactory(factoryId: string) {
  const names = buildFactoryDatabaseNames(factoryId);
  const ref = runtimeSecretReference(factoryId);
  return withPlatformTransaction(async (client) => {
    const result = await client.query(
      `SELECT f.code,j.id AS job FROM platform_admin.factories f
    JOIN platform_admin.factory_database_configs c ON c.factory_id=f.id
    JOIN platform_admin.factory_provisioning_jobs j ON j.factory_id=f.id
    WHERE f.id=$1 AND f.status='ACTIVE' AND c.schema_name=$2 AND c.owner_role=$3 AND c.app_role=$4
      AND c.instance_connection_name=$5 AND c.database_name='production' AND c.secret_reference=$6
      AND j.status='COMPLETED' AND j.current_step='COMPLETED' AND j.completed_at IS NOT NULL AND j.error_code IS NULL AND j.lease_until IS NULL`,
      [
        factoryId,
        names.schemaName,
        names.ownerRole,
        names.appRole,
        runtimeInstance,
        ref,
      ],
    );
    return result.rowCount === 1
      ? {
          factoryId,
          ref,
          code: result.rows[0].code as string,
          jobId: result.rows[0].job as string,
        }
      : null;
  });
}

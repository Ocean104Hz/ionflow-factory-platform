import { assertCloudJob } from "./cloud-resources.ts";
import "server-only";
import { checkBucket, verifySpace } from "../../factory-runtime/storage.ts";
import { callHub } from "../../factory-runtime/hub-client.ts";
import {
  platformOrigins,
  serviceEmail,
} from "../../factory-runtime/service-identity.ts";
import { withAccessFence } from "./runtime-access.ts";
import type { ProvisioningServices } from "./provisioning-worker.ts";
import type { ProvisioningJob } from "./provisioning-repository.ts";
import { withProvisioningTransaction } from "./provisioning-database.ts";

export class HubApprovalPending extends Error {
  constructor() {
    super("HUB_APPROVAL_REQUIRED");
  }
}
type Binding = Pick<
  ProvisioningJob,
  "id" | "factoryId" | "factoryCode" | "factoryName" | "attempt"
>;
async function binding(job: Binding, action: "bind" | "verify") {
  const { factoryId, factoryCode, factoryName, id, attempt } = job;
  const key = id + ":CONFIGURING_SALES_HUB";
  const res = await callHub(factoryId, action, key, {
    jobId: id,
    attempt,
    factoryCode,
    factoryName,
  });
  if (res.status >= 500 || [408, 429].includes(res.status))
    throw new Error("INTEGRATION_UNAVAILABLE");
  if (!res.ok) throw new Error("HUB_BINDING_DENIED");
  const data = await res.json();
  if (
    data?.factoryId !== factoryId ||
    data?.factoryCode !== factoryCode ||
    data?.connectionId !== id ||
    data?.caller !== serviceEmail(factoryId, "hf") ||
    data?.origin !== platformOrigins().platform ||
    data?.key !== key ||
    data?.attempt !== attempt
  )
    throw new Error("INVALID_HUB_BINDING");
  if (res.status === 202 && data.ready === false)
    throw new HubApprovalPending();
  if (res.status !== 200 || data.ready !== true)
    throw new Error("HUB_NOT_READY");
  return { factoryId, ready: true };
}

export const factoryServices: ProvisioningServices = {
  async assertReady() {
    assertCloudJob();
    platformOrigins();
    for (const direction of ["hf", "fh"] as const)
      serviceEmail("00000000-0000-4000-8000-000000000000", direction);
    await checkBucket();
  },
  async ensureStorage(job) {
    await withAccessFence(job, () => verifySpace(job.factoryId, job.id, true));
  },
  async ensureSalesHub(job) {
    await withAccessFence(job, () => binding(job, "bind"));
  },
  async verifyStorage(job) {
    await checkBucket();
    return verifySpace(job.factoryId, job.id);
  },
  verifySalesHub: (job) => binding(job, "verify"),
};

export async function setApproval(job: Binding, action: "WAIT" | "RESUME") {
  return withProvisioningTransaction(async (client) => {
    const result = await client.query(
      "SELECT platform_admin.factory_hub_approval($1,$2,$3,$4) AS ok",
      [job.id, job.factoryId, job.attempt, action],
    );
    if (result.rows[0]?.ok !== true) throw new Error("JOB_FENCE_REJECTED");
  }, "write");
}

// Job-only entry point for the queue trigger after Hub admin approval.
// A notification is a hint. Only a fresh authenticated handshake can wake a job.
export async function resumeApprovedFactory(jobId?: string) {
  const job = await withProvisioningTransaction(async (client) => {
    const { rows } = await client.query<Binding>(
      `SELECT j.id,j.factory_id AS "factoryId",j.attempt,f.code AS "factoryCode",f.name AS "factoryName"
 FROM platform_admin.factory_provisioning_jobs j JOIN platform_admin.factories f ON f.id=j.factory_id
 WHERE ($1::uuid IS NULL OR j.id=$1) AND j.status='PENDING' AND j.retry_after='infinity' AND j.error_code='HUB_APPROVAL_REQUIRED'
 AND f.status='PROVISIONING' AND j.current_step='CONFIGURING_SALES_HUB'
 ORDER BY random() LIMIT 1`,
      [jobId ?? null],
    );
    return rows[0];
  });
  if (!job) return false;
  await binding(job, "verify");
  await setApproval(job, "RESUME");
  return true;
}

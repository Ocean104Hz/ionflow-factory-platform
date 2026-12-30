import { randomUUID } from "node:crypto";
import { assertCloudJob, checkServiceIdentities } from "./cloud-resources.ts";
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
    await checkBucket();
  },
  async ensureStorage(job) {
    await withAccessFence(job, () => verifySpace(job.factoryId, job.id, true));
  },
  async verifyStorage(job) {
    await checkBucket();
    return verifySpace(job.factoryId, job.id);
  },
};

// Explicit operator action after activation. Never claims or reopens provisioning.
export async function connectFactoryHub(factoryId: string, jobId: string) {
  assertCloudJob();
  platformOrigins();
  const hf = serviceEmail(factoryId, "hf");
  const fh = serviceEmail(factoryId, "fh");
  if (hf.split("@")[1] === fh.split("@")[1])
    throw new Error("INVALID_SERVICE_IDENTITY");
  const claim = randomUUID();
  const transition = (action: "CLAIM" | "PIN" | "WAITING_APPROVAL" | "CONNECTED" | "FAILED", pin: string | null = null) =>
    withProvisioningTransaction(async (client) => {
      const { rows: [row] } = await client.query(
        "SELECT platform_admin.factory_hub_link($1,$2,$3,$4,$5) AS link",
        [jobId, factoryId, claim, action, pin],
      );
      const result = row?.link;
      const expected = action === "PIN" ? "PINNED" : action;
      if (action === "CLAIM"
        ? !["CONNECTED", "CLAIMED"].includes(result?.status)
        : result?.status !== expected) throw new Error("HUB_FENCE_REJECTED");
      return result as {status: string; attempt: number; factoryCode: string; factoryName: string; identities: string | null};
    }, "write");

  const link = await transition("CLAIM");
  if (link.status === "CONNECTED") return "CONNECTED";
  const job = { id: jobId, factoryId, attempt: link.attempt,
    factoryCode: link.factoryCode, factoryName: link.factoryName };
  let pin: string | undefined;
  try {
    pin = await checkServiceIdentities(job, true, link.identities);
    await transition("PIN", pin);
    // bind is idempotent on the original job ID. An approval requires a fresh
    // independent verification and confirmation that neither identity changed.
    await binding(job, "bind");
    await binding(job, "verify");
    await checkServiceIdentities(job, false, pin);
  } catch (error) {
    if (error instanceof HubApprovalPending && pin) {
      await transition("WAITING_APPROVAL", pin);
      return "WAITING_APPROVAL";
    }
    await transition("FAILED");
    throw error;
  }
  // Do not issue a competing failure after a lost COMMIT acknowledgement.
  await transition("CONNECTED", pin);
  return "CONNECTED";
}

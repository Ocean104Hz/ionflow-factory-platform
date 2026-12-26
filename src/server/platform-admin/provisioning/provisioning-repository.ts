import "server-only";

import { withProvisioningTransaction } from "./provisioning-database.ts";

export const steps = [
  "PROVISIONING_DATABASE",
  "CONFIGURING_ACCESS",
  "CONFIGURING_STORAGE",
  "CONFIGURING_SALES_HUB",
  "VERIFYING",
] as const;
export type ProvisioningStep = (typeof steps)[number];

export type ProvisioningJob = Readonly<{
  id: string;
  factoryId: string;
  factoryCode: string;
  factoryName: string;
  adminEmail: string | null;
  attempt: number;
  step: ProvisioningStep;
  exhausted: boolean;
}>;

export async function claimNextProvisioningJob(): Promise<ProvisioningJob | null> {
  return withProvisioningTransaction(async (client) => {
    const {
      rows: [job],
    } = await client.query<ProvisioningJob>(`
      SELECT job_id AS id, factory_id AS "factoryId", factory_code AS "factoryCode",
        factory_name AS "factoryName", admin_email AS "adminEmail", attempt, step, exhausted
      FROM platform_admin.claim_factory_job()
    `);
    if (!job) return null;
    if (
      !steps.includes(job.step) ||
      !Number.isSafeInteger(job.attempt) ||
      job.attempt < 1
    )
      throw new Error("INVALID_PROVISIONING_CLAIM");
    return job;
  }, "write");
}

export async function transitionJob(
  job: ProvisioningJob,
  action: "ADVANCE" | "FAIL" | "RETRY",
  errorCode: string | null = null,
) {
  return withProvisioningTransaction(async (client) => {
    const {
      rows: [row],
    } = await client.query<{ result: string }>(
      "SELECT platform_admin.transition_factory_job($1,$2,$3,$4,$5,$6,NULL) AS result",
      [job.id, job.factoryId, job.attempt, job.step, action, errorCode],
    );
    if (action === "ADVANCE") {
      const next = steps[steps.indexOf(job.step) + 1];
      if (!next || row.result !== next)
        throw new Error("INVALID_PROVISIONING_TRANSITION");
      return next;
    }
    if (
      row.result === "FAILED" ||
      (action === "RETRY" && row.result === "PENDING")
    )
      return row.result;
    throw new Error("INVALID_PROVISIONING_OUTCOME");
  }, "write");
}

import "server-only";
import { factoryDatabaseExecutor } from "./database-executor.ts";
import { verifyFactoryDatabase } from "./database-gateway.ts";
import { JobCommitUncertain } from "./provisioning-database.ts";
import {
  claimNextProvisioningJob,
  transitionJob,
  type ProvisioningJob,
} from "./provisioning-repository.ts";
import {
  completeProvisioningJob,
  type FactoryVerification,
} from "./provisioning-completion.ts";

type Operation = ProvisioningJob & { idempotencyKey: string };
// The key survives retries. Adapters must reconcile by key and reject an older
// attempt when the external system supports fencing.
export type ProvisioningServices = FactoryVerification & {
  assertReady(): Promise<void>;
  ensureAccess(operation: Operation): Promise<void>;
  ensureStorage(operation: Operation): Promise<void>;
  ensureSalesHub(operation: Operation): Promise<void>;
};

type JobResult = { jobId: string; factoryId: string; attempt: number };
export type ProvisioningResult =
  | { status: "IDLE" }
  | { status: "BLOCKED"; errorCode: string }
  | (JobResult & { status: "COMPLETED" })
  | (JobResult & {
      status: "FAILED" | "RETRY_SCHEDULED" | "DEFERRED";
      errorCode: string;
    });

// Integrations may request a retry only for a transient, idempotent operation.
export class RetryableProvisioningError extends Error {}
function transient(error: unknown) {
  if (error instanceof RetryableProvisioningError) return true;
  if (!(error instanceof Error)) return false;
  const code = "code" in error ? error.code : null;
  return (
    (typeof code === "string" &&
      [
        "40001",
        "40P01",
        "55P03",
        "57014",
        "08006",
        "57P01",
        "ECONNRESET",
        "ETIMEDOUT",
        "ECONNREFUSED",
      ].includes(code)) ||
    ["FACTORY_COMMIT_NOT_APPLIED", "FACTORY_COMMIT_UNCERTAIN"].includes(
      error.message,
    )
  );
}

async function ensureDatabase(job: ProvisioningJob) {
  if (job.attempt > 1) {
    // A crash can occur after the database COMMIT but before the registry
    // checkpoint. Only proven absence permits a new creation attempt.
    try {
      await verifyFactoryDatabase(job.factoryId);
      return;
    } catch (error) {
      if (
        !(error instanceof Error) ||
        error.message !== "FACTORY_DATABASE_ABSENT"
      )
        throw error;
    }
  }
  await factoryDatabaseExecutor.execute(job.factoryId);
}

export async function runProvisioningWorker(
  services?: ProvisioningServices,
): Promise<ProvisioningResult> {
  if (process.env.FACTORY_PROVISIONING_ENABLED !== "true")
    return { status: "BLOCKED", errorCode: "PROVISIONING_DISABLED" };
  if (
    !services ||
    ![
      services.assertReady,
      services.ensureAccess,
      services.ensureStorage,
      services.ensureSalesHub,
      services.verifyAccess,
      services.verifyStorage,
      services.verifySalesHub,
    ].every((fn) => typeof fn === "function")
  )
    return { status: "BLOCKED", errorCode: "INTEGRATIONS_NOT_READY" };
  try {
    await services.assertReady();
    await factoryDatabaseExecutor.prepare(
      "00000000-0000-4000-8000-000000000000",
    );
    await factoryDatabaseExecutor.assertReady();
  } catch {
    return { status: "BLOCKED", errorCode: "PROVISIONING_NOT_READY" };
  }

  let job: ProvisioningJob | null;
  try {
    job = await claimNextProvisioningJob();
  } catch (error) {
    return {
      status: "BLOCKED",
      errorCode:
        error instanceof JobCommitUncertain
          ? "CLAIM_COMMIT_UNCERTAIN"
          : "CLAIM_FAILED",
    };
  }
  if (!job) return { status: "IDLE" };
  const ids = { jobId: job.id, factoryId: job.factoryId, attempt: job.attempt };
  if (job.exhausted)
    return { ...ids, status: "FAILED", errorCode: "LEASE_EXHAUSTED" };
  const deferred = (errorCode: string): ProvisioningResult => ({
    ...ids,
    status: "DEFERRED",
    errorCode,
  });

  let resume = job.step !== "PROVISIONING_DATABASE" && job.step !== "VERIFYING";
  for (;;) {
    const operation = { ...job, idempotencyKey: job.id + ":" + job.step };
    try {
      if (resume) {
        await verifyFactoryDatabase(job.factoryId);
        resume = false;
      }
      switch (job.step) {
        case "PROVISIONING_DATABASE":
          await ensureDatabase(job);
          break;
        case "CONFIGURING_ACCESS":
          await services.ensureAccess(operation);
          break;
        case "CONFIGURING_STORAGE":
          await services.ensureStorage(operation);
          break;
        case "CONFIGURING_SALES_HUB":
          await services.ensureSalesHub(operation);
          break;
        case "VERIFYING":
          await completeProvisioningJob(job, services);
          return { ...ids, status: "COMPLETED" };
      }
    } catch (error) {
      if (error instanceof JobCommitUncertain)
        return deferred("COMPLETION_COMMIT_UNCERTAIN");
      if (error instanceof Error && error.message === "JOB_FENCE_REJECTED")
        return deferred("JOB_FENCE_REJECTED");
      const errorCode = job.step + "_FAILED";
      try {
        const result = await transitionJob(
          job,
          transient(error) ? "RETRY" : "FAIL",
          errorCode,
        );
        return {
          ...ids,
          status: result === "PENDING" ? "RETRY_SCHEDULED" : "FAILED",
          errorCode,
        };
      } catch {
        return deferred("JOB_OUTCOME_UNCONFIRMED");
      }
    }
    try {
      const step = await transitionJob(job, "ADVANCE");
      if (step === "PENDING" || step === "FAILED")
        return deferred("JOB_STATE_CONFLICT");
      job = { ...job, step };
    } catch {
      // This write might have committed. Do not issue a competing failure
      // transition or repeat the previous side effect.
      return deferred("JOB_CHECKPOINT_UNCONFIRMED");
    }
  }
}


import "server-only";

import {
  claimNextProvisioningJob,
  updateProvisioningStep,
  failProvisioningJob,
  type ProvisioningJob,
} from "./provisioning-repository.ts";

import {
  buildFactorySchemaPlan,
  type FactorySchemaPlan,
} from "./schema-provisioner.ts";

import {
  prepareFactoryMigrations,
  type PreparedMigration,
} from "./migration-runner.ts";

export type ProvisioningResult =
  | {
      status: "IDLE";
    }
  | {
      status: "BLOCKED";
      errorCode: string;
    }
  | {
      status: "COMPLETED";
      jobId: string;
      factoryId: string;
    }
  | {
      status: "FAILED";
      jobId: string;
      factoryId: string;
      errorCode: string;
    };

export type ProvisioningExecutor = {
  assertReady(): Promise<void>;

  createDatabaseObjects(
    plan: FactorySchemaPlan,
  ): Promise<void>;

  runMigrations(
    plan: FactorySchemaPlan,
    migrations: PreparedMigration[],
  ): Promise<void>;

  configureAccess(
    job: ProvisioningJob,
    plan: FactorySchemaPlan,
  ): Promise<void>;

  configureStorage(
    job: ProvisioningJob,
  ): Promise<void>;

  configureSalesHub(
    job: ProvisioningJob,
  ): Promise<void>;

  verifyFactory(
    job: ProvisioningJob,
    plan: FactorySchemaPlan,
  ): Promise<void>;

  completeJob(
    job: ProvisioningJob,
    plan: FactorySchemaPlan,
  ): Promise<void>;
};

export async function runProvisioningWorker(
  executor: ProvisioningExecutor,
): Promise<ProvisioningResult> {
  if (
    process.env.FACTORY_PROVISIONING_ENABLED
    !== "true"
  ) {
    return {
      status: "BLOCKED",
      errorCode: "PROVISIONING_DISABLED",
    };
  }

  // ตรวจสอบความพร้อมก่อนหยิบงานจากคิว
  try {
    await executor.assertReady();

    await prepareFactoryMigrations(
      "00000000-0000-4000-8000-000000000000",
    );
  } catch {
    return {
      status: "BLOCKED",
      errorCode: "PROVISIONING_NOT_READY",
    };
  }

  const job = await claimNextProvisioningJob();

  if (!job) {
    return {
      status: "IDLE",
    };
  }

  let errorCode = "PREPARATION_FAILED";

  try {
    const plan = buildFactorySchemaPlan(
      job.factoryId,
    );

    const migrations =
      await prepareFactoryMigrations(
        job.factoryId,
      );

    errorCode = "DATABASE_CREATION_FAILED";

    await updateProvisioningStep(
      job.id,
      "CREATING_ROLES",
    );

    await executor.createDatabaseObjects(plan);

    errorCode = "MIGRATION_FAILED";

    await updateProvisioningStep(
      job.id,
      "RUNNING_MIGRATIONS",
    );

    await executor.runMigrations(
      plan,
      migrations,
    );

    errorCode = "ACCESS_CONFIGURATION_FAILED";

    await updateProvisioningStep(
      job.id,
      "CONFIGURING_ACCESS",
    );

    await executor.configureAccess(job, plan);

    errorCode = "STORAGE_CONFIGURATION_FAILED";

    await updateProvisioningStep(
      job.id,
      "CONFIGURING_STORAGE",
    );

    await executor.configureStorage(job);

    errorCode = "SALES_HUB_CONFIGURATION_FAILED";

    await updateProvisioningStep(
      job.id,
      "CONFIGURING_SALES_HUB",
    );

    await executor.configureSalesHub(job);

    errorCode = "FACTORY_VERIFICATION_FAILED";

    await updateProvisioningStep(
      job.id,
      "VERIFYING",
    );

    await executor.verifyFactory(job, plan);

  } catch {
    await failProvisioningJob(
      job.id,
      errorCode,
    );

    return {
      status: "FAILED",
      jobId: job.id,
      factoryId: job.factoryId,
      errorCode,
    };
  }

  // ต้องบันทึก COMPLETED และ ACTIVE
  // ภายใน Transaction เดียวกัน
  await executor.completeJob(
    job,
    buildFactorySchemaPlan(job.factoryId),
  );

  return {
    status: "COMPLETED",
    jobId: job.id,
    factoryId: job.factoryId,
  };
}

import "server-only";

import {
  buildFactorySchemaPlan,
  type FactorySchemaPlan,
} from "./schema-provisioner.ts";

import {
  prepareFactoryMigrations,
  type PreparedMigration,
} from "./migration-runner.ts";

import { DatabaseBackend } from "./database-backend.ts";

import { factoryProvisioningGateway } from "./database-gateway.ts";

export type FactoryDatabaseRequest = {
  factoryId: string;
};

export type FactoryDatabaseResult = {
  factoryId: string;
  schemaName: string;
  ownerRole: string;
  appRole: string;
  migrationCount: number;
};

export type FactoryDatabaseBackend = {
  assertReady(): Promise<void>;

  provisionFactory(
    request: FactoryDatabaseRequest,
  ): Promise<FactoryDatabaseResult>;
};

export class FactoryDatabaseExecutor {
  private readonly backend: FactoryDatabaseBackend;
  constructor(backend: FactoryDatabaseBackend) {
    this.backend = backend;
  }

  async assertReady(): Promise<void> {
    if (process.env.FACTORY_PROVISIONING_ENABLED !== "true") {
      throw new Error("PROVISIONING_DISABLED");
    }

    await this.backend.assertReady();
  }

  async prepare(factoryId: string): Promise<{
    plan: FactorySchemaPlan;
    migrations: PreparedMigration[];
  }> {
    const plan = buildFactorySchemaPlan(factoryId);

    const migrations = await prepareFactoryMigrations(plan.factoryId);

    if (migrations.length === 0) {
      throw new Error("FACTORY_MIGRATIONS_EMPTY");
    }

    return {
      plan,
      migrations,
    };
  }

  async execute(factoryId: string): Promise<FactoryDatabaseResult> {
    await this.assertReady();

    const { plan, migrations } = await this.prepare(factoryId);

    const result = await this.backend.provisionFactory({
      factoryId: plan.factoryId,
    });

    if (
      result.factoryId !== plan.factoryId ||
      result.schemaName !== plan.names.schemaName ||
      result.ownerRole !== plan.names.ownerRole ||
      result.appRole !== plan.names.appRole ||
      result.migrationCount !== migrations.length
    ) {
      throw new Error("FACTORY_DATABASE_RESULT_MISMATCH");
    }

    return result;
  }
}

export const factoryDatabaseExecutor = new FactoryDatabaseExecutor(
  new DatabaseBackend(factoryProvisioningGateway),
);

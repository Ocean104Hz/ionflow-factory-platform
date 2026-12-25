
import "server-only";

import {
  type FactoryDatabaseBackend,
  type FactoryDatabaseRequest,
  type FactoryDatabaseResult,
} from "./database-executor.ts";

import {
  buildFactoryDatabaseNames,
} from "./factory-naming.ts";

import {
  prepareFactoryMigrations,
} from "./migration-runner.ts";

export type FactoryProvisioningGateway = {
  assertReady(): Promise<void>;

  provision(
    factoryId: string,
  ): Promise<FactoryDatabaseResult>;
};

export class DatabaseBackend
  implements FactoryDatabaseBackend
{
  constructor(
    private readonly gateway: FactoryProvisioningGateway,
  ) {}

  async assertReady(): Promise<void> {
    if (
      process.env.FACTORY_PROVISIONING_ENABLED !== "true"
    ) {
      throw new Error("PROVISIONING_DISABLED");
    }

    await this.gateway.assertReady();
  }

  async provisionFactory(
    request: FactoryDatabaseRequest,
  ): Promise<FactoryDatabaseResult> {
    await this.assertReady();

    const factoryId = request.factoryId
      .trim()
      .toLowerCase();

    const names = buildFactoryDatabaseNames(
      factoryId,
    );

    const migrations =
      await prepareFactoryMigrations(factoryId);

    const result =
      await this.gateway.provision(factoryId);

    if (
      result.factoryId !== factoryId ||
      result.schemaName !== names.schemaName ||
      result.ownerRole !== names.ownerRole ||
      result.appRole !== names.appRole ||
      result.migrationCount !== migrations.length
    ) {
      throw new Error(
        "FACTORY_PROVISIONING_RESULT_INVALID",
      );
    }

    return result;
  }
}

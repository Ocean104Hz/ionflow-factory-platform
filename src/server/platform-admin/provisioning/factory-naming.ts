
import "server-only";

export type FactoryDatabaseNames = {
  schemaName: string;
  ownerRole: string;
  appRole: string;
};

export function buildFactoryDatabaseNames(
  factoryId: string,
): FactoryDatabaseNames {
  const normalizedId = factoryId
    .trim()
    .toLowerCase();

  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(
      normalizedId,
    )
  ) {
    throw new Error("INVALID_FACTORY_ID");
  }

  const identifier = normalizedId.replace(/-/g, "");

  const schemaName = `factory_${identifier}`;
  const ownerRole = `${schemaName}_owner`;
  const appRole = `${schemaName}_app`;

  return {
    schemaName,
    ownerRole,
    appRole,
  };
}

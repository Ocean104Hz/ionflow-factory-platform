
import "server-only";

import targets from "../../../config/factory-targets.json" with {
  type: "json",
};

export interface FactoryDatabaseTarget {
  readonly database: string;
  readonly schema: string;
  readonly appUser: string;
  readonly owner: string;
  readonly instance: string;
  readonly localHost: string;
  readonly localPort: number;
}

export const FACTORY_DATABASE_TARGETS:
  readonly FactoryDatabaseTarget[] = targets;

export function findFactoryDatabaseTarget(
  database: string,
  schema: string,
  candidates: readonly FactoryDatabaseTarget[] =
    FACTORY_DATABASE_TARGETS,
): FactoryDatabaseTarget | undefined {
  const matches = candidates.filter(
    (target) =>
      target.database === database &&
      target.schema === schema,
  );

  if (matches.length !== 1) {
    return undefined;
  }

  return matches[0];
}

import "server-only";
import { readCurrentFactoryUser } from "../auth/server-auth.ts";
import { createMembershipGuards } from "./membership.ts";
import { getFactoryDatabasePool } from "../auth/access-repository.ts";
import { requireModuleOperation } from "./modules.ts";

export function requireFactoryModuleOperation(
  factoryId: string,
  key: string,
  action: string,
) {
  return requireModuleOperation(
    getFactoryDatabasePool(),
    readCurrentFactoryUser,
    factoryId,
    key,
    action,
  );
}

// Keep the legacy sign-in boundary. Nothing in the business routes imports this yet.
export const {
  listAuthorizedFactories,
  requireFactoryAccess,
  requireScopedFactoryRole,
  requireScopedFactoryModule,
} = createMembershipGuards(readCurrentFactoryUser);

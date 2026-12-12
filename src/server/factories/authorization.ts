import "server-only";
import { readCurrentFactoryUser } from "../auth/server-auth.ts";
import { createMembershipGuards } from "./membership.ts";

// Keep the legacy sign-in boundary. Nothing in the business routes imports this yet.
export const {
  listAuthorizedFactories,
  requireFactoryAccess,
  requireScopedFactoryRole,
  requireScopedFactoryModule,
} = createMembershipGuards(readCurrentFactoryUser);

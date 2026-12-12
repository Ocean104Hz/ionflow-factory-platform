import "server-only";
import { FactoryAuthError } from "../auth/auth-service.ts";

export const readinessChecks = Object.freeze([
  "companyVerified", "factoryVerified", "membershipApproved", "authorizationReady",
  "scopedDatabaseReady", "businessModuleReady", "factoryModuleEnabled",
  "legacyRoutesProtected", "isolationVerified",
] as const);

export type Readiness = Readonly<Record<typeof readinessChecks[number], boolean>>;

// No production activation source in Phase 2B. Future decisions must be resolved
// for the selected factory, module and action, never from request flags.
export function requireFactoryActivation(evidence?: Partial<Readiness>): void {
  if (!evidence || !readinessChecks.every(key => Object.hasOwn(evidence, key) && evidence[key] === true)) {
    throw new FactoryAuthError("ACCESS_DENIED", 403);
  }
}

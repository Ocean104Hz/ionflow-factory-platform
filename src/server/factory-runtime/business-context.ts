import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import type { Pool } from "pg";
import type { AuthenticatedFactoryUser } from "../auth/auth-service.ts";

export type BusinessContext = {
  factory: { id: string; code: string; name: string };
  user: AuthenticatedFactoryUser;
  schema: string;
  jobId: string;
  pool: Pool;
};

// Only entered by the server dispatcher after checking the sealed session.
export const businessRequests = new AsyncLocalStorage<BusinessContext>();
export function businessContext() {
  return businessRequests.getStore();
}

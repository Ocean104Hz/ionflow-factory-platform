import "server-only";
import { readCurrentFactoryUser } from "../auth/server-auth.ts";
import { createFactoryTransactions } from "../database/factory-transaction.ts";

// No business operation or factory has cleared the activation gate yet.
export const { resolveFactoryContext, withFactoryRead, withFactoryWrite } =
  createFactoryTransactions(readCurrentFactoryUser);

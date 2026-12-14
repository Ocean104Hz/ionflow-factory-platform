import "server-only";
import type { Client } from "pg";
import type { FactoryContext } from "../factories/membership.ts";

// Called only after the pinned client has verified the target and scoped grant.
export async function installTransactionContext(
  client: Pick<Client, "query">,
  { factoryId, companyId, userId }: FactoryContext,
) {
  await client.query(
    `SELECT set_config('ionflow.factory_id',$1,true),
      set_config('ionflow.company_id',$2,true), set_config('ionflow.user_id',$3,true)`,
    [factoryId, companyId, userId],
  );
}

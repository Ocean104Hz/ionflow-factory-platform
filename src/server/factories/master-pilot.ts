import "server-only";
import type { createFactoryTransactions } from "../database/factory-transaction.ts";
import { FactoryAuthError } from "../auth/auth-service.ts";

type Boundary = ReturnType<typeof createFactoryTransactions>;
type ScopedReader = Parameters<Parameters<Boundary["withFactoryRead"]>[1]>[0];
type Filter = { active?: boolean; search?: string };
type Kind = "sites" | "warehouses";
type Master = { id: string; code: string; name: string; active: boolean };
export type MasterResult = Master & {
  revision?: string;
  kind: Kind;
  version: string;
  site: Master | null;
};
const deny = () => new FactoryAuthError("ACCESS_DENIED", 403);

// Bind only from the disposable harness. No production operation or browser-facing route.
export function masterPilot(boundary: Boundary, cluster: string) {
  async function read(
    factorySelector: string,
    kind: Kind,
    filter: Filter = {},
    id: string | null = null,
    code: string | null = null,
  ) {
    if (
      process.env.NODE_ENV !== "test" ||
      process.env.K_SERVICE ||
      !/^preview-[0-9a-f]{32}$/.test(cluster) ||
      cluster !== process.env.FACTORY_PREVIEW_CLUSTER
    )
      throw deny();
    if (
      (filter.active !== undefined && typeof filter.active !== "boolean") ||
      (filter.search !== undefined &&
        (typeof filter.search !== "string" || filter.search.length > 100))
    )
      throw new TypeError("Invalid filter");
    const context = await boundary.resolveFactoryContext(factorySelector);
    return boundary.withFactoryRead(context, async (db) => {
      // Same pinned client as the repository. Never accept an environment flag alone.
      const check =
        await db.query`SELECT 1 WHERE current_setting('cluster_name')=${cluster}
    AND inet_server_addr()='127.0.0.1'::inet AND inet_server_port()=59637
    AND current_setting('transaction_read_only')='on' AND current_user=session_user
    AND current_user='foliar_fertilizer_app' AND current_database()='production'
    AND current_setting('ionflow.factory_id')=${db.factoryId}
    AND current_setting('ionflow.company_id')=${db.companyId}
    AND current_setting('ionflow.user_id')=${db.userId}`;
      if (check.length !== 1) throw deny();
      return selectMasters(db, kind, filter, id, code);
    });
  }
  return {
    listSites: (factory: string, filter?: Filter) =>
      read(factory, "sites", filter),
    listWarehouses: (factory: string, filter?: Filter) =>
      read(factory, "warehouses", filter),
    async warehouseById(factory: string, id: string) {
      if (typeof id !== "string" || !/^[a-zA-Z0-9_-]{1,100}$/.test(id))
        throw new TypeError("Invalid ID");
      return (await read(factory, "warehouses", {}, id))[0] ?? null;
    },
    async warehouseByCode(factory: string, code: string) {
      if (
        typeof code !== "string" ||
        !/^[a-zA-Z0-9_-]{1,30}$/.test(code.trim())
      )
        throw new TypeError("Invalid code");
      return (
        (await read(factory, "warehouses", {}, null, code.trim()))[0] ?? null
      );
    },
  };
}

// Shared by the pilot harness and the verified, transaction-bound preview reader.
export async function selectMasters(
  db: ScopedReader,
  kind: Kind,
  filter: Filter,
  id: string | null,
  code: string | null,
): Promise<MasterResult[]> {
  const rows = await db.query`
 SELECT m.id,m.kind,m.code,m.name,m.active,m.version::text AS version,
 CASE WHEN p.id IS NOT NULL THEN jsonb_build_object('id',p.id,'code',p.code,'name',p.name,'active',p.active) END AS site
 FROM foliar_fertilizer.factory_scoped_masters m
 LEFT JOIN foliar_fertilizer.factory_scoped_masters p
 ON p.factory_id=m.factory_id AND p.kind='sites' AND p.id=m.parent_id
 WHERE m.factory_id=${db.factoryId}::uuid AND m.kind=${kind}
 AND (${id}::text IS NULL OR m.id=${id})
 AND (${code}::text IS NULL OR upper(m.code)=upper(${code}::text))
 AND (${filter.active ?? null}::boolean IS NULL OR m.active=${filter.active ?? null})
 AND strpos(lower(m.code||' '||m.name),lower(${filter.search?.trim() ?? ""}::text))>0
 ORDER BY m.code,m.id`;
  return rows as MasterResult[];
}

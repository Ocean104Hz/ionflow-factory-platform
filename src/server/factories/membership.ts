import "server-only";
import type { Client } from "pg";
import { getFactoryDatabasePool } from "../auth/access-repository.ts";
import { FactoryAuthError, type AuthenticatedFactoryUser } from "../auth/auth-service.ts";

type SessionReader = () => Promise<Pick<AuthenticatedFactoryUser, "id" | "firebaseUid"> | null>;

type Membership = {
  userId: string;
  companyId: string;
  companyStatus: "ACTIVE";
  factoryId: string;
  factoryCode: string;
  factoryStatus: "ACTIVE";
  roles: string[];
  modules: string[];
};

export type FactoryContext = Readonly<Omit<Membership, "roles" | "modules"> & {
  roles: readonly string[];
  modules: readonly string[];
}>;

// A role may grant no modules. Filter inactive modules without suppressing that role.
const membershipSql = `
  SELECT u.id::text AS "userId", c.id AS "companyId", c.status AS "companyStatus",
         f.id AS "factoryId", f.code AS "factoryCode", f.status AS "factoryStatus",
         array_agg(DISTINCT r.code ORDER BY r.code) AS roles,
         COALESCE(array_agg(DISTINCT m.module_key ORDER BY m.module_key)
                  FILTER (WHERE m.module_key IS NOT NULL), '{}'::text[]) AS modules
  FROM foliar_fertilizer.app_users u
  JOIN foliar_fertilizer.user_factory_access a ON a.user_id=u.id AND a.is_active
  JOIN foliar_fertilizer.factories f ON f.id=a.factory_id AND f.status='ACTIVE'
  JOIN foliar_fertilizer.companies c ON c.id=f.company_id AND c.status='ACTIVE'
  JOIN foliar_fertilizer.user_factory_roles fr ON (fr.user_id,fr.factory_id)=(a.user_id,a.factory_id)
  JOIN foliar_fertilizer.app_roles r ON r.id=fr.role_id AND r.is_active
  LEFT JOIN foliar_fertilizer.app_role_modules rm ON rm.role_id=r.id
  LEFT JOIN foliar_fertilizer.app_modules m ON m.module_key=rm.module_key AND m.is_active
  WHERE u.is_active AND u.id=$1::bigint AND u.firebase_uid=$2`;
const groupSql = " GROUP BY u.id,c.id,f.id ORDER BY f.code";
const denied = () => new FactoryAuthError("ACCESS_DENIED", 403);

function freezeContext(row: Membership): FactoryContext {
  return Object.freeze({ ...row, roles: Object.freeze(row.roles), modules: Object.freeze(row.modules) });
}

// Server composition only. Each call re-verifies identity and reads one fresh SQL snapshot.
// No guard accepts a previously issued context as authority.
export function createMembershipGuards(readSession: SessionReader, connection?: Pick<Client, "query">) {
  async function lookup(factoryId: unknown, list: boolean) {
    try {
      const user = await readSession();
      if (!user) throw new FactoryAuthError("INVALID_CREDENTIALS", 401);
      const values = [user.id, user.firebaseUid];
      if (!list) {
        if (typeof factoryId !== "string" ||
            !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(factoryId)) throw denied();
        values.push(factoryId);
      }
      const sql = membershipSql + (list ? "" : " AND a.factory_id=$3::uuid") + groupSql;
      const { rows } = await (connection ?? getFactoryDatabasePool()).query<Membership>(sql, values);
      return rows.map(freezeContext);
    } catch (error) {
      if (error instanceof FactoryAuthError) throw error;
      throw new FactoryAuthError("AUTH_UNAVAILABLE", 503);
    }
  }

  async function requireFactoryAccess(factoryId: string): Promise<FactoryContext> {
    const rows = await lookup(factoryId, false);
    if (rows.length !== 1) throw denied();
    return rows[0];
  }

  return {
    listAuthorizedFactories: () => lookup(null, true),
    requireFactoryAccess,
    async requireScopedFactoryRole(factoryId: string, role: string) {
      const context = await requireFactoryAccess(factoryId);
      if (!context.roles.includes(role)) throw denied();
      return context;
    },
    // Only an assignment check. Factory module enablement is a separate Phase 5 gate.
    async requireScopedFactoryModule(factoryId: string, moduleKey: string) {
      const context = await requireFactoryAccess(factoryId);
      if (!context.modules.includes(moduleKey)) throw denied();
      return context;
    },
  };
}

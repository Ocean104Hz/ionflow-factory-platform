import "server-only";
import type { PoolClient } from "pg";
import { getFactoryDatabasePool } from "../auth/access-repository.ts";
import { FactoryAuthError } from "../auth/auth-service.ts";
import { createMembershipGuards, type FactoryContext } from "../factories/membership.ts";
import { requireFactoryActivation, type Readiness } from "../factories/activation.ts";
import type { DatabaseRow, SqlValue } from "./database.ts";

type Operation = Readonly<{
  module: string;
  action: string;
  role: string;
  mode: "read" | "write";
}>;
type SessionReader = Parameters<typeof createMembershipGuards>[0];
type Policy = (context: FactoryContext, mode: Operation["mode"]) =>
  Promise<{ operation: Operation; readiness: Readiness } | null>;
type Scope = Pick<FactoryContext, "userId" | "companyId" | "factoryId">;
type Work<T> = (db: Readonly<Scope & {
  query(strings: TemplateStringsArray, ...params: SqlValue[]): Promise<DatabaseRow[]>;
}>) => Promise<T>;

const deny = () => new FactoryAuthError("ACCESS_DENIED", 403);
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const clean = `SELECT nullif(current_setting('ionflow.factory_id', true),'') IS NULL
  AND nullif(current_setting('ionflow.company_id', true),'') IS NULL
  AND nullif(current_setting('ionflow.user_id', true),'') IS NULL AS clean`;

// Recheck this exact role → module grant on the pinned client. Separate grants
// from different roles cannot be combined to manufacture an operation.
async function installScope(client: PoolClient, context: FactoryContext, uid: string, op: Operation) {
  const { factoryId, companyId, userId } = context;
  const result = await client.query(`
    SELECT 1 FROM foliar_fertilizer.app_users u
    JOIN foliar_fertilizer.user_factory_access a ON a.user_id=u.id AND a.is_active
    JOIN foliar_fertilizer.factories f ON f.id=a.factory_id AND f.status='ACTIVE'
    JOIN foliar_fertilizer.companies c ON c.id=f.company_id AND c.status='ACTIVE'
    JOIN foliar_fertilizer.user_factory_roles fr ON (fr.user_id,fr.factory_id)=(a.user_id,a.factory_id)
    JOIN foliar_fertilizer.app_roles r ON r.id=fr.role_id AND r.is_active
    JOIN foliar_fertilizer.app_role_modules rm ON rm.role_id=r.id
    JOIN foliar_fertilizer.app_modules m ON m.module_key=rm.module_key AND m.is_active
    JOIN pg_roles runtime ON runtime.rolname=current_user
    WHERE u.is_active AND u.id=$1::bigint AND u.firebase_uid=$2
      AND c.id=$3::uuid AND f.id=$4::uuid AND f.code=$5 AND r.code=$6 AND m.module_key=$7
      AND current_user='foliar_fertilizer_app' AND current_database()='production'
      AND NOT runtime.rolsuper AND NOT runtime.rolbypassrls
      AND NOT pg_has_role(current_user,'foliar_fertilizer_owner','MEMBER')
      AND current_setting('transaction_read_only')=$8`,
    [userId, uid, companyId, factoryId, context.factoryCode, op.role, op.module, op.mode === "read" ? "on" : "off"]);
  if (result.rowCount !== 1) throw deny();
  await client.query(`SELECT set_config('ionflow.factory_id',$1,true),
      set_config('ionflow.company_id',$2,true), set_config('ionflow.user_id',$3,true)`,
    [factoryId, companyId, userId]);
}

async function run<T>(context: FactoryContext, uid: string, op: Operation, work: Work<T>): Promise<T> {
  const client = await getFactoryDatabasePool().connect();
  let discard = true;
  let active = false;
  let pending: Promise<DatabaseRow[]> | undefined;
  let failed = false;
  let begun = false;
  let committing = false;
  try {
    if (client.getTransactionStatus() !== "I" || !(await client.query(clean)).rows[0]?.clean) throw deny();
    await client.query(op.mode === "read" ? "BEGIN READ ONLY" : "BEGIN READ WRITE");
    begun = true;
    await client.query("SET LOCAL search_path TO pg_catalog");
    await installScope(client, context, uid, op);
    active = true;
    const result = await work(Object.freeze({
      userId: context.userId, factoryId: context.factoryId, companyId: context.companyId,
      query(strings: TemplateStringsArray, ...values: SqlValue[]) {
        if (!active || pending || failed || !strings.raw || strings.length !== values.length + 1) {
          failed = true;
          return Promise.reject(deny());
        }
        const text = strings.reduce((sql, part, i) => sql + "$" + i + part);
        // Trusted server SQL only. Extended protocol also disallows multi-statement commands.
        if (!/^\s*(SELECT|WITH|INSERT|UPDATE|DELETE)\b/i.test(text) || /\bset_config\b/i.test(text)) {
          failed = true;
          return Promise.reject(deny());
        }
        const statement = { text, values, queryMode: "extended" };
        pending = client.query<DatabaseRow>(statement)
          .then(response => response.rows)
          .catch(error => { failed = true; throw error; })
          .finally(() => { pending = undefined; });
        return pending;
      },
    }));
    active = false;
    if (pending || failed) throw deny();
    committing = true;
    const commit = await client.query("COMMIT");
    begun = false;
    if (commit.command !== "COMMIT" || client.getTransactionStatus() !== "I" ||
        !(await client.query(clean)).rows[0]?.clean) throw deny();
    discard = false;
    return result;
  } catch (error) {
    active = false;
    if (pending) await pending.catch(() => undefined);
    if (begun) {
      try {
        const rollback = await client.query("ROLLBACK");
        discard = committing || rollback.command !== "ROLLBACK" || client.getTransactionStatus() !== "I" ||
          !(await client.query(clean)).rows[0]?.clean;
      } catch { discard = true; }
    }
    throw error;
  } finally {
    active = false;
    client.release(discard);
  }
}

// Bind one server-defined operation per mode. This constructor is only for
// trusted composition; callers of a bound helper cannot supply policy or roles.
export function createFactoryTransactions(readSession: SessionReader, policy: Policy = async () => null) {
  const issued = new WeakSet<FactoryContext>();
  const guards = createMembershipGuards(readSession);
  async function resolveFactoryContext(factoryId: string) {
    const context = await guards.requireFactoryAccess(factoryId);
    issued.add(context);
    return context;
  }

  async function authorize<T>(mode: Operation["mode"], context: FactoryContext, work: Work<T>) {
    if (!issued.has(context) || !uuid.test(context.factoryId) || !uuid.test(context.companyId) ||
        !/^[1-9]\d{0,18}$/.test(context.userId) || BigInt(context.userId) > BigInt("9223372036854775807")) throw deny();
    const user = await readSession();
    if (!user || user.id !== context.userId || !user.firebaseUid) throw deny();
    const decision = await policy(context, mode);
    if (!decision) throw deny();
    requireFactoryActivation(decision.readiness);
    const op = Object.freeze({ ...decision.operation });
    if (op.mode !== mode || !op.action?.trim() || !context.modules.includes(op.module) ||
        !context.roles.includes(op.role)) throw deny();
    return run(context, user.firebaseUid, op, work);
  }
  return {
    resolveFactoryContext,
    withFactoryRead: <T>(context: FactoryContext, work: Work<T>) => authorize("read", context, work),
    withFactoryWrite: <T>(context: FactoryContext, work: Work<T>) => authorize("write", context, work),
  };
}

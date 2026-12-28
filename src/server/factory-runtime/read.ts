import "server-only";
import type { NextRequest } from "next/server";
import type { PoolClient } from "pg";
import { getFactoryDatabasePool } from "../auth/access-repository.ts";
import { SESSION_COOKIE } from "../auth/auth-http.ts";
import {
  FactoryAuthError,
  requireFactoryModule,
  type AuthenticatedFactoryUser,
} from "../auth/auth-service.ts";
import { readCurrentFactoryUser } from "../auth/server-auth.ts";
import { readDatabaseConfig } from "../database/config.ts";
import { withFactorySession } from "./routing.ts";
import { isFactorySession } from "./session.ts";

export type ReadSource = {
  client: Pick<PoolClient, "query">;
  schema: string;
  transactional: boolean;
  factoryCode?: string;
};

export function legacyReadSource(): ReadSource {
  return {
    client: getFactoryDatabasePool(),
    schema: readDatabaseConfig().schema,
    transactional: false,
  };
}

// A tab must request exactly the workspace for which it was rendered.
// Never retry a failed tenant request against the legacy connection.
export async function withFactoryRead<T>(
  request: NextRequest,
  moduleKey: string,
  work: (user: AuthenticatedFactoryUser, db: ReadSource) => Promise<T>,
) {
  const session = request.cookies.get(SESSION_COOKIE)?.value;
  const ids = request.nextUrl.searchParams.getAll("factoryId");
  if (isFactorySession(session)) {
    if (ids.length !== 1) throw new FactoryAuthError("ACCESS_DENIED", 403);
    return withFactorySession(
      session,
      ids[0],
      ({ user, client, schema, factory }) => {
        requireFactoryModule(user, moduleKey);
        return work(user, {
          client,
          schema,
          transactional: true,
          factoryCode: factory.code,
        });
      },
    );
  }
  if (ids.length) throw new FactoryAuthError("ACCESS_DENIED", 403);
  const user = await readCurrentFactoryUser();
  if (!user) throw new FactoryAuthError("INVALID_CREDENTIALS", 401);
  requireFactoryModule(user, moduleKey);
  return work(user, legacyReadSource());
}

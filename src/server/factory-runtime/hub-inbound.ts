import "server-only";
import { activeFactory } from "./admin.ts";
import { withRuntimeTransaction } from "./membership.ts";
import { withPlatformTransaction } from "../platform-admin/database.ts";
import {
  platformOrigins,
  serviceEmail,
  signedCaller,
} from "./service-identity.ts";
import {
  parseHubProduct,
  parseHubProductionOrderCommand,
  readHubJson,
} from "../sales-hub/contract.ts";
import { HubIntegrationError } from "../sales-hub/errors.ts";
import {
  acceptHubOrderInTransaction,
  saveHubProductInTransaction,
} from "../sales-hub/repository.ts";
import { flushFactoryOutbox } from "../sales-hub/outbox.ts";

const reply = (status: number, value: unknown = { ok: false }) =>
  Response.json(value, { status, headers: { "cache-control": "no-store" } });

async function checkProbe(id: string, request: Request) {
  const { jobId, attempt } = (await readHubJson(request, 1024)) as {
    jobId: string;
    attempt: number;
  };
  if (!Number.isInteger(attempt) || typeof jobId !== "string")
    return reply(400);
  const row = await withPlatformTransaction(
    async (client) =>
      (
        await client.query(
          `SELECT f.code,f.name,j.current_step AS step,j.status='RUNNING' AS running
 FROM platform_admin.factories f JOIN platform_admin.factory_provisioning_jobs j ON j.factory_id=f.id
 WHERE f.id=$1 AND j.id=$2 AND j.attempt=$3 AND f.status='PROVISIONING' AND
 ((j.status='RUNNING' AND j.lease_until>clock_timestamp() AND j.current_step IN ('CONFIGURING_SALES_HUB','VERIFYING'))
 OR (j.status='PENDING' AND j.retry_after='infinity' AND j.current_step='CONFIGURING_SALES_HUB'
 AND j.error_code='HUB_APPROVAL_REQUIRED'))`,
          [id, jobId, attempt],
        )
      ).rows[0],
  );
  return row
    ? reply(200, { factoryId: id, jobId, attempt, ...row })
    : reply(403);
}
export async function receiveHub(
  request: Request,
  factoryId: string,
  action: string,
) {
  try {
    const { platform } = platformOrigins();
    const caller = serviceEmail(factoryId, "hf");
    if (!(await signedCaller(request, platform, caller))) return reply(403);
    if (action === "probe")
      return checkProbe(factoryId, request).catch(() => reply(403));
    const active = await activeFactory(factoryId);
    if (!active) return reply(403);
    if (action === "outbox:deliver")
      return reply(200, await flushFactoryOutbox(factoryId));
    if (!["products:upsert", "factory-orders:upsert"].includes(action))
      return reply(404);
    const body = await readHubJson(
      request,
      action === "products:upsert" ? 65536 : undefined,
    );
    const result = await withRuntimeTransaction(
      factoryId,
      active.ref,
      "write",
      async (client, schema) => {
        await client.query(
          "SELECT pg_advisory_xact_lock(hashtextextended($1,0))",
          [schema + "/hub"],
        );
        if (action === "products:upsert") {
          const product = parseHubProduct(body, active.code);
          if (product.sourceFactoryId !== factoryId)
            throw new HubIntegrationError(
              "FORBIDDEN_CALLER",
              "Access denied",
              403,
            );
          return saveHubProductInTransaction(client, product, factoryId);
        }
        const order = parseHubProductionOrderCommand(body, active.code);
        return acceptHubOrderInTransaction(client, order, caller, factoryId);
      },
    );
    return reply(200, result);
  } catch (e) {
    return reply(e instanceof HubIntegrationError ? e.status : 503);
  }
}

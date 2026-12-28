import "server-only";
import { randomBytes } from "node:crypto";
import type { PoolClient } from "pg";
import { GoogleAuth } from "google-auth-library";
import {
  readRuntimePassword,
  runtimeSecretName,
  validRuntimeReference,
} from "../../factory-runtime/secret.ts";
import { serviceEmail } from "../../factory-runtime/service-identity.ts";
import { withProvisioningTransaction } from "./provisioning-database.ts";

const auth = new GoogleAuth({
  scopes: ["https://www.googleapis.com/auth/cloud-platform"],
});
const secrets = "https://secretmanager.googleapis.com/v1/";
const iam = "https://iam.googleapis.com/v1/projects/";
export type CloudJob = { id: string; factoryId: string; attempt: number };
type Operation = {
  operation: string;
  ref: string | null;
  requested: boolean;
  send: boolean;
  published?: boolean;
  identities: string | null;
};
export function assertCloudJob() {
  if (
    process.env.K_SERVICE ||
    process.env.FACTORY_PROVISIONING_ENABLED !== "true" ||
    process.env.FACTORY_SERVICES_ENABLED !== "true"
  )
    throw new Error("CLOUD_AUTOMATION_DISABLED");
}

export async function operation(
  client: PoolClient,
  job: CloudJob,
  previous: string,
  action: "PREPARE" | "RESERVE" | "PIN" | "PUBLISH" | "IDENTITIES" | "READ",
  value: string | null = null,
) {
  const result = await client.query<{ op: Operation }>(
    "SELECT platform_admin.cloud_operation($1,$2,$3,$4,$5,$6) AS op",
    [job.id, job.factoryId, job.attempt, previous, action, value],
  );
  if (!result.rows[0]?.op) throw new Error("INVALID_CLOUD_OPERATION");
  return result.rows[0].op;
}

// No gaxios errors, authorization headers or request bodies may escape this boundary.
async function call<T>(
  url: string,
  data?: object,
  allowMissing = false,
): Promise<T | null> {
  assertCloudJob();
  try {
    const response = await auth.request<T>({
      url,
      method: data ? "POST" : "GET",
      data,
      timeout: 5000,
      retry: false,
      redirect: "error",
    });
    if (!response.data) throw new Error();
    return response.data;
  } catch (error) {
    const status = (error as { response?: { status?: number } })?.response
      ?.status;
    if (allowMissing && status === 404 && !data) return null;
    if (!status || status >= 500 || [404, 408, 409, 429].includes(status))
      throw new Error("INTEGRATION_UNAVAILABLE");
    throw new Error("CLOUD_RESOURCE_DENIED");
  }
}

type Metadata = {
  name: string;
  labels?: Record<string, string>;
  replication?: { automatic?: unknown };
  expireTime?: string;
};
type Version = { name: string; state: string };
async function container(job: CloudJob, create: boolean) {
  const name = runtimeSecretName(job.factoryId);
  const [project, secretId] = name.split("/secrets/");
  const labels = { ionflow_factory: job.factoryId, ionflow_job: job.id };
  let found = await call<Metadata>(secrets + name, undefined, create);
  if (!found && create) {
    found = await call<Metadata>(
      secrets + project + "/secrets?secretId=" + secretId,
      { replication: { automatic: {} }, labels },
    );
  }
  if (
    found?.name !== name ||
    !found.replication?.automatic ||
    found.expireTime ||
    found.labels?.ionflow_job !== job.id ||
    found.labels?.ionflow_factory !== job.factoryId
  )
    throw new Error("CLOUD_SECRET_CONFLICT");
  return name;
}

export async function verifyCredential(job: CloudJob, op: Operation) {
  if (!op.ref || !validRuntimeReference(job.factoryId, op.ref))
    throw new Error("MISSING_CREDENTIAL_PIN");
  await container(job, false);
  await readRuntimePassword(job.factoryId, op.ref, op.operation);
  return op.ref;
}

export async function prepareCredential(job: CloudJob, previous = "") {
  assertCloudJob();
  if (previous && !validRuntimeReference(job.factoryId, previous))
    throw new Error("INVALID_RUNTIME_SECRET_REFERENCE");
  const update = (action: "PREPARE" | "RESERVE" | "PIN", value?: string) =>
    withProvisioningTransaction(
      (client) => operation(client, job, previous, action, value),
      "write",
    );
  const op = await update("PREPARE");
  if (op.published) return { published: true as const };
  const name = await container(job, !previous && !op.requested && !op.ref);
  if (op.ref)
    return {
      published: false as const,
      ref: op.ref,
      password: await readRuntimePassword(job.factoryId, op.ref, op.operation),
    };
  const list = await call<{ versions?: Version[] }>(
    secrets + name + "/versions?pageSize=1",
  );
  const recent = list?.versions?.[0];
  let version: Version | null | undefined = recent;
  if (!op.requested) {
    if (
      (recent?.name ?? "") !== previous ||
      (previous && recent?.state !== "ENABLED")
    )
      throw new Error("CLOUD_SECRET_CONFLICT");
    // Commit a single writer's intent first. addVersion has no request id.
    // After a lost acknowledgement, only reconcile the exact operation payload.
    const reserved = await update("RESERVE");
    if (!reserved.send) throw new Error("INTEGRATION_UNAVAILABLE");
    const bytes = Buffer.from(
      JSON.stringify({
        factoryId: job.factoryId,
        operation: op.operation,
        password: randomBytes(32).toString("base64url"),
      }),
    );
    try {
      version = await call<Version>(secrets + name + ":addVersion", {
        payload: { data: bytes.toString("base64") },
      });
    } finally {
      bytes.fill(0);
    }
  }
  if (!version || version.name === previous)
    throw new Error("INTEGRATION_UNAVAILABLE");
  if (
    version.state !== "ENABLED" ||
    !validRuntimeReference(job.factoryId, version.name)
  )
    throw new Error("INVALID_CREDENTIAL_VERSION");
  const password = await readRuntimePassword(
    job.factoryId,
    version.name,
    op.operation,
  );
  await update("PIN", version.name);
  return { published: false as const, ref: version.name, password };
}

type Account = {
  email: string;
  projectId: string;
  uniqueId: string;
  description: string;
  disabled?: boolean;
};
export async function checkServiceIdentities(
  job: CloudJob,
  create: boolean,
  client: PoolClient,
) {
  const op = await operation(client, job, "", "READ");
  const pins: string[] = [];
  for (const direction of ["hf", "fh"] as const) {
    const email = serviceEmail(job.factoryId, direction);
    const [accountId, domain] = email.split("@");
    const project = domain.split(".")[0];
    const url = iam + project + "/serviceAccounts";
    const description = `IonFlow ${direction} ${job.factoryId} job ${job.id}`;
    const mayCreate = create && !op.identities;
    let account = await call<Account>(
      url + "/" + encodeURIComponent(email),
      undefined,
      mayCreate,
    );
    if (!account && mayCreate) {
      account = await call<Account>(url, {
        accountId,
        serviceAccount: { displayName: "IonFlow " + accountId, description },
      });
    }
    if (
      !account ||
      account.disabled ||
      account.projectId !== project ||
      account.email !== email ||
      account.description !== description ||
      !/^[0-9]{6,30}$/.test(account.uniqueId)
    )
      throw new Error("CLOUD_IDENTITY_CONFLICT");
    pins.push(account.uniqueId);
  }
  const pin = pins.join(":");
  if (
    pins[0] === pins[1] ||
    (op.identities !== pin && (!create || op.identities))
  )
    throw new Error("CLOUD_IDENTITY_CONFLICT");
  if (!op.identities) await operation(client, job, "", "IDENTITIES", pin);
}

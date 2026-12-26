import "server-only";
import { DownscopedClient, GoogleAuth } from "google-auth-library";
import { buildFactoryDatabaseNames } from "../platform-admin/provisioning/factory-naming.ts";

const auth = new GoogleAuth({
  scopes: ["https://www.googleapis.com/auth/cloud-platform"],
});
const endpoint = "https://storage.googleapis.com";
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
export const maxFileSize = 8 * 1024 * 1024;

export function storageSettings() {
  if (process.env.FACTORY_SERVICES_ENABLED !== "true")
    throw new Error("FACTORY_SERVICES_DISABLED");
  const bucket = process.env.FACTORY_PRIVATE_BUCKET,
    project = process.env.FACTORY_STORAGE_PROJECT_NUMBER;
  if (
    !bucket ||
    !/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket) ||
    !project ||
    !/^[1-9][0-9]{5,19}$/.test(project)
  )
    throw new Error("INVALID_FACTORY_BUCKET");
  return { bucket, project };
}

export async function checkBucket() {
  const { bucket, project } = storageSettings();
  const { data } = await auth
    .request<{
      name: string;
      projectNumber: string;
      iamConfiguration: {
        uniformBucketLevelAccess: { enabled: boolean };
        publicAccessPrevention: string;
      };
    }>({
      url: `${endpoint}/storage/v1/b/${bucket}?fields=name,projectNumber,iamConfiguration`,
      timeout: 5000,
      retry: false,
      redirect: "error",
    })
    .catch(() => {
      throw new Error("INTEGRATION_UNAVAILABLE");
    });
  if (
    data?.name !== bucket ||
    data.projectNumber !== project ||
    data.iamConfiguration?.uniformBucketLevelAccess?.enabled !== true ||
    data.iamConfiguration.publicAccessPrevention !== "enforced"
  )
    throw new Error("UNSAFE_FACTORY_BUCKET");
}

// Exchange ADC for a short-lived credential restricted to exactly one object.
// A token used by a GET cannot create objects. PUT cannot replace an object.
async function object(factoryId: string, suffix: string, bytes?: Uint8Array) {
  const { bucket } = storageSettings();
  buildFactoryDatabaseNames(factoryId);
  if (!uuid.test(factoryId)) throw new Error("INVALID_FACTORY_ID");
  const path = `factories/${factoryId}/${suffix}`;
  const name = encodeURIComponent(path);
  try {
    const client = new DownscopedClient({
      authClient: await auth.getClient(),
      credentialAccessBoundary: {
        accessBoundary: {
          accessBoundaryRules: [
            {
              availableResource: `//storage.googleapis.com/projects/_/buckets/${bucket}`,
              availablePermissions: [
                bytes
                  ? "inRole:roles/storage.objectCreator"
                  : "inRole:roles/storage.objectViewer",
              ],
              availabilityCondition: {
                expression: `resource.name == 'projects/_/buckets/${bucket}/objects/${path}'`,
              },
            },
          ],
        },
      },
    });
    const { token } = await client.getAccessToken();
    if (!token) throw new Error();
    return await fetch(
      bytes
        ? `${endpoint}/upload/storage/v1/b/${bucket}/o?uploadType=media&ifGenerationMatch=0&name=${name}`
        : `${endpoint}/storage/v1/b/${bucket}/o/${name}?alt=media`,
      {
        method: bytes ? "POST" : "GET",
        redirect: "error",
        cache: "no-store",
        signal: AbortSignal.timeout(10000),
        headers: {
          authorization: "Bearer " + token,
          "content-type": "application/octet-stream",
        },
        body: bytes ? Buffer.from(bytes) : undefined,
      },
    );
  } catch {
    throw new Error("INTEGRATION_UNAVAILABLE");
  }
}

export async function verifySpace(
  factoryId: string,
  jobId: string,
  create = false,
) {
  if (!uuid.test(jobId)) throw new Error("INVALID_JOB_ID");
  await checkBucket();
  const expected = JSON.stringify({
    factoryId,
    key: jobId + ":CONFIGURING_STORAGE",
  });
  const marker = ".platform/owner.json";
  if (create) {
    const write = await object(factoryId, marker, Buffer.from(expected));
    if (!write.ok && write.status !== 412)
      throw new Error(
        write.status >= 500 || write.status === 429
          ? "INTEGRATION_UNAVAILABLE"
          : "FACTORY_STORAGE_DENIED",
      );
    await write.body?.cancel();
  }
  const read = await object(factoryId, marker);
  if (!read.ok)
    throw new Error(
      read.status >= 500 || read.status === 429
        ? "INTEGRATION_UNAVAILABLE"
        : "FACTORY_STORAGE_MISSING",
    );
  if ((await read.text()) !== expected)
    throw new Error("FACTORY_STORAGE_CONFLICT");
  return { factoryId, ready: true };
}

export async function factoryFile(
  factoryId: string,
  jobId: string,
  objectId: string,
  bytes?: Uint8Array,
) {
  if (
    !uuid.test(objectId) ||
    (bytes && (!bytes.length || bytes.length > maxFileSize))
  )
    throw new Error("INVALID_OBJECT");
  await verifySpace(factoryId, jobId);
  return object(factoryId, "files/" + objectId, bytes);
}

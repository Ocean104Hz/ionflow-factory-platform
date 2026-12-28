import "server-only";
import { GoogleAuth } from "google-auth-library";
import { buildFactoryDatabaseNames } from "../platform-admin/provisioning/factory-naming.ts";

const auth = new GoogleAuth({
  scopes: ["https://www.googleapis.com/auth/cloud-platform"],
});

export function runtimeSecretName(factoryId: string) {
  const project = process.env.FACTORY_RUNTIME_SECRET_PROJECT_NUMBER;
  if (!project || !/^[1-9][0-9]{5,19}$/.test(project))
    throw new Error("INVALID_RUNTIME_SECRET_PROJECT");
  const { schemaName } = buildFactoryDatabaseNames(factoryId);
  return `projects/${project}/secrets/ionflow-${schemaName}-db`;
}

export function runtimeSecretReference(factoryId: string, version: string) {
  if (!/^[1-9][0-9]{0,18}$/.test(version))
    throw new Error("INVALID_RUNTIME_SECRET_REFERENCE");
  return runtimeSecretName(factoryId) + "/versions/" + version;
}

export function validRuntimeReference(
  factoryId: string,
  reference: unknown,
): reference is string {
  if (typeof reference !== "string") return false;
  const version = reference.split("/").at(-1);
  return (
    !!version &&
    /^[1-9][0-9]{0,18}$/.test(version) &&
    reference === runtimeSecretReference(factoryId, version)
  );
}

type SecretResponse = { name?: string; payload?: { data?: string } };

export async function readRuntimePassword(
  factoryId: string,
  reference: string,
  operation?: string,
) {
  if (!validRuntimeReference(factoryId, reference))
    throw new Error("INVALID_RUNTIME_SECRET_REFERENCE");
  let data: SecretResponse;
  try {
    const response = await auth.request<SecretResponse>({
      url: `https://secretmanager.googleapis.com/v1/${reference}:access`,
      method: "GET",
      timeout: 5000,
      retry: false,
      redirect: "error",
    });
    data = response.data;
  } catch {
    // Google API errors may contain request headers. Never propagate them.
    throw new Error("RUNTIME_SECRET_UNAVAILABLE");
  }
  try {
    const encoded = data.payload?.data;
    if (
      data.name !== reference ||
      typeof encoded !== "string" ||
      encoded.length > 1024
    )
      throw new Error();
    const payload = JSON.parse(Buffer.from(encoded, "base64").toString("utf8"));
    if (
      payload.factoryId !== factoryId ||
      (operation !== undefined && payload.operation !== operation) ||
      (payload.operation !== undefined &&
        (typeof payload.operation !== "string" ||
          !/^[a-f0-9-]{36}$/.test(payload.operation))) ||
      Object.keys(payload).length !==
        (payload.operation === undefined ? 2 : 3) ||
      typeof payload.password !== "string" ||
      !/^[A-Za-z0-9_-]{43,128}$/.test(payload.password)
    )
      throw new Error();
    return payload.password as string;
  } catch {
    throw new Error("INVALID_RUNTIME_SECRET");
  }
}

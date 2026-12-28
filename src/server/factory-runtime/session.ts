import "server-only";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { FactoryAuthError } from "../auth/auth-service.ts";
import { buildFactoryDatabaseNames } from "../platform-admin/provisioning/factory-naming.ts";

// Keep the Firebase credential inside the authenticated envelope. Removing
// the factory binding must never yield a usable unscoped session.
const prefix = "factory1_";
const purpose = Buffer.from("ionflow/factory-session/v1");
const limit = 3800;

export function isFactorySession(
  value?: string,
): value is `${typeof prefix}${string}` {
  return value?.startsWith(prefix) === true;
}

function sessionKey() {
  const key = process.env.FACTORY_SESSION_KEY ?? "";
  if (!/^[0-9a-f]{64}$/i.test(key))
    throw new FactoryAuthError("AUTH_UNAVAILABLE", 503);
  return Buffer.from(key, "hex");
}

export function sealFactorySession(factoryId: string, credential: string) {
  buildFactoryDatabaseNames(factoryId);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", sessionKey(), iv);
  cipher.setAAD(purpose);
  const payload = Buffer.concat([
    iv,
    cipher.update(JSON.stringify([factoryId, credential]), "utf8"),
    cipher.final(),
    cipher.getAuthTag(),
  ]);
  const value = prefix + payload.toString("base64url");
  if (!credential || value.length > limit)
    throw new FactoryAuthError("AUTH_UNAVAILABLE", 503);
  return value;
}

export function openFactorySession(value: string) {
  const invalid = new FactoryAuthError("INVALID_CREDENTIALS", 401);
  if (!isFactorySession(value) || value.length > limit) throw invalid;
  const key = sessionKey();
  try {
    const encoded = value.slice(prefix.length);
    const payload = Buffer.from(encoded, "base64url");
    if (payload.toString("base64url") !== encoded || payload.length <= 28)
      throw invalid;
    const decipher = createDecipheriv(
      "aes-256-gcm",
      key,
      payload.subarray(0, 12),
    );
    decipher.setAAD(purpose);
    decipher.setAuthTag(payload.subarray(-16));
    const [factoryId, credential] = JSON.parse(
      Buffer.concat([
        decipher.update(payload.subarray(12, -16)),
        decipher.final(),
      ]).toString("utf8"),
    );
    buildFactoryDatabaseNames(factoryId);
    if (typeof credential !== "string" || !credential) throw invalid;
    return { factoryId: factoryId as string, credential };
  } catch {
    throw invalid;
  }
}

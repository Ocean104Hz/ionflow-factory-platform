import "server-only";
import { OAuth2Client } from "google-auth-library";
const verifier = new OAuth2Client();
export function platformOrigins() {
  const platform = process.env.FACTORY_PLATFORM_ORIGIN;
  const hub = process.env.FACTORY_SALES_HUB_ORIGIN;
  if (
    process.env.FACTORY_SERVICES_ENABLED !== "true" ||
    !platform ||
    !hub ||
    platform === hub ||
    ![platform, hub].every(
      (origin) =>
        /^https:\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(origin) &&
        new URL(origin).origin === origin,
    )
  )
    throw new Error("INVALID_FACTORY_ORIGIN");
  return { platform, hub };
}
export function serviceEmail(id: string, direction: "hf" | "fh") {
  const project =
    direction === "hf"
      ? process.env.FACTORY_HUB_CALLER_PROJECT
      : process.env.FACTORY_EVENT_CALLER_PROJECT;
  if (
    !project ||
    !/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(project) ||
    !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)
  )
    throw new Error("INVALID_SERVICE_IDENTITY");
  // Base 36 preserves all 128 bits within the service-account name limit.
  return (
    direction +
    "-" +
    BigInt("0x" + id.replaceAll("-", ""))
      .toString(36)
      .padStart(25, "0") +
    "@" +
    project +
    ".iam.gserviceaccount.com"
  );
}
export async function signedCaller(
  request: Request,
  audience: string,
  email: string,
) {
  const bearer = /^Bearer ([^\s]{1,8192})$/i.exec(
    request.headers.get("authorization") ?? "",
  )?.[1];
  if (!bearer) return false;
  try {
    const claims = (
      await verifier.verifyIdToken({ idToken: bearer, audience })
    ).getPayload();
    return (
      !!claims &&
      claims.aud === audience &&
      claims.email_verified === true &&
      claims.email === email &&
      !!claims.sub &&
      claims.exp > Math.floor(Date.now() / 1000) &&
      ["accounts.google.com", "https://accounts.google.com"].includes(
        claims.iss,
      )
    );
  } catch {
    return false;
  }
}

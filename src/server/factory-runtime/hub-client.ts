import "server-only";
import { GoogleAuth } from "google-auth-library";
import { platformOrigins, serviceEmail } from "./service-identity.ts";

const auth = new GoogleAuth({
  scopes: ["https://www.googleapis.com/auth/cloud-platform"],
});

export async function callHub(
  factoryId: string,
  action: "bind" | "verify" | "events",
  key: string,
  body: unknown,
) {
  const { hub } = platformOrigins();
  const email = serviceEmail(factoryId, "fh");
  try {
    const { data } = await auth.request<{ token: string }>({
      url: `https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${encodeURIComponent(email)}:generateIdToken`,
      method: "POST",
      data: { audience: hub, includeEmail: true },
      timeout: 5000,
      retry: false,
      redirect: "error",
    });
    if (!data?.token) throw new Error();
    return await fetch(
      `${hub}/api/internal/v1/platform-factories/${factoryId}/${action}`,
      {
        method: "POST",
        signal: AbortSignal.timeout(15000),
        cache: "no-store",
        redirect: "error",
        headers: {
          authorization: "Bearer " + data.token,
          "content-type": "application/json",
          "idempotency-key": key,
        },
        body: JSON.stringify(body),
      },
    );
  } catch {
    throw new Error("INTEGRATION_UNAVAILABLE");
  }
}

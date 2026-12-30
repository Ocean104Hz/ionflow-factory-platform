import { activeFactory } from "@/src/server/factory-runtime/admin";
import { withRuntimeTransaction } from "@/src/server/factory-runtime/membership";
import {
  platformOrigins,
  serviceEmail,
  signedCaller,
} from "@/src/server/factory-runtime/service-identity";
import { readHubDeliveryEvidence } from "@/src/server/sales-hub/delivery";

const headers = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
};
const deny = (status: number) => new Response(null, { status, headers });

export async function GET(
  request: Request,
  context: {
    params: Promise<{ factoryId: string; id: string; attachment: string }>;
  },
) {
  try {
    const { factoryId, id, attachment } = await context.params;
    const { platform } = platformOrigins();
    if (!(await signedCaller(request, platform, serviceEmail(factoryId, "hf"))))
      return deny(403);
    const active = await activeFactory(factoryId);
    if (!active?.hubConnected) return deny(403);
    const params = new URL(request.url).searchParams;
    if (
      ["hubOrderId", "routeId", "factoryCode"].some(
        (key) => params.getAll(key).length !== 1,
      )
    )
      return deny(400);
    const file = await withRuntimeTransaction(
      factoryId,
      active.ref,
      "read",
      (client, schema) =>
        readHubDeliveryEvidence(
          id,
          attachment,
          params.get("hubOrderId"),
          params.get("routeId"),
          params.get("factoryCode"),
          { client, schema, code: active.code },
        ),
    );
    if (!file) return deny(404);
    return new Response(Uint8Array.from(file.content), {
      headers: {
        ...headers,
        "Content-Type": file.mime_type,
        "Content-Length": String(file.content.length),
        "Content-Disposition": "attachment",
        "Content-Security-Policy": "default-src 'none'; sandbox",
      },
    });
  } catch {
    return deny(503);
  }
}

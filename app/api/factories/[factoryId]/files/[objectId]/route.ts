import { currentFactoryAdmin } from "../../../../../../src/server/factory-runtime/admin.ts";
import {
  factoryFile,
  maxFileSize,
} from "../../../../../../src/server/factory-runtime/storage.ts";
import { FactoryAuthError } from "../../../../../../src/server/auth/auth-service.ts";

const headers = {
  "cache-control": "private, no-store",
  "x-content-type-options": "nosniff",
};
const empty = (status: number) => new Response(null, { status, headers });
type Context = { params: Promise<{ factoryId: string; objectId: string }> };

async function handle(request: Request, ctx: Context) {
  const { factoryId, objectId } = await ctx.params;
  const token = /^Bearer ([^\s]+)$/i.exec(
    request.headers.get("authorization") ?? "",
  )?.[1];
  if (!token) return empty(401);
  if (
    ![factoryId, objectId].every((x) =>
      /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(x),
    )
  )
    return empty(400);
  try {
    const member = await currentFactoryAdmin(factoryId, token);
    if (!member) return empty(403);
    let bytes: Buffer | undefined;
    if (request.method === "PUT") {
      if (request.headers.get("content-type") !== "application/octet-stream")
        return empty(415);
      const reader = request.body?.getReader();
      if (!reader) return empty(400);
      let size = 0;
      const chunks: Uint8Array[] = [];
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > maxFileSize) {
          await reader.cancel();
          return empty(413);
        }
        chunks.push(value);
      }
      if (!size) return empty(400);
      bytes = Buffer.concat(chunks);
    }
    const result = await factoryFile(factoryId, member.jobId, objectId, bytes);
    if (!result.ok)
      return empty(
        result.status === 412
          ? 409
          : result.status === 404 && !bytes
            ? 404
            : 503,
      );
    if (bytes) {
      await result.body?.cancel();
      return empty(201);
    }
    return new Response(result.body, {
      headers: {
        ...headers,
        "content-type": "application/octet-stream",
        "content-disposition": "attachment",
        "content-security-policy": "default-src 'none'",
      },
    });
  } catch (e) {
    return empty(e instanceof FactoryAuthError && e.status < 500 ? 401 : 503);
  }
}
export { handle as GET, handle as PUT };

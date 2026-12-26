import { currentFactoryAdmin } from "../../../../../src/server/factory-runtime/admin.ts";
import { FactoryAuthError } from "../../../../../src/server/auth/auth-service.ts";

const headers = { "Cache-Control": "private, no-store" };
const denied = (status: number) =>
  Response.json({ ok: false }, { headers, status });

export async function GET(
  request: Request,
  { params }: { params: Promise<{ factoryId: string }> },
) {
  const { factoryId } = await params;
  const token = request.headers
    .get("authorization")
    ?.match(/^Bearer ([^\s]+)$/i)?.[1];
  if (!token) return denied(401);
  if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(factoryId))
    return denied(403);
  try {
    const member = await currentFactoryAdmin(factoryId, token);
    return member
      ? Response.json({ ok: true, member: member.member }, { headers })
      : denied(403);
  } catch (error) {
    return denied(
      error instanceof FactoryAuthError && error.status < 500 ? 401 : 503,
    );
  }
}

import { receiveHub } from "../../../../../../../../src/server/factory-runtime/hub-inbound.ts";

export async function POST(
  request: Request,
  ctx: { params: Promise<{ factoryId: string; action: string }> },
) {
  const { factoryId, action } = await ctx.params;
  return receiveHub(request, factoryId, action);
}

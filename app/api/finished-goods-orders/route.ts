import { NextResponse, type NextRequest } from "next/server";
import { assertCsrf, assertTrustedAuthRequest, authErrorResponse } from "@/src/server/auth/auth-http.ts";
import { FactoryAuthError } from "@/src/server/auth/auth-service.ts";
import { DocumentNumberError } from "@/src/server/document-number/service.ts";
import { readCurrentFactoryUser } from "@/src/server/auth/server-auth.ts";
import { createFinishedGoodsOrder, deleteFinishedGoodsOrder, readFinishedGoodsOrders, updateFinishedGoodsOrder, FinishedGoodsOrderError } from "@/src/server/finished-goods-orders.ts";
const headers = { "Cache-Control": "no-store" };
const maxBody = 512_000;
async function access() {
  const user = await readCurrentFactoryUser();
  if (!user) throw new FactoryAuthError("INVALID_CREDENTIALS",401);
  return user;
}
function failure(error: unknown) {
  if (error instanceof FactoryAuthError) return authErrorResponse(error);
  const known = error instanceof DocumentNumberError || error instanceof FinishedGoodsOrderError;
  if (!known) console.error("Finished goods order request failed",error);
  return NextResponse.json({ok:false,message:known?error.message:"เปิดหรือบันทึกใบสั่งผลิตสินค้าสำเร็จรูปไม่สำเร็จ"},{status:known?error.status:503,headers});
}
export async function GET() {
  try { return NextResponse.json({ok:true,data:await readFinishedGoodsOrders(await access())},{headers}); }
  catch(error) { return failure(error); }
}
export async function POST(request:NextRequest) {
  try {
    assertTrustedAuthRequest(request,maxBody);
    assertCsrf(request);
    const user=await access();
    const raw=await request.text();
    if (Buffer.byteLength(raw)>maxBody) throw new FinishedGoodsOrderError(413,"เอกสารมีขนาดเกินกำหนด");
    let body:unknown;
    try { body=JSON.parse(raw); } catch { throw new FinishedGoodsOrderError(400,"ข้อมูลเอกสารไม่ถูกต้อง"); }
    const action = typeof body === "object" && body !== null ? (body as {action?: unknown}).action : undefined;
    const data = action === "update" ? await updateFinishedGoodsOrder(user,body) : action === "delete" ? await deleteFinishedGoodsOrder(user,body) : await createFinishedGoodsOrder(user,body);
    return NextResponse.json({ok:true,data},{headers});
  } catch(error) { return failure(error); }
}

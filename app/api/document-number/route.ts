import { type NextRequest, NextResponse } from "next/server";
import { assertCsrf, assertTrustedAuthRequest, authErrorResponse } from "@/src/server/auth/auth-http";
import { FactoryAuthError } from "@/src/server/auth/auth-service";
import { readCurrentFactoryUser } from "@/src/server/auth/server-auth";
import { DocumentNumberError, parseNumberType, readNumberState, reserveNumber, saveNumberSettings } from "@/src/server/document-number/service";
const headers={"Cache-Control":"private, no-store"};
const maxBytes=8192;
async function scope(request:NextRequest) {
  const user=await readCurrentFactoryUser();
  if(!user) throw new FactoryAuthError("INVALID_CREDENTIALS",401);
  return {user,type:parseNumberType(request.nextUrl.searchParams.get("type"))};
}
function failure(error:unknown) {
  if(error instanceof FactoryAuthError) return authErrorResponse(error);
  if(error instanceof DocumentNumberError) return NextResponse.json({ok:false,message:error.message},{status:error.status,headers});
  console.error("Document number request failed",{name:error instanceof Error?error.name:"UnknownError"});
  return NextResponse.json({ok:false,message:"เชื่อมระบบเลขเอกสารไม่สำเร็จ"},{status:503,headers});
}
async function body(request:NextRequest):Promise<Record<string,unknown>> {
  assertTrustedAuthRequest(request,maxBytes); assertCsrf(request);
  const raw=await request.text();
  if(Buffer.byteLength(raw)>maxBytes) throw new DocumentNumberError(413,"ข้อมูลมีขนาดเกินกำหนด");
  let value:unknown; try {value=JSON.parse(raw);} catch {throw new DocumentNumberError(400,"ข้อมูลไม่ถูกต้อง");}
  if(!value || typeof value!=="object" || Array.isArray(value)) throw new DocumentNumberError(400,"ข้อมูลไม่ถูกต้อง");
  return value as Record<string,unknown>;
}
export async function GET(request:NextRequest) {
  try { const {user,type}=await scope(request); const q=request.nextUrl.searchParams;
    return NextResponse.json({ok:true,data:await readNumberState(user,type,q.get("date")??undefined,q.get("prefix")??undefined,undefined,{yearFormat:q.get("yearFormat")??undefined,sequenceDigits:q.get("sequenceDigits")??undefined,useWarehouseCode:q.get("useWarehouseCode")??undefined,warehouseCode:q.get("warehouseCode")??undefined})},{headers});
  } catch(error) {return failure(error);}
}
export async function POST(request:NextRequest) {
  try {const data=await body(request); const {user,type}=await scope(request);
    const result=data.action==="reserve" ? await reserveNumber(user,type,{date:data.date,prefix:data.prefix,expected:data.expected,yearFormat:data.yearFormat,sequenceDigits:data.sequenceDigits,useWarehouseCode:data.useWarehouseCode,warehouseCode:data.warehouseCode}) : data.action==="settings" ? await saveNumberSettings(user,type,data.prefix,undefined,{yearFormat:data.yearFormat,sequenceDigits:data.sequenceDigits,useWarehouseCode:data.useWarehouseCode,warehouseCode:data.warehouseCode}) : null;
    if(!result) throw new DocumentNumberError(400,"ไม่พบคำสั่ง");
    return NextResponse.json({ok:true,data:result},{headers});
  } catch(error) {return failure(error);}
}

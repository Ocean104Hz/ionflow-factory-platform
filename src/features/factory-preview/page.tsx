import { cookies } from "next/headers";
import { connection } from "next/server";
import { notFound, redirect } from "next/navigation";
import { SESSION_COOKIE } from "@/src/server/auth/auth-http";
import { verifyFirebaseSessionCookie } from "@/src/server/auth/firebase-admin";
import { loadPreview } from "@/src/server/factories/preview";
import { Preview, Notice } from "./workspace";

async function verifiedUid() {
  const session = (await cookies()).get(SESSION_COOKIE)?.value;
  return session ? (await verifyFirebaseSessionCookie(session)).uid : null;
}

export async function PreviewPage({
  params,
  masters = false,
}: {
  masters?: boolean;
  params?: Promise<{ factoryId: string }>;
}) {
  await connection();
  const result = await loadPreview(
    verifiedUid,
    (await params)?.factoryId,
    masters ? "site_warehouse_master.read" : "workspace",
  );
  if (result.state === "disabled" || result.state === "denied") notFound();
  if (result.state === "signedOut")
    return <Notice message="กรุณาเข้าสู่ระบบก่อนเลือกพื้นที่ทำงาน" />;
  if (result.state !== "ready")
    return <Notice message="โหลดข้อมูลโรงงานไม่สำเร็จ" retry />;
  const { data } = result;
  if (!data.current && data.factories.length === 1)
    redirect("/factory-workspace/" + data.factories[0].id);
  return <Preview key={data.current ?? "select"} data={data} />;
}

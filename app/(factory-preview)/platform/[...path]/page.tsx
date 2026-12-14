import { cookies } from "next/headers";
import { connection } from "next/server";
import { notFound } from "next/navigation";
import { SESSION_COOKIE } from "@/src/server/auth/auth-http";
import { verifyFirebaseSessionCookie } from "@/src/server/auth/firebase-admin";
import { manage, ManagementError } from "@/src/server/factories/management";
import { Notice } from "@/src/features/factory-preview/workspace";
import { Management } from "@/src/features/factory-preview/management";
export const instant = false;
export default async function Page({
  params,
}: {
  params: Promise<{ path: string[] }>;
}) {
  await connection();
  const { path } = await params;
  if (
    !["companies", "factories"].includes(path[0]) ||
    path.length > 2 ||
    (path[1] && !/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(path[1]))
  )
    notFound();
  try {
    await manage(
      async () => {
        const value = (await cookies()).get(SESSION_COOKIE)?.value;
        return value ? (await verifyFirebaseSessionCookie(value)).uid : null;
      },
      "GET",
      [],
    );
  } catch (e) {
    if (e instanceof ManagementError && e.status === 503)
      return <Notice message={e.message} retry />;
    notFound();
  }
  return (
    <Management
      key={path.join("/")}
      group={path[0]}
      id={path[1]?.toLowerCase()}
    />
  );
}

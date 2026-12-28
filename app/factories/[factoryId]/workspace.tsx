import { businessModules } from "@/src/lib/business-modules";
import { Suspense } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { LoadingState } from "@/src/components/factory/patterns";
import Link from "next/link";
import { Button } from "@/src/components/ui/button";
import { FactoryLogout } from "@/src/features/dashboard/factory-logout";
import { SESSION_COOKIE } from "@/src/server/auth/auth-http";
import { withFactorySession } from "@/src/server/factory-runtime/routing";
import { isFactorySession } from "@/src/server/factory-runtime/session";

type Access = {
  user: {
    id: string;
    displayName: string;
    modules: readonly string[];
    roles: readonly string[];
  };
  session: string;
  factoryId: string;
  canChangeOrders: boolean;
};

type Props = {
  params: Promise<{ factoryId: string }>;
  moduleKey: string;
  render: (access: Access) => React.ReactNode;
};

export function FactoryWorkspace(props: Props) {
  return (
    <Suspense fallback={<LoadingState />}>
      <Workspace {...props} />
    </Suspense>
  );
}

async function Workspace({ params, moduleKey, render }: Props) {
  await connection();
  const { factoryId } = await params;
  const session = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!isFactorySession(session)) redirect("/login");
  const member = await withFactorySession(
    session,
    factoryId,
    async ({ factory, user, canChangeOrders, client, schema }) => ({
      user,
      menu: (
        await client.query<{ key: string; href: string; title: string }>(
          `SELECT module_key AS key,title,href FROM "${schema}".app_modules WHERE is_active AND module_key=ANY($1::text[]) ORDER BY sort_order,module_key`,
          [user.modules],
        )
      ).rows.filter(
        (row) =>
          row.href.startsWith("/") &&
          businessModules.get(row.href.slice(1)) === row.key &&
          (row.key !== "settings" || user.roles.includes("factory_admin")),
      ),
      canChangeOrders:
        canChangeOrders && process.env.FACTORY_SERVICES_ENABLED === "true",
      factory,
      displayName: user.displayName,
      dashboard: user.modules.includes("dashboard"),
      orders: user.modules.includes("production_orders"),
      allowed:
        user.modules.includes(moduleKey) &&
        (moduleKey !== "settings" || user.roles.includes("factory_admin")),
    }),
  ).catch(() => null);
  if (!member) redirect("/login");

  return (
    <main className="factory-itech-theme mx-auto min-h-screen max-w-screen-2xl space-y-6 p-4 md:p-8">
      <header className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border bg-card px-6 py-4 shadow-sm">
        <div>
          <p className="text-xs font-semibold tracking-wider text-muted-foreground">
            {member.factory.code}
          </p>
          <p className="text-xl font-bold text-primary">
            {member.factory.name}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-sm">
          {moduleKey !== "dashboard" && member.dashboard && (
            <Button asChild variant="ghost">
              <Link href={`/factories/${factoryId}/dashboard`}>แดชบอร์ด</Link>
            </Button>
          )}
          {moduleKey !== "production_orders" && member.orders && (
            <Button asChild variant="ghost">
              <Link href={`/factories/${factoryId}/production-orders`}>
                คำสั่งการผลิต
              </Link>
            </Button>
          )}
          {member.displayName}
          <FactoryLogout />
        </div>
      </header>
      <div className="grid items-start gap-5 lg:grid-cols-[15rem_minmax(0,1fr)]">
        <nav
          aria-label="เมนูโรงงาน"
          className="grid max-h-64 gap-1 overflow-y-auto rounded-2xl border bg-card p-3 text-sm lg:sticky lg:top-4 lg:max-h-[90vh]"
        >
          {member.menu.map((item) => (
            <Link
              key={item.key}
              prefetch={false}
              aria-current={item.key === moduleKey ? "page" : undefined}
              className="rounded-lg px-3 py-2 hover:bg-muted aria-[current=page]:bg-primary aria-[current=page]:text-primary-foreground"
              href={`/factories/${factoryId}${item.href}`}
            >
              {item.title}
            </Link>
          ))}
        </nav>
        <div
          className="min-w-0 space-y-5"
          key={factoryId + "/" + member.user.id + "/" + moduleKey}
        >
          {member.allowed ? (
            render({
              factoryId,
              session,
              user: member.user,
              canChangeOrders: member.canChangeOrders,
            })
          ) : (
            <p role="alert">
              บัญชีนี้ยังไม่มีสิทธิ์ดูหน้านี้ กรุณาติดต่อผู้ดูแลโรงงาน
            </p>
          )}
        </div>
      </div>
    </main>
  );
}

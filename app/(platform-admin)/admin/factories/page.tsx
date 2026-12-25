
import { Suspense } from "react";
import { redirect } from "next/navigation";

import {
  readCurrentPlatformAdmin,
} from "@/src/server/platform-admin/authorization.ts";

import {
  LoadingState,
} from "@/src/components/factory/patterns";

import FactoryManagementClient from "./factory-management-client";

export const metadata = {
  title: "Factory Management",
};

export default function Page() {
  return (
    <Suspense fallback={<LoadingState />}>
      <ProtectedFactoryManagement />
    </Suspense>
  );
}

async function ProtectedFactoryManagement() {
  const admin = await readCurrentPlatformAdmin();

  if (!admin) {
    redirect("/admin/login");
  }

  return <FactoryManagementClient />;
}

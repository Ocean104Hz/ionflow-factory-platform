import { Suspense, type ReactNode } from "react";
import { Skeleton } from "@/src/components/ui/skeleton";

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <Suspense
      fallback={
        <main role="status" className="mx-auto max-w-xl p-8">
          กำลังตรวจสอบสิทธิ์โรงงาน
          <Skeleton className="mt-4 h-40" />
        </main>
      }
    >
      {children}
    </Suspense>
  );
}

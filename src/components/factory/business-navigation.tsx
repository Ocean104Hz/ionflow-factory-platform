"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import type { ComponentProps } from "react";
import { businessHref, factoryPrefix } from "@/src/lib/factory-path";

export function useModulePath() {
  const path = usePathname();
  return path.slice(factoryPrefix(path).length);
}
export function useBusinessRouter() {
  const router = useRouter(),
    pathname = usePathname();
  return {
    ...router,
    push: (href: string) => router.push(businessHref(href, pathname)),
  };
}
export default function BusinessLink({
  href,
  ...props
}: ComponentProps<typeof Link>) {
  const pathname = usePathname();
  return (
    <Link
      {...props}
      href={typeof href === "string" ? businessHref(href, pathname) : href}
    />
  );
}

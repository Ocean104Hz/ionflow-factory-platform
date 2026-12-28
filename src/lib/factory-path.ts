// URLs only. Session binding and module authorization are checked server-side.
export function factoryPrefix(pathname: string) {
  if (pathname !== "/factories" && !pathname.startsWith("/factories/"))
    return "";
  const match =
    /^\/factories\/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}(?=\/|$)/.exec(
      pathname,
    );
  if (!match) throw new Error("INVALID_FACTORY_PATH");
  return match[0];
}
export function moduleUrl(path: string, pathname: string) {
  const prefix = factoryPrefix(pathname);
  if (
    !prefix ||
    path.startsWith("/api/auth/") ||
    path.startsWith("/api/factories/")
  )
    return path;
  if (!path.startsWith("/api/") || path.includes("..") || path.includes("\\"))
    throw new Error("INVALID_BUSINESS_URL");
  return "/api" + prefix + "/modules/" + path.slice(5);
}

export function businessFetch(input: RequestInfo | URL, init?: RequestInit) {
  const pathname = window.location.pathname;
  if (!factoryPrefix(pathname)) return fetch(input, init);
  const path = new URL(String(input), window.location.origin);
  if (path.origin !== window.location.origin)
    throw new Error("INVALID_BUSINESS_URL");
  return fetch(moduleUrl(path.pathname + path.search, pathname), {
    ...init,
    redirect: "error",
    credentials: "same-origin",
    cache: "no-store",
  });
}
export function businessHref(href: string, pathname: string) {
  if (
    !href.startsWith("/") ||
    href.startsWith("//") ||
    href.startsWith("/factories/") ||
    href === "/login"
  )
    return href;
  return factoryPrefix(pathname) + href;
}

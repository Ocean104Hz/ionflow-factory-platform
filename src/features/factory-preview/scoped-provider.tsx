"use client";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Button } from "@/src/components/ui/button";
type Send = (url: string, init?: RequestInit) => Promise<Response>;
const Requests = createContext<Send | null>(null);
export function useScopedRequest() {
  const send = useContext(Requests);
  if (!send) throw Error("Missing workspace");
  return send;
}
// A single server-issued view key per user and factory. Never a credential.
export function ScopedProvider({
  factory,
  view,
  children,
}: {
  factory: string;
  view: string;
  children: ReactNode;
}) {
  const [revoked, setRevoked] = useState(false);
  const lifetime = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      lifetime.current?.abort();
      lifetime.current = null;
    },
    [],
  );
  const send = useCallback<Send>(
    async (url, init) => {
      if (!url.startsWith("/api/factory-workspace/" + factory + "/"))
        throw Error("Invalid scope");
      const life = (lifetime.current ??= new AbortController());
      const signal = init?.signal
        ? AbortSignal.any([init.signal, life.signal])
        : life.signal;
      const headers = new Headers(init?.headers);
      headers.set("x-workspace-view", view);
      const response = await fetch(url, {
        ...init,
        signal,
        headers,
        cache: "no-store",
      });
      signal.throwIfAborted();
      if ([401, 403].includes(response.status)) {
        life.abort();
        setRevoked(true);
        throw Error("Access denied");
      }
      return response;
    },
    [factory, view],
  );
  if (revoked)
    return (
      <section role="alert">
        สิทธิ์เข้าถึงพื้นที่ทำงานเปลี่ยนไป{" "}
        <Button onClick={() => location.reload()}>ตรวจสอบอีกครั้ง</Button>
      </section>
    );
  return <Requests.Provider value={send}>{children}</Requests.Provider>;
}

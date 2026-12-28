"use client";

import { useState } from "react";
import { Button } from "@/src/components/ui/button";
import { readFactoryCsrfToken } from "@/src/components/factory/use-settings-postgres";

export function FactoryLogout() {
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);

  async function logout() {
    setFailed(false);
    setPending(true);
    try {
      const response = await fetch("/api/auth/logout", {
        method: "POST",
        credentials: "same-origin",
        headers: { "x-csrf-token": await readFactoryCsrfToken() },
      });
      if (!response.ok) throw new Error();
      window.location.replace("/login");
    } catch {
      setFailed(true);
      setPending(false);
    }
  }

  return (
    <>
      <Button variant="outline" disabled={pending} onClick={logout}>
        {pending ? "กำลังออกจากระบบ…" : "ออกจากระบบ"}
      </Button>
      {failed && <span role="alert">ออกจากระบบไม่สำเร็จ กรุณาลองใหม่</span>}
    </>
  );
}

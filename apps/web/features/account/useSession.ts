"use client";
import { useEffect, useState } from "react";
import type { AccountUser } from "./Account";
export function useSession() {
  const [user, setUser] = useState<AccountUser | null>(null);
  const [ready, setReady] = useState(false);
  async function refresh() {
    try {
      const response = await fetch("/api/me", { cache: "no-store" });
      setUser(response.ok ? ((await response.json()) as AccountUser) : null);
    } catch {
      setUser(null);
    } finally {
      setReady(true);
    }
  }
  useEffect(() => {
    void refresh();
  }, []);
  return { user, ready, refresh };
}

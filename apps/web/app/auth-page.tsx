"use client";

import { useEffect, useState } from "react";
import Account, { type AccountUser } from "./account";

export default function AuthPage({ section }: { section: string }) {
  const [user, setUser] = useState<AccountUser | null>(null);
  const [ready, setReady] = useState(false);

  async function refresh() {
    try {
      const response = await fetch("/api/me", { cache: "no-store" });
      setUser(response.ok ? await response.json() : null);
    } catch {
      setUser(null);
    } finally {
      setReady(true);
    }
  }

  useEffect(() => {
    void refresh();
  }, []);

  return (
    <div style={{ minHeight: "100vh", display: "flex", flexDirection: "column" }}>
      <header>
        <div className="wrap bar" style={{ justifyContent: "space-between" }}>
          <a className="brand" href="/">
            <svg width="36" height="36" viewBox="0 0 36 36" aria-hidden="true">
              <path fill="#ab81ff" d="M2 4l9 3v26l-9-4zM14 7l9-4v11l-9 9z" />
              <path
                fill="#8650fc"
                d="M14 26L34 5h-8L14 17zm2-1 6-6 12 12H23z"
              />
            </svg>
            Kornhwa
          </a>
          <a className="back" href="/">
            Volver al inicio
          </a>
        </div>
      </header>
      <main
        className="wrap"
        style={{
          flex: 1,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          paddingBlock: "32px",
          width: "100%",
        }}
      >
        {!ready && section === "perfil" ? (
          <p>Cargando cuenta…</p>
        ) : (
          <Account section={section} user={user} refresh={refresh} />
        )}
      </main>
    </div>
  );
}

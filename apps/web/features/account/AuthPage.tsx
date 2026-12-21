"use client";
import Account from "./Account";
import { useSession } from "./useSession";
import { Brand } from "@/components/Brand";
export default function AuthPage({ section }: { section: string }) {
  const { user, ready, refresh } = useSession();
  return (
    <div className="flex min-h-screen flex-col">
      <header className="site-header">
        <div className="wrap bar justify-between">
          <Brand href="/" />
          <a href="/">Volver al inicio</a>
        </div>
      </header>
      <main className="flex w-full flex-1 items-center justify-center py-8">
        {!ready && section === "perfil" ? (
          <p>Cargando cuenta…</p>
        ) : (
          <Account section={section} user={user} refresh={refresh} />
        )}
      </main>
    </div>
  );
}

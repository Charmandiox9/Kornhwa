"use client";
import Account from "./Account";
import { useSession } from "./useSession";
import { Brand } from "@/components/Brand";
import { Skeleton } from "@/components/ui/Skeleton";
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
          <div
            className="grid w-full max-w-[460px] gap-3"
            role="status"
            aria-label="Cargando cuenta"
          >
            <Skeleton className="h-8 w-2/3" />
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
          </div>
        ) : (
          <Account section={section} user={user} refresh={refresh} />
        )}
      </main>
    </div>
  );
}

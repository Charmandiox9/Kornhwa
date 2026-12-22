"use client";
import { useEffect, useRef, useState } from "react";
import {
  Bookmark,
  Clock3,
  Compass,
  House,
  LibraryBig,
  LoaderCircle,
  Lock,
  PenLine,
  Search,
  UserRound,
  X,
} from "lucide-react";
import { Brand } from "@/components/Brand";
import { useSession } from "@/features/account/useSession";
import Account from "@/features/account/Account";
import { CatalogView } from "@/features/catalog/CatalogView";
import { WorkDetail } from "@/features/catalog/WorkDetail";
import { PublishedReader } from "@/features/reader/PublishedReader";
import { MyLibrary } from "@/features/library/MyLibrary";
import { NotificationBell } from "@/features/library/NotificationBell";
import Admin from "@/features/admin/Admin";
import Publisher from "@/features/studio/Publisher";
const links = [
  ["inicio", "Inicio", House, "/"],
  ["biblioteca", "Biblioteca", Compass, "/biblioteca"],
  ["ultimos", "Últimos", Clock3, "/ultimos"],
  ["mis-manhwas", "Mis manhwas", LibraryBig, "/mi-biblioteca"],
] as const;

function legacyHashToPath(hashValue: string): string | null {
  const [sec, arg, subarg] = hashValue.split("/");
  if (sec === "inicio") return "/";
  if (sec === "biblioteca") return "/biblioteca";
  if (sec === "ultimos") return "/ultimos";
  if (sec === "mis-manhwas") return "/mi-biblioteca";
  if (sec === "estudio" && !arg && !subarg) return "/estudio";
  if (sec === "admin" && !arg) return "/admin";
  if (sec === "serie" && arg) return `/obra/${encodeURIComponent(arg)}`;
  if (sec === "publicado" && arg) return `/leer/${encodeURIComponent(arg)}`;
  if (
    ["ingresar", "registro", "recuperar", "restablecer", "perfil"].includes(sec)
  ) {
    return "/" + sec;
  }
  return null;
}
export default function AppShell({
  initialSection = "inicio",
  initialArg,
}: {
  initialSection?: string;
  initialArg?: string;
}) {
  const { user, ready, refresh } = useSession();
  const publisher = user?.roles.some((r) => r === "PUBLISHER" || r === "ADMIN");
  const isAdmin = user?.roles.includes("ADMIN");
  const initialPath = initialArg
    ? `${initialSection}/${initialArg}`
    : initialSection;
  const searchRef = useRef<HTMLInputElement>(null);
  const [path, setPath] = useState(initialPath),
    [query, setQuery] = useState(""),
    [filter, setFilter] = useState(""),
    [menu, setMenu] = useState(false);
  useEffect(() => {
    function route() {
      const hash = location.hash.slice(1);
      if (hash) {
        if (hash === "historial") {
          setPath(initialPath || "inicio");
          return;
        }
        const mapped = legacyHashToPath(hash);
        if (mapped && location.pathname !== mapped) {
          location.replace(mapped + location.search);
          return;
        }
      }
      const next =
        hash && hash !== "historial" ? hash : initialPath || "inicio";
      setPath(next);
      if (initialPath !== "biblioteca") setQuery("");
      setFilter("");
      setMenu(false);
      let keepScroll = false;
      if (next === "biblioteca") {
        try {
          keepScroll =
            Number(
              window.sessionStorage.getItem(
                `kornhwa:catalog-scroll:${location.search}`,
              ),
            ) > 0;
        } catch {
          keepScroll = false;
        }
      }
      if (!keepScroll) window.scrollTo(0, 0);
    }
    route();
    window.addEventListener("hashchange", route);
    return () => window.removeEventListener("hashchange", route);
  }, [initialPath]);
  useEffect(() => {
    function handleSearchKeys(event: KeyboardEvent) {
      if (
        !searchRef.current ||
        event.defaultPrevented ||
        document.querySelector('[aria-modal="true"],dialog[open]')
      )
        return;
      if (event.key === "Escape") setMenu(false);
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setMenu(false);
        searchRef.current.focus();
        searchRef.current.select();
      }
      if (
        event.key === "Escape" &&
        document.activeElement === searchRef.current
      ) {
        setQuery("");
        searchRef.current?.blur();
      }
    }
    window.addEventListener("keydown", handleSearchKeys);
    return () => window.removeEventListener("keydown", handleSearchKeys);
  }, []);
  const [section, arg, subarg] = path.split("/"),
    collection = section === "mis-manhwas";
  const nav = links.map(([key, label, Icon, href]) => (
    <a
      key={key}
      className={section === key && !query ? "active" : ""}
      href={href}
      aria-current={section === key ? "page" : undefined}
      onClick={() => {
        setMenu(false);
        setQuery("");
      }}
    >
      <Icon />
      {label}
    </a>
  ));

  if (section === "publicado")
    return ready ? (
      <PublishedReader key={arg} id={arg} user={user} />
    ) : (
      <p role="status" className="wrap">
        Cargando lector…
      </p>
    );
  return (
    <>
      <header className="site-header">
        <div className="wrap bar">
          <Brand href="/" onClick={() => setQuery("")} />{" "}
          <nav className="site-nav max-[911px]:hidden">{nav}</nav>
          <label className="search">
            <Search />
            <input
              ref={searchRef}
              aria-keyshortcuts="Control+K Meta+K"
              aria-label="Buscar obras"
              placeholder="Buscar…"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setMenu(false);
              }}
            />
            {query && (
              <button aria-label="Borrar búsqueda" onClick={() => setQuery("")}>
                <X />
              </button>
            )}
          </label>
          {user && <NotificationBell />}
          <button
            className="size-11 shrink-0 rounded-full border border-[#57417f] bg-[#32274b] text-[#c5abff] "
            aria-label="Cuenta"
            aria-expanded={menu}
            onClick={() => setMenu(!menu)}
          >
            <UserRound />
          </button>
          {menu && (
            <div className="absolute top-[72px] right-0 z-4 rounded-xl bg-[#212127] p-[18px] shadow-[0_10px_40px_#0008] max-[641px]:top-[60px] [&_a]:pt-4">
              {user ? (
                <>
                  <small>{user.name}</small>
                  <a href="/perfil" onClick={() => setMenu(false)}>
                    <UserRound />
                    Mi perfil
                  </a>
                </>
              ) : (
                <>
                  <a href="/ingresar" onClick={() => setMenu(false)}>
                    Iniciar sesión
                  </a>
                  <a href="/registro" onClick={() => setMenu(false)}>
                    Crear cuenta
                  </a>
                </>
              )}
              {publisher && (
                <a href="/estudio" onClick={() => setMenu(false)}>
                  <PenLine />
                  Estudio
                </a>
              )}
              {isAdmin && (
                <a href="/admin" onClick={() => setMenu(false)}>
                  <UserRound />
                  Administración
                </a>
              )}
              <a href="/mi-biblioteca" onClick={() => setMenu(false)}>
                <Bookmark />
                Mis manhwas
              </a>
            </div>
          )}
        </div>
      </header>
      <main className="wrap">
        {!query && section === "perfil" ? (
          ready ? (
            <Account section="perfil" user={user} refresh={refresh} />
          ) : (
            <section
              className="grid min-h-[56vh] place-items-center py-12"
              role="status"
              aria-live="polite"
            >
              <div className="grid w-[min(100%,420px)] justify-items-center gap-3 rounded-[18px] border border-white/10 bg-[#171620] px-7 py-9 text-center shadow-[0_18px_50px_#0006]">
                <span className="flex size-12 items-center justify-center rounded-full border border-[#57417f] bg-[#2a2140] text-accent">
                  <LoaderCircle
                    size={22}
                    className="animate-spin motion-reduce:animate-none"
                    aria-hidden="true"
                  />
                </span>
                <strong className="font-display text-[17px] font-extrabold text-[#f4f1fc]">
                  Cargando perfil…
                </strong>
                <span className="text-[13px] leading-[1.5] text-[#b4aec4]">
                  Verificando tu sesión de Kornhwa.
                </span>
              </div>
            </section>
          )
        ) : !query && section === "admin" ? (
          !ready ? (
            <section
              className="grid min-h-[56vh] place-items-center py-12"
              role="status"
              aria-live="polite"
            >
              <div className="grid w-[min(100%,420px)] justify-items-center gap-3 rounded-[18px] border border-white/10 bg-[#171620] px-7 py-9 text-center shadow-[0_18px_50px_#0006]">
                <span className="flex size-12 items-center justify-center rounded-full border border-[#57417f] bg-[#2a2140] text-accent">
                  <LoaderCircle
                    size={22}
                    className="animate-spin motion-reduce:animate-none"
                    aria-hidden="true"
                  />
                </span>
                <strong className="font-display text-[17px] font-extrabold text-[#f4f1fc]">
                  Comprobando acceso…
                </strong>
                <span className="text-[13px] leading-[1.5] text-[#b4aec4]">
                  Verificando tu sesión y permisos de administración.
                </span>
              </div>
            </section>
          ) : (
            <Admin user={user} />
          )
        ) : !query && section === "estudio" && !publisher ? (
          <section
            className="grid min-h-[56vh] place-items-center py-12"
            role={ready ? undefined : "status"}
            aria-live={ready ? undefined : "polite"}
          >
            <div className="grid w-[min(100%,420px)] justify-items-center gap-3 rounded-[18px] border border-white/10 bg-[#171620] px-7 py-9 text-center shadow-[0_18px_50px_#0006]">
              <span className="flex size-12 items-center justify-center rounded-full border border-[#57417f] bg-[#2a2140] text-accent">
                {ready ? (
                  <Lock size={20} aria-hidden="true" />
                ) : (
                  <LoaderCircle
                    size={22}
                    className="animate-spin motion-reduce:animate-none"
                    aria-hidden="true"
                  />
                )}
              </span>
              <strong className="font-display text-[17px] font-extrabold text-[#f4f1fc]">
                {ready ? "Acceso restringido" : "Comprobando acceso…"}
              </strong>
              <span className="text-[13px] leading-[1.5] text-[#b4aec4]">
                {ready
                  ? "El Estudio requiere permisos de publicación."
                  : "Verificando tu sesión y permisos del Estudio."}
              </span>
              {ready && (
                <a className="primary mt-2" href={user ? "/" : "/ingresar"}>
                  {user ? "Volver al inicio" : "Iniciar sesión"}
                </a>
              )}
            </div>
          </section>
        ) : !query && section === "estudio" ? (
          <Publisher
            key={`${arg || ""}:${subarg || ""}`}
            initialWorkId={arg}
            initialAction={subarg}
          />
        ) : !query && section === "serie" ? (
          <WorkDetail key={arg} id={arg} user={user} />
        ) : !query && collection ? (
          <MyLibrary user={user} filter={filter} onFilterChange={setFilter} />
        ) : !query && ["obra", "leer", "demo-estudio"].includes(section) ? (
          <p>
            Esta muestra ya no está disponible.{" "}
            <a href="/biblioteca">Explorar biblioteca</a>
          </p>
        ) : (
          <CatalogView
            key={section}
            section={section}
            query={query}
            setQuery={setQuery}

            user={user}
          />
        )}
      </main>
      <footer className="wrap">
        Kornhwa · Manga, manhwa y cómic en español
      </footer>
      <nav className="site-nav mobile">{nav}</nav>
    </>
  );
}

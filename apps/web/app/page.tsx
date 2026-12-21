"use client";
import { useEffect, useState } from "react";
import {
  ArrowRight,
  BookOpen,
  Bookmark,
  Clock3,
  Compass,
  Flame,
  House,
  LibraryBig,
  PenLine,
  Search,
  UserRound,
  X,
} from "lucide-react";
import Publisher from "./publisher";
import {
  MyLibrary,
  workCover,
  WORK_TYPE_LABELS,
  PublishedCards,
  PublishedReader,
  WorkDetail,
  usePublications,
} from "./publications";
import { type AccountUser } from "./account";
import Admin from "./admin";
const links = [
  ["inicio", "Inicio", House],
  ["biblioteca", "Biblioteca", Compass],
  ["ultimos", "Últimos", Clock3],
  ["mis-manhwas", "Mis manhwas", LibraryBig],
] as const;
export default function Home() {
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
  const publisher = user?.roles.some((r) => r === "PUBLISHER" || r === "ADMIN");
  const isAdmin = user?.roles.includes("ADMIN");
  const [path, setPath] = useState("inicio"),
    [query, setQuery] = useState(""),
    [filter, setFilter] = useState(""),
    [genreFilter, setGenreFilter] = useState(""),
    [statusFilter, setStatusFilter] = useState(""),
    [menu, setMenu] = useState(false);
  useEffect(() => {
    function route() {
      const next = location.hash.slice(1) || "inicio";
      if (
        ["ingresar", "registro", "recuperar", "restablecer", "perfil"].includes(
          next.split("/")[0],
        )
      ) {
        location.replace("/" + next.split("/")[0] + location.search);
        return;
      }
      setPath(next);
      setQuery("");
      setFilter("");
      setGenreFilter("");
      setStatusFilter("");
      setMenu(false);
      window.scrollTo(0, 0);
    }
    route();
    window.addEventListener("hashchange", route);
    return () => window.removeEventListener("hashchange", route);
  }, []);
  const [section, arg, subarg] = path.split("/"),
    home = section === "inicio",
    collection = section === "mis-manhwas",
    library = section === "biblioteca";
  const nav = links.map(([key, label, Icon]) => (
    <a
      key={key}
      className={section === key && !query ? "active" : ""}
      href={"#" + key}
      onClick={() => {
        setMenu(false);
        setQuery("");
      }}
    >
      <Icon />
      {label}
    </a>
  ));

  const catalog = usePublications(section, query, library ? filter : "", {
    genre: library ? genreFilter : undefined,
    status: library ? statusFilter : undefined,
  });
  const featured =
    home && !query && !catalog.failed && !catalog.loading
      ? catalog.rows[0]
      : undefined;
  const filtered = Boolean(
    query.trim() || (library && (filter || genreFilter || statusFilter)),
  );
  if (section === "publicado")
    return <PublishedReader key={arg} id={arg} user={user} />;
  return (
    <>
      <header>
        <div className="wrap bar">
          <a className="brand" href="#inicio" onClick={() => setQuery("")}>
            <svg width="36" height="36" viewBox="0 0 36 36" aria-hidden="true">
              <path fill="#ab81ff" d="M2 4l9 3v26l-9-4zM14 7l9-4v11l-9 9z" />
              <path
                fill="#8650fc"
                d="M14 26L34 5h-8L14 17zm2-1 6-6 12 12H23z"
              />
            </svg>
            Kornhwa
          </a>
          <nav>{nav}</nav>
          <label className="search">
            <Search />
            <input
              aria-label="Buscar obras"
              placeholder="Buscar obras..."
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
          <button
            className="avatar"
            aria-label="Cuenta"
            aria-expanded={menu}
            onClick={() => setMenu(!menu)}
          >
            <UserRound />
          </button>
          {menu && (
            <div className="menu">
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
                <a href="#estudio" onClick={() => setMenu(false)}>
                  <PenLine />
                  Estudio
                </a>
              )}
              {isAdmin && (
                <a href="#admin" onClick={() => setMenu(false)}>
                  <UserRound />
                  Administración
                </a>
              )}
              <a href="#mis-manhwas" onClick={() => setMenu(false)}>
                <Bookmark />
                Mis manhwas
              </a>
            </div>
          )}
        </div>
      </header>
      <main className="wrap">
        {!query && section === "admin" ? (
          !ready ? (
            <p>Comprobando acceso…</p>
          ) : (
            <Admin user={user} />
          )
        ) : !query && section === "estudio" && !publisher ? (
          <p>
            {ready
              ? "El Estudio requiere permisos de publicación."
              : "Comprobando acceso…"}
          </p>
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
            <a href="#biblioteca">Explorar biblioteca</a>
          </p>
        ) : (
          <>
            {featured && (
              <section
                className="hero"
                aria-label="Última publicación"
                style={{
                  backgroundImage: "url(" + workCover(featured.w) + ")",
                }}
              >
                <div className="copy">
                  <div className="kicker">
                    <Flame size={17} /> ÚLTIMA PUBLICACIÓN
                  </div>
                  <h1>
                    <a href={"#serie/" + featured.w.id}>{featured.w.title}</a>
                  </h1>
                  <div className="meta">
                    <b>
                      {WORK_TYPE_LABELS[featured.w.type] ?? featured.w.type}
                    </b>
                    <span>Cap. {featured.c.number}</span>
                  </div>
                  <p>{featured.w.synopsis}</p>
                  <div className="actions">
                    <a className="primary" href={"#publicado/" + featured.c.id}>
                      <BookOpen />
                      Leer capítulo
                    </a>
                    <a className="secondary" href={"#serie/" + featured.w.id}>
                      Ver ficha
                    </a>
                  </div>
                </div>
              </section>
            )}
            <div className="heading">
              <h2>
                {query ? (
                  <>
                    <Search />
                    Resultados
                  </>
                ) : collection ? (
                  <>
                    <LibraryBig />
                    Mis manhwas
                  </>
                ) : section === "biblioteca" ? (
                  <>
                    <Compass />
                    Biblioteca
                  </>
                ) : (
                  <>
                    <Clock3 />
                    Últimos capítulos
                  </>
                )}
              </h2>
              {home && !query && (
                <a href="#ultimos">
                  Ver todos <ArrowRight />
                </a>
              )}
            </div>
            {library && (
              <div className="filters">
                {["", "Manhwa", "Manhua", "Manga", "Cómic"].map((f) => (
                  <button
                    key={f}
                    onClick={() => setFilter(f)}
                    className={filter === f ? "primary" : "secondary"}
                  >
                    {f || "Todos"}
                  </button>
                ))}
                {catalog.genres.length > 0 && (
                  <select
                    aria-label="Filtrar por género"
                    value={genreFilter}
                    onChange={(e) => setGenreFilter(e.target.value)}
                  >
                    <option value="">Todos los géneros</option>
                    {catalog.genres.map((g) => (
                      <option key={g} value={g}>
                        {g}
                      </option>
                    ))}
                  </select>
                )}
                <select
                  aria-label="Filtrar por estado"
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                >
                  <option value="">Todos los estados</option>
                  <option value="ONGOING">En curso</option>
                  <option value="COMPLETED">Terminado</option>
                  <option value="HIATUS">En pausa</option>
                  <option value="CANCELLED">Cancelado</option>
                </select>
              </div>
            )}

            {catalog.loading ? (
              <p role="status">Cargando publicaciones…</p>
            ) : catalog.failed ? (
              <div role="alert">
                No se pudieron cargar las publicaciones.{" "}
                <button className="secondary" onClick={catalog.reload}>
                  Reintentar
                </button>
              </div>
            ) : catalog.empty ? (
              <div className="empty" role="status">
                {filtered ? (
                  <>
                    <p>No encontramos obras con estos filtros.</p>
                    <button
                      className="secondary"
                      onClick={() => {
                        setQuery("");
                        setFilter("");
                        setGenreFilter("");
                        setStatusFilter("");
                      }}
                    >
                      Limpiar filtros
                    </button>
                  </>
                ) : (
                  "Todavía no hay publicaciones."
                )}
              </div>
            ) : (
              <div className="grid">
                <PublishedCards rows={catalog.rows} />
              </div>
            )}
          </>
        )}
      </main>
      <footer className="wrap">
        Kornhwa · Manga, manhwa y cómic en español
      </footer>
      <nav className="mobile">{nav}</nav>
    </>
  );
}

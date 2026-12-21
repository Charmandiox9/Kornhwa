"use client";
import { useEffect, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Bookmark,
  Check,
  ChevronLeft,
  ChevronRight,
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
import { works, featured, statuses, cover } from "./catalog";
import Studio from "./studio";
import Publisher from "./publisher";
import {
  MyLibrary,
  PublishedCards,
  PublishedReader,
  WorkDetail,
  usePublications,
} from "./publications";
import Account, { type AccountUser } from "./account";
import Admin from "./admin";
const links = [
  ["inicio", "Inicio", House],
  ["biblioteca", "Biblioteca", Compass],
  ["ultimos", "Últimos", Clock3],
  ["mis-manhwas", "Mis manhwas", LibraryBig],
] as const;
type Saved = Record<number, string>;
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
    [slide, setSlide] = useState(0),
    [query, setQuery] = useState(""),
    [saved, setSaved] = useState<Saved>({}),
    [filter, setFilter] = useState(""),
    [genreFilter, setGenreFilter] = useState(""),
    [statusFilter, setStatusFilter] = useState(""),
    [menu, setMenu] = useState(false);
  useEffect(() => {
    function route() {
      setPath(location.hash.slice(1) || "inicio");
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
  const listKey = user ? "kornhwa.demo." + user.id : "kornhwa.demo";
  useEffect(() => {
    setSaved(JSON.parse(localStorage.getItem(listKey) || "{}"));
  }, [listKey]);
  const [section, arg] = path.split("/"),
    home = section === "inicio",
    detail = section === "obra",
    collection = section === "mis-manhwas";
  const id = arg && works[Number(arg)] ? Number(arg) : featured[slide],
    [title, type, genre, desc, num] = works[id];
  function save(i: number, status: string) {
    const next = { ...saved, [i]: status };
    setSaved(next);
    localStorage.setItem(listKey, JSON.stringify(next));
  }
  function toggle(i: number) {
    save(i, saved[i] ? "" : "Pendiente");
  }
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
  const cards = works
    .map(([name, kind, tag, , n, time], i) => ({ name, kind, tag, n, time, i }))
    .filter(({ name, kind, tag, i }) =>
      query
        ? name.toLowerCase().includes(query.toLowerCase().trim())
        : collection
          ? saved[i] && (!filter || saved[i] === filter)
          : !filter || kind === filter || tag === filter,
    );
  const catalog = usePublications(section, query, filter, {
    genre: section === "biblioteca" ? genreFilter : undefined,
    status: section === "biblioteca" ? statusFilter : undefined,
  });
  const published = collection && !query ? [] : catalog.rows;
  if (section === "publicado")
    return <PublishedReader key={arg} id={arg} user={user} />;
  if (section === "leer") return <Reader id={id} />;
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
                  <a href="#perfil" onClick={() => setMenu(false)}>
                    <UserRound />
                    Mi perfil
                  </a>
                </>
              ) : (
                <>
                  <a href="#ingresar" onClick={() => setMenu(false)}>
                    Iniciar sesión
                  </a>
                  <a href="#registro" onClick={() => setMenu(false)}>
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
        {!query &&
        ["ingresar", "registro", "recuperar", "restablecer", "perfil"].includes(
          section,
        ) ? (
          !ready && section === "perfil" ? (
            <p>Cargando cuenta…</p>
          ) : (
            <Account
              key={section}
              section={section}
              user={user}
              refresh={refresh}
            />
          )
        ) : !query && section === "admin" ? (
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
          <Publisher />
        ) : !query && section === "serie" ? (
          <WorkDetail key={arg} id={arg} user={user} />
        ) : !query && collection ? (
          <MyLibrary
            user={user}
            filter={filter}
            onFilterChange={setFilter}
          />
        ) : !query && section === "demo-estudio" ? (
          <Studio />
        ) : !query && detail ? (
          <>
            <a className="back" href="#inicio">
              <ArrowLeft /> Inicio
            </a>
            <section className="detail">
              <img src={cover(id)} alt="" />
              <div>
                <small>
                  {type} · {genre}
                </small>
                <h1>{title}</h1>
                <p>{desc}</p>
                <div className="actions">
                  <a className="primary" href={"#leer/" + id}>
                    <BookOpen />
                    Leer muestra
                  </a>
                  <select
                    aria-label="Estado en Mis manhwas"
                    value={saved[id] || ""}
                    onChange={(e) => save(id, e.target.value)}
                  >
                    <option value="">
                      {saved[id] ? "Quitar de mi lista" : "Guardar en mi lista"}
                    </option>
                    {statuses.map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                </div>
              </div>
            </section>
            <h2>Capítulos</h2>
            <a className="row" href={"#leer/" + id}>
              Capítulo {num} · Muestra <ChevronRight />
            </a>
          </>
        ) : (
          <>
            {!query && home && (
              <section
                className="hero"
                aria-label="Obras destacadas"
                style={{
                  backgroundImage:
                    "url(" +
                    (id === 5 ? "/media/demo/hero.webp" : cover(id)) +
                    ")",
                }}
              >
                <div className="copy">
                  <div className="kicker">
                    <Flame size={17} fill="currentColor" /> DESTACADO
                  </div>
                  <h1>
                    <a href={"#obra/" + id}>{title}</a>
                  </h1>
                  <div className="meta">
                    <b>{type}</b>
                    <span>{genre}</span>
                    <span>
                      {id === 1 ? "Drama" : id === 2 ? "Misterio" : "Fantasía"}
                    </span>
                    <span>Cap. {num}</span>
                  </div>
                  <p>{desc}</p>
                  <div className="actions">
                    <a className="primary" href={"#leer/" + id}>
                      <BookOpen />
                      Leer ahora
                    </a>
                    <button className="secondary" onClick={() => toggle(id)}>
                      {saved[id] ? <Check /> : <Bookmark />}
                      {saved[id] ? "Guardado" : "Mi lista"}
                    </button>
                  </div>
                </div>
                <div className="dots">
                  {featured.map((f, i) => (
                    <button
                      aria-label={"Mostrar " + works[f][0]}
                      className={slide === i ? "selected" : ""}
                      key={f}
                      onClick={() => setSlide(i)}
                    />
                  ))}
                </div>
                <div className="arrows">
                  <button
                    aria-label="Anterior"
                    onClick={() => setSlide((slide + 3) % 4)}
                  >
                    <ChevronLeft />
                  </button>
                  <button
                    aria-label="Siguiente"
                    onClick={() => setSlide((slide + 1) % 4)}
                  >
                    <ChevronRight />
                  </button>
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
            {!query && section === "biblioteca" && (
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
            {catalog.failed && !collection && (
              <button className="secondary" onClick={catalog.reload}>
                No se pudieron cargar las publicaciones. Reintentar
              </button>
            )}
            <div className="grid">
              <PublishedCards rows={published} />
              {cards.map(({ i, name, n, time }) => (
                <article key={i}>
                  <a className="cover" href={"#obra/" + i}>
                    <img src={cover(i)} alt={name} />
                    <span>
                      {collection && !query ? saved[i] : "Hace " + time}
                    </span>
                  </a>
                  <a className="title" href={"#obra/" + i}>
                    {name}
                  </a>
                  <a className="chapter" href={"#leer/" + i}>
                    Capítulo {n}
                    <ChevronRight />
                  </a>
                </article>
              ))}
            </div>
            {!cards.length && !published.length && (
              <p className="empty">
                {collection && !query
                  ? "No hay obras en esta lista."
                  : "No encontramos obras."}{" "}
                <a
                  href="#biblioteca"
                  onClick={() => {
                    setFilter("");
                    setQuery("");
                  }}
                >
                  Explorar biblioteca
                </a>
              </p>
            )}
          </>
        )}
      </main>
      <footer className="wrap">
        Kornhwa · Catálogo de demostración{" "}
        <a href="#demo-estudio">
          <PenLine />
          Estudio de muestra
        </a>
      </footer>
      <nav className="mobile">{nav}</nav>
    </>
  );
}
function Reader({ id }: { id: number }) {
  const [single, setSingle] = useState(false),
    [page, setPage] = useState(0);
  const pages = [cover(id), ...(id === 5 ? ["/media/demo/chapter.webp"] : [])];
  return (
    <div className="reader">
      <div className="tools">
        <a href={"#obra/" + id} aria-label="Volver a la obra">
          <ArrowLeft />
        </a>
        <strong>{works[id][0]} · Muestra</strong>
        {pages.length > 1 && (
          <button
            onClick={() => {
              setSingle(!single);
              setPage(0);
            }}
          >
            {single ? "Modo continuo" : "Por páginas"}
          </button>
        )}
      </div>
      {(single ? [pages[page]] : pages).map((src) => (
        <img
          key={src}
          src={src}
          alt={
            src === cover(id)
              ? "Portada"
              : "El caballero desenvaina la espada bajo el eclipse"
          }
        />
      ))}
      <div className="actions">
        {single && (
          <button
            className="secondary"
            onClick={() => {
              setPage(1 - page);
              window.scrollTo(0, 0);
            }}
          >
            {page ? "Anterior" : "Siguiente"}
          </button>
        )}
        <a className="primary" href={"#obra/" + id}>
          Volver a la obra
        </a>
      </div>
    </div>
  );
}

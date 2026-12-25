import { Brand } from "@/components/Brand";
import type { LibraryUser } from "@/features/catalog/types";

const EXPLORE_LINKS = [
  { href: "/", label: "Inicio" },
  { href: "/biblioteca", label: "Biblioteca" },
  { href: "/ultimos", label: "Últimos capítulos" },
  { href: "/mi-biblioteca", label: "Mis manhwas" },
] as const;

const FORMAT_LINKS = [
  { href: "/biblioteca?type=MANHWA", label: "Manhwa" },
  { href: "/biblioteca?type=MANGA", label: "Manga" },
  { href: "/biblioteca?type=MANHUA", label: "Manhua" },
  { href: "/biblioteca?type=COMIC", label: "Cómic" },
] as const;

export function SiteFooter({
  user,
  home = false,
}: {
  user?: LibraryUser | null;
  home?: boolean;
}) {
  const isPublisher = Boolean(
    user?.roles?.some((r) => r === "PUBLISHER" || r === "ADMIN"),
  );
  const isAdmin = Boolean(user?.roles?.includes("ADMIN"));
  const year = new Date().getFullYear();

  return (
    <footer
      className={
        home ? "home-container site-footer-shell" : "wrap site-footer-shell"
      }
    >
      <div className="site-footer-grid">
        <div className="site-footer-brand">
          <Brand href="/" />
          <p className="site-footer-desc">
            Descubre, lee y organiza tus mangas, manhwas, manhuas y cómics
            favoritos en español con tu progreso sincronizado.
          </p>
        </div>

        <nav aria-label="Explorar" className="site-footer-col">
          <h3>Explorar</h3>
          <ul>
            {EXPLORE_LINKS.map((link) => (
              <li key={link.href}>
                <a href={link.href}>{link.label}</a>
              </li>
            ))}
          </ul>
        </nav>

        <nav aria-label="Formatos" className="site-footer-col">
          <h3>Formatos</h3>
          <ul>
            {FORMAT_LINKS.map((link) => (
              <li key={link.href}>
                <a href={link.href}>{link.label}</a>
              </li>
            ))}
          </ul>
        </nav>

        <nav aria-label="Cuenta" className="site-footer-col">
          <h3>Cuenta</h3>
          <ul>
            {user ? (
              <li>
                <a href="/perfil">Mi perfil</a>
              </li>
            ) : (
              <>
                <li>
                  <a href="/ingresar">Iniciar sesión</a>
                </li>
                <li>
                  <a href="/registro">Crear cuenta</a>
                </li>
              </>
            )}
            {isPublisher && (
              <li>
                <a href="/estudio">Estudio editorial</a>
              </li>
            )}
            {isAdmin && (
              <li>
                <a href="/admin">Administración</a>
              </li>
            )}
          </ul>
        </nav>
      </div>

      <div className="site-footer-bottom">
        <span>© {year} Kornhwa · Manga, manhwa y cómic en español</span>
        <span className="site-footer-meta">Lectura en línea</span>
      </div>
    </footer>
  );
}

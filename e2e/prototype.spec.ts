import { test, expect } from "@playwright/test";
const work = {
  id: "luna",
  title: "Luna de invierno",
  aliases: ["Éter"],
  genres: ["Fantasía"],
  status: "CANCELLED",
  type: "MANHWA",
  coverUrl: "/art/0.webp",
  synopsis: "Una noche de invierno.",
  chapterCount: 42,
  followers: 12400,
  ratingAverage: 4.8,
  ratingCount: 12,
  latestChapter: {
    id: "first",
    number: "42",
    publishedAt: "2026-01-01T00:00:00Z",
  },
};
for (const width of [360, 768, 1440]) {
  test("Catálogo, filtros y recuperación a " + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.route("**/api/me", (r) => r.fulfill({ status: 401, json: {} }));
    let mode = "empty";
    await page.route("**/api/catalog/genres", (r) =>
      r.fulfill({ json: ["Fantasía"] }),
    );
    await page.route(/\/api\/catalog\/summary(?:\?.*)?$/, (r) => {
      const params = new URL(r.request().url()).searchParams;
      if (mode === "failed") return r.fulfill({ status: 503, json: {} });
      const match =
        params.get("status") === "CANCELLED" &&
        params.get("type") === "MANHWA" &&
        params.get("genre") === "Fantasía" &&
        params.get("q") === "eter";
      const items = mode === "full" && match ? [work] : [];
      return r.fulfill({ json: { items, total: items.length, page: 1 } });
    });
    await page.goto("/biblioteca");
    await page.getByRole("button", { name: "Solo esenciales" }).click();
    await expect(page.getByText("Todavía no hay publicaciones.")).toBeVisible();
    const account = page.getByRole("button", { name: "Cuenta", exact: true });
    await account.press("Enter");
    await page.keyboard.press("Tab");
    await expect(
      page.getByRole("link", { name: "Iniciar sesión", exact: true }),
    ).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(account).toBeFocused();
    await page
      .getByRole("link", { name: "Saltar al contenido" })
      .press("Enter");
    await expect(page.getByRole("main")).toBeFocused();
    await expect(page.locator(".grid article")).toHaveCount(0);
    if (width === 360)
      await page.getByRole("button", { name: "Filtros", exact: true }).click();
    await page.getByLabel("Filtrar por estado").selectOption("CANCELLED");
    await expect(
      page.getByText("No encontramos obras con estos filtros."),
    ).toBeVisible();
    await page.getByLabel("Filtrar por género").selectOption("Fantasía");
    await page
      .getByRole("button", { name: "Manhwa", exact: true })
      .press("Enter");
    mode = "failed";
    await page.getByLabel("Buscar obras").fill("eter");
    const retry = page.getByRole("button", { name: "Reintentar" });
    await expect(retry).toBeVisible();
    mode = "full";
    await retry.press("Enter");
    await expect(page.locator(".grid .title")).toHaveText(work.title);
    await page
      .getByRole("button", { name: "Lista", exact: true })
      .press("Enter");
    await expect(page.locator(".catalog-card p")).toHaveText(work.synopsis);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
    await page.getByRole("button", { name: "Cuadrícula" }).click();
    await page.getByRole("button", { name: /Ver sinopsis/ }).press("Enter");
    await expect(page.locator(".catalog-card-synopsis")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator(".catalog-card-synopsis")).toHaveCount(0);
    await expect(page.getByText("4.8")).toBeVisible();
    await expect(page.getByText("12.4k")).toBeVisible();
    await page
      .getByRole("button", { name: "Más acciones para Luna de invierno" })
      .click();
    await expect(
      page.getByRole("menu", { name: "Acciones de Luna de invierno" }),
    ).toBeVisible();
    await expect(
      page.getByRole("menuitem", { name: "Ver ficha" }),
    ).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(
      page.getByRole("menuitem", { name: /Leer Cap/ }),
    ).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(
      page.getByRole("button", { name: "Más acciones para Luna de invierno" }),
    ).toBeFocused();
    await expect(
      page.getByRole("menu", { name: "Acciones de Luna de invierno" }),
    ).toHaveCount(0);
    await expect(page.locator(".grid .chapter")).toHaveAttribute(
      "href",
      "/leer/first",
    );
    await expect(page.locator(".grid article")).toHaveCount(1);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
    await page.getByLabel("Filtrar por estado").selectOption("ONGOING");
    await page.getByRole("button", { name: "Limpiar filtros" }).click();
    await expect(page.getByLabel("Buscar obras")).toHaveValue("");
    await expect(page.getByLabel("Filtrar por estado")).toHaveValue("");
    await expect(page.getByLabel("Filtrar por género")).toHaveValue("");
    await expect(page.getByText("Todavía no hay publicaciones.")).toBeVisible();
  });
}

test("La página 5 conserva filtros, progreso y navegación del navegador", async ({
  page,
}) => {
  const ids: string[][] = [];
  await page.route("**/api/**", (r) => {
    const { pathname, searchParams: p } = new URL(r.request().url());
    if (pathname === "/api/me")
      return r.fulfill({ json: { id: "lector", roles: [] } });
    if (pathname === "/api/catalog/genres")
      return r.fulfill({ json: ["Fantasía"] });
    if (pathname === "/api/catalog/summary") {
      const page = Number(p.get("page"));
      expect(p.get("limit")).toBe("24");
      const items = Array.from({ length: page === 5 ? 14 : 24 }, (_, i) => {
        const id = String((page - 1) * 24 + i + 1);
        return {
          ...work,
          id,
          title: "Obra " + id,
          coverUrl: "/art/0.webp",
          latestChapter: { ...work.latestChapter, id: "cap" + id },
        };
      });
      return r.fulfill({ json: { items, page, total: 110 } });
    }
    if (pathname === "/api/library/state") {
      ids.push(p.get("workIds")!.split(","));
      return r.fulfill({
        json: {
          states: {
            "101": {
              collection: { status: "FOLLOWING" },
              readCount: 7,
              progress: null,
            },
          },
        },
      });
    }
    return r.fulfill({ status: 404, json: {} });
  });
  await page.goto(
    "/biblioteca?type=MANHWA&genre=Fantas%C3%ADa&status=CANCELLED&page=5&q=luna",
  );
  await page.getByRole("button", { name: "Solo esenciales" }).click();
  const saved = page.getByRole("button", {
    name: "Quitar Obra 101 de Mis manhwas",
  });
  await expect(saved).toBeVisible();
  await expect(page.locator("article").filter({ has: saved })).toContainText(
    "35 pend.",
  );
  expect(ids[0]).toEqual(Array.from({ length: 14 }, (_, i) => String(i + 97)));
  await expect(page.getByLabel("Buscar obras")).toHaveValue("luna");
  await expect(page.getByLabel("Filtrar por género")).toHaveValue("Fantasía");
  await page.getByRole("button", { name: "Anterior" }).click();
  await expect(page).toHaveURL(/page=4/);
  await expect(page.locator(".grid article")).toHaveCount(24);
  await page.goBack();
  await expect(saved).toBeVisible();
  await page.reload();
  await expect(saved).toBeVisible();
  await page.getByLabel("Ordenar obras").selectOption("title");
  await expect(page).toHaveURL(/sort=title/);
  expect(new URL(page.url()).searchParams.has("page")).toBe(false);
  await page.keyboard.press("Control+k");
  await expect(page.getByLabel("Buscar obras")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByLabel("Buscar obras")).toHaveValue("");
  await expect(page).not.toHaveURL(/[?&]q=/);
});
test("El botón de acceso envía las credenciales del formulario", async ({
  page,
}) => {
  await page.route("**/api/**", (r) => r.fulfill({ status: 401, json: {} }));
  await page.goto("/ingresar");
  await page.getByRole("button", { name: "Solo esenciales" }).click();
  await page.getByLabel("Correo electrónico").fill("prueba@example.test");
  await page.getByLabel("Contraseña", { exact: true }).fill("ClaveDePrueba123");
  const sent = page.waitForRequest("**/api/auth/sign-in/email");
  await page.locator("form button[type=submit]").click();
  expect((await sent).method()).toBe("POST");
});

test("Inicio y Últimos usan listados acotados y filtran seguidas en el servidor", async ({
  page,
}) => {
  const requests: string[] = [];
  await page.route("**/api/**", (r) => {
    const { pathname, searchParams: p } = new URL(r.request().url());
    requests.push(pathname);
    if (pathname === "/api/me")
      return r.fulfill({ json: { id: "lector", roles: [] } });
    if (pathname === "/api/library/state")
      return r.fulfill({ json: { states: {} } });
    if (pathname === "/api/library/collection") return r.fulfill({ json: [] });
    if (pathname === "/api/catalog/summary") {
      expect(p.get("limit")).toBe("6");
      const featured = p.has("featured");
      return r.fulfill({
        json: {
          items: [
            {
              ...work,
              featured,
              title: featured
                ? "Destacada"
                : p.get("sort") === "new"
                  ? "Nueva"
                  : "Terminada",
            },
          ],
        },
      });
    }
    if (pathname === "/api/catalog/stats/genres")
      return r.fulfill({ json: [{ name: "Fantasía", workCount: 2 }] });
    if (pathname === "/api/catalog/stats/trending")
      return r.fulfill({
        json: {
          items: [{ ...work, readers: p.get("period") === "month" ? 10 : 2 }],
        },
      });
    if (pathname === "/api/catalog/latest") {
      expect(p.get("limit")).toBe("24");
      return r.fulfill({
        json: {
          items: [
            {
              ...work.latestChapter,
              work: {
                ...work,
                title: p.get("scope") === "following" ? "Mi serie" : "Reciente",
              },
            },
          ],
        },
      });
    }
    return r.fulfill({ status: 404, json: {} });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Solo esenciales" }).click();
  await expect(page.locator(".hero h1")).toHaveText("Destacada");
  await expect(page.locator(".title")).toHaveText([
    "Reciente",
    "Nueva",
    "Terminada",
  ]);
  await expect(page.getByText("2 lectores")).toBeVisible();
  await page.getByRole("button", { name: "Mes", exact: true }).click();
  await expect(page.getByText("10 lectores")).toBeVisible();
  await expect(
    page
      .getByRole("region", { name: "Géneros populares" })
      .getByRole("link", { name: /Fantasía/ }),
  ).toHaveAttribute("href", "/biblioteca?genre=Fantas%C3%ADa");
  await page.goto("/ultimos");
  await page.getByRole("button", { name: "Seguidas" }).click();
  await expect(page.locator(".title")).toHaveText("Mi serie");
  expect(requests).not.toContain("/api/catalog");
});

for (const width of [360, 768, 1440]) {
  test("Carrusel y ficha a " + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 860 });
    const second = {
      ...work,
      id: "sol",
      title: "Otra historia",
      latestChapter: { ...work.latestChapter, id: "two", number: "43" },
    };
    await page.route("**/api/**", (r) => {
      const { pathname, searchParams } = new URL(r.request().url());
      if (pathname === "/api/catalog/summary")
        return r.fulfill({
          json: {
            items:
              searchParams.has("featured") ||
              searchParams.get("genre") === "Fantasía"
                ? [work, second]
                : [],
          },
        });
      if (pathname === "/api/catalog/latest")
        return r.fulfill({
          json: { items: [{ ...work.latestChapter, work }] },
        });
      if (pathname === "/api/catalog/works/sol")
        return r.fulfill({
          json: {
            ...second,
            chapters: [work.latestChapter, second.latestChapter],
          },
        });
      if (pathname === "/api/catalog/works/sol/chapters") {
        const order = searchParams.get("order") === "asc" ? "asc" : "desc";
        const q = (searchParams.get("q") ?? "").trim();
        const cursor = searchParams.get("cursor");
        const all =
          order === "asc"
            ? [work.latestChapter, second.latestChapter]
            : [second.latestChapter, work.latestChapter];
        const filtered = q ? all.filter((c) => c.number.includes(q)) : all;
        const paged =
          !q && !cursor && order === "desc"
            ? [filtered[0]]
            : cursor
              ? [filtered[1]]
              : filtered;
        const hasMore = !q && !cursor && order === "desc";
        return r.fulfill({
          json: {
            items: paged,
            nextCursor: hasMore ? "next-page" : null,
            hasMore,
          },
        });
      }
      if (pathname === "/api/catalog/works/sol/stats")
        return r.fulfill({ json: { followers: 12 } });
      if (pathname === "/api/catalog/works/sol/related")
        return r.fulfill({ json: { items: [work, second], total: 2 } });
      if (pathname === "/api/catalog/stats/genres")
        return r.fulfill({ json: [] });
      if (pathname === "/api/catalog/stats/trending")
        return r.fulfill({ json: { items: [] } });
      return r.fulfill({ status: 401, json: {} });
    });
    await page.goto("/");
    await page.getByRole("button", { name: "Solo esenciales" }).click();
    await page
      .getByRole("button", { name: "Siguiente destacado" })
      .press("ArrowRight");
    await expect(page.locator(".hero h1")).toHaveText(second.title);
    await expect(
      page.getByRole("link", { name: "Leer capítulo" }),
    ).toHaveAttribute("href", "/leer/two");
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
    await page.getByRole("link", { name: "Ver ficha" }).click();
    await expect(page.getByText("12 seguidores")).toBeVisible();
    await expect(
      page.getByRole("link", { name: /^Empezar (a leer|Cap\.)/ }),
    ).toHaveAttribute("href", "/leer/first");
    const tabs = page.getByRole("tablist", { name: "Secciones de la ficha" });
    await tabs.getByRole("tab", { name: /Similares/ }).click();
    const similar = page.getByRole("region", { name: "Obras similares" });
    await expect(
      similar.getByRole("link", { name: /Luna de invierno/ }),
    ).toHaveAttribute("href", "/obra/luna");
    await expect(
      similar.getByRole("link", { name: /Otra historia/ }),
    ).toHaveCount(0);
    const rows = page.locator(".lib-chapter-link");
    await tabs.getByRole("tab", { name: /Capítulos/ }).press("Enter");
    await expect(page).toHaveURL(/\/obra\/sol#ficha-capitulos$/);
    await expect(page.locator("#ficha-capitulos")).toBeInViewport();
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toHaveAttribute("href", "/leer/two");
    await page.getByRole("button", { name: "Cargar más capítulos" }).click();
    await expect(rows).toHaveCount(2);
    await page.getByRole("button", { name: "Más recientes" }).click();
    await expect(rows.first()).toHaveAttribute("href", "/leer/first");
    await page.getByLabel("Buscar capítulo").fill("43");
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toHaveAttribute("href", "/leer/two");
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
  });
}

test("Continuar leyendo respeta la última lectura aunque el siguiente pendiente sea diferente", async ({
  page,
}) => {
  await page.route("**/api/**", (r) => {
    const { pathname } = new URL(r.request().url());
    if (pathname === "/api/me")
      return r.fulfill({ json: { id: "lector", roles: [] } });
    if (pathname === "/api/library/collection")
      return r.fulfill({
        json: ["2026-01-01", "2026-02-02"].map((updatedAt, i) => ({
          workId: "w" + i,
          work: { ...work, title: "Obra " + i },
          nextUnreadChapter: { id: "another", number: "92" },
          progress: { updatedAt, chapterId: "resume" + i },
          chapterCount: 42,
          readCount: 2,
        })),
      });
    if (pathname === "/api/catalog/genres") return r.fulfill({ json: [] });
    return r.fulfill({ json: { items: [] } });
  });
  await page.goto("/");
  const first = page
    .getByRole("region", { name: "Continuar leyendo" })
    .locator('a[href^="/leer/"]')
    .first();
  await expect(first).toHaveAttribute("href", "/leer/resume1");
  await expect(first).toContainText("Obra 1");
  await expect(first).not.toContainText("92");
});

test("Filtros avanzados, múltiples géneros, exclusión y filtros guardados", async ({
  page,
}) => {
  const seenUrls: string[] = [];
  await page.route("**/api/**", (r) => {
    const { pathname } = new URL(r.request().url());
    if (pathname === "/api/me")
      return r.fulfill({ json: { id: "lector", roles: [] } });
    if (pathname === "/api/library/notifications")
      return r.fulfill({ json: { unread: 0, total: 0, items: [] } });
    if (pathname === "/api/library/state")
      return r.fulfill({ json: { states: {} } });
    if (pathname === "/api/catalog/genres")
      return r.fulfill({ json: ["Fantasía", "Acción", "Terror"] });
    if (pathname === "/api/catalog/summary") {
      seenUrls.push(r.request().url());
      return r.fulfill({ json: { items: [work], total: 1, page: 1 } });
    }
    return r.fulfill({ status: 404, json: {} });
  });

  await page.goto("/biblioteca");
  await page.getByRole("button", { name: "Solo esenciales" }).click();
  await page.getByRole("button", { name: /Más filtros/ }).click();
  await page.getByLabel("Filtrar por demografía").selectOption("Seinen");
  await page.getByLabel("Año de publicación").fill("2024");
  await page.getByLabel("Cantidad mínima de capítulos").selectOption("30");
  await page.getByLabel("Filtrar por lectura").selectOption("unread");
  await page.getByRole("button", { name: "Fantasía", exact: true }).click();
  await page.getByRole("button", { name: "Acción", exact: true }).click();
  await page.getByRole("button", { name: "Excluir género Terror" }).click();
  await page.getByLabel("Ordenar obras").selectOption("rating");

  await expect(page).toHaveURL(/demography=Seinen/);
  await expect(page).toHaveURL(/year=2024/);
  await expect(page).toHaveURL(/minChapters=30/);
  await expect(page).toHaveURL(/readState=unread/);
  await expect(page).toHaveURL(/excludeGenre=Terror/);
  await expect(page).toHaveURL(/sort=rating/);

  await page.getByLabel("Nombre del filtro guardado").fill("Mis top");
  await page.getByRole("button", { name: "Guardar filtro" }).click();
  await page.getByRole("button", { name: "Limpiar filtros" }).click();
  await expect(page).not.toHaveURL(/demography=Seinen/);
  await page.getByRole("button", { name: "Mis top", exact: true }).click();
  await expect(page).toHaveURL(/demography=Seinen/);
  expect(seenUrls.some((u) => u.includes("excludeGenre=Terror"))).toBe(true);
});

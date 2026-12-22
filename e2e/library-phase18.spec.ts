import { test, expect } from "@playwright/test";

const user = { id: "reader-1", name: "Lectora", roles: [] };
const sampleWork = {
  id: "luna",
  title: "Luna de invierno",
  aliases: ["Winter Moon"],
  genres: ["Fantasía"],
  status: "ONGOING",
  type: "MANHWA",
  downloadsEnabled: true,
  coverUrl: "/art/0.webp",
  synopsis: "Una noche de invierno.",
  chapterCount: 2,
  chapters: [
    {
      id: "ch1",
      number: "1",
      title: "Inicio",
      publishedAt: "2026-12-01T00:00:00Z",
    },
    {
      id: "ch2",
      number: "2",
      title: "Regreso",
      publishedAt: "2026-12-10T00:00:00Z",
    },
  ],
};

test("Notificaciones permiten marcar individual y todas con teclado", async ({
  page,
}) => {
  const notifications = [
    {
      id: "ch2",
      workTitle: "Luna de invierno",
      number: "2",
      title: "Regreso",
      publishedAt: "2026-12-10T00:00:00Z",
      read: false,
    },
    {
      id: "ch1",
      workTitle: "Luna de invierno",
      number: "1",
      title: "Inicio",
      publishedAt: "2026-12-01T00:00:00Z",
      read: false,
    },
  ];
  await page.route("**/api/**", (route) => {
    const req = route.request();
    const { pathname } = new URL(req.url());
    if (pathname === "/api/me") return route.fulfill({ json: user });
    if (pathname === "/api/library/notifications" && req.method() === "GET") {
      return route.fulfill({
        json: {
          unread: notifications.filter((n) => !n.read).length,
          total: notifications.length,
          items: notifications,
        },
      });
    }
    if (pathname === "/api/library/notifications/ch2/read") {
      notifications[0].read = true;
      return route.fulfill({ json: { read: true } });
    }
    if (pathname === "/api/library/notifications/read-all") {
      for (const n of notifications) n.read = true;
      if (notifications.length === 2)
        notifications.unshift({
          ...notifications[0],
          id: "ch3",
          number: "3",
          read: false,
        });
      return route.fulfill({ json: { readAll: true, marked: 2 } });
    }
    if (pathname === "/api/library/collection")
      return route.fulfill({ json: [] });
    if (pathname === "/api/library/history")
      return route.fulfill({
        json: { items: [], hasMore: false, nextOffset: null },
      });
    if (pathname === "/api/catalog/genres") return route.fulfill({ json: [] });
    return route.fulfill({ json: { items: [] } });
  });

  await page.goto("/");
  await page.getByRole("button", { name: "Solo esenciales" }).click();
  const bell = page.getByRole("button", { name: /Notificaciones, 2 sin leer/ });
  await expect(bell).toBeVisible();
  await bell.click();
  await expect(
    page.getByRole("dialog", { name: "Notificaciones" }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Marcar capítulo 2 como leído" })
    .click();
  await expect(
    page.getByRole("button", { name: /Notificaciones, 1 sin leer/ }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Marcar todas" }).click();
  await expect(
    page.getByRole("button", { name: "Marcar capítulo 3 como leído" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Marcar todas" }).click();
  await expect(
    page.getByRole("button", { name: "Notificaciones", exact: true }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("dialog", { name: "Notificaciones" }),
  ).toHaveCount(0);
});

test("La importación divide notas multibyte y permite reintentar tras un fallo parcial", async ({
  page,
}) => {
  const ids = new Set<string>();
  let failOnce = true;
  await page.route("**/api/**", async (route) => {
    const req = route.request();
    const { pathname } = new URL(req.url());
    if (pathname === "/api/me") return route.fulfill({ json: user });
    if (pathname === "/api/library/import") {
      expect(req.postDataBuffer()!.length).toBeLessThan(100 * 1024);
      if (ids.size && failOnce) {
        failOnce = false;
        return route.fulfill({ status: 503, json: { message: "Reintenta" } });
      }
      const { collection, favorites } = req.postDataJSON();
      for (const entry of collection) ids.add(entry.workId);
      return route.fulfill({
        json: {
          importedCollection: collection.length,
          importedFavorites: favorites.length,
          omittedCollection: 0,
          omittedFavorites: 0,
        },
      });
    }
    if (["/api/library/collection", "/api/library/lists"].includes(pathname))
      return route.fulfill({ json: [] });
    return route.fulfill({ json: { items: [], total: 0, unread: 0 } });
  });
  await page.goto("/mi-biblioteca");
  await page.getByRole("button", { name: "Solo esenciales" }).click();
  const collection = Array.from({ length: 501 }, (_, i) => ({
    workId: "w-" + i,
    status: "READING",
    note: "本".repeat(400),
  }));
  const file = {
    name: "biblioteca.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({
        collection,
        favorites: collection.map((row) => row.workId),
      }),
    ),
  };
  const input = page.getByLabel("Importar biblioteca JSON");
  await input.setInputFiles(file);
  await expect(page.getByText(/Importación parcial/)).toBeVisible();
  await input.setInputFiles(file);
  await expect(
    page.getByText(/Importadas 501 obras y 501 favoritos/),
  ).toBeVisible();
  expect(ids.size).toBe(501);
});

for (const width of [360, 768, 1440]) {
  test(`Organizador de obra y listas personales a ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    let favorite = false;
    let readThrough = false;
    let rating: number | null = null;
    const lists: { id: string; name: string; works: string[] }[] = [
      { id: "l1", name: "Favoritas de invierno", works: [] },
    ];
    await page.route("**/api/**", async (route) => {
      const req = route.request();
      const { pathname } = new URL(req.url());
      if (pathname === "/api/me") return route.fulfill({ json: user });
      if (pathname === "/api/library/notifications")
        return route.fulfill({ json: { unread: 0, total: 0, items: [] } });
      if (pathname === "/api/catalog/works/luna")
        return route.fulfill({
          json: { ...sampleWork, chapters: sampleWork.chapters.slice(0, 1) },
        });
      if (pathname === "/api/catalog/works/luna/chapters")
        return route.fulfill({
          json: {
            items: sampleWork.chapters,
            nextCursor: null,
            hasMore: false,
          },
        });
      if (pathname === "/api/catalog/works/luna/stats")
        return route.fulfill({
          json: {
            followers: 3,
            publishedChapters: 2,
            ratingAverage: rating,
            ratingCount: rating ? 1 : 0,
          },
        });
      if (pathname === "/api/catalog/summary")
        return route.fulfill({ json: { items: [] } });
      if (pathname === "/api/library/works/luna")
        return route.fulfill({
          json: {
            collection: null,
            progress: {
              chapterId: "ch1",
              pageId: "p1",
              position: "0.5",
              version: 1,
              updatedAt: "2026-12-10T00:00:00Z",
            },
            savedChapter: { id: "ch1", number: "1" },
            nextUnreadChapter: readThrough ? null : { id: "ch2", number: "2" },
            readChapterIds: readThrough ? ["ch1", "ch2"] : ["ch1"],
          },
        });
      if (pathname === "/api/library/read-up-to/ch2") {
        readThrough = true;
        return route.fulfill({
          json: { workId: "luna", chapterIds: ["ch1", "ch2"], markedCount: 2 },
        });
      }
      if (pathname === "/api/library/organizer")
        return route.fulfill({
          json: {
            favorite,
            rating,
            lists: lists.map((l) => ({
              id: l.id,
              name: l.name,
              included: l.works.includes("luna"),
            })),
          },
        });
      if (pathname === "/api/library/ratings/luna") {
        if (req.method() === "PUT") {
          const body = req.postDataJSON() as { score: number };
          rating = body.score;
        } else if (req.method() === "DELETE") {
          rating = null;
        }
        return route.fulfill({ json: { workId: "luna", score: rating } });
      }
      if (pathname === "/api/library/favorites/luna") {
        favorite = req.method() === "PUT";
        return route.fulfill({ json: { favorite } });
      }
      if (pathname === "/api/library/favorites") {
        const items = favorite
          ? [
              {
                id: "luna",
                title: sampleWork.title,
                coverUrl: sampleWork.coverUrl,
                type: sampleWork.type,
              },
            ]
          : [];
        return route.fulfill({ json: { items, total: items.length } });
      }
      if (pathname === "/api/library/lists" && req.method() === "GET")
        return route.fulfill({
          json: lists.map((l) => ({
            id: l.id,
            name: l.name,
            count: l.works.length,
          })),
        });
      if (pathname === "/api/library/lists" && req.method() === "POST") {
        const body = req.postDataJSON() as { name: string };
        const created = {
          id: `l${lists.length + 1}`,
          name: body.name,
          works: [],
        };
        lists.push(created);
        return route.fulfill({
          json: { id: created.id, name: created.name, count: 0 },
        });
      }
      const listMatch = pathname.match(/^\/api\/library\/lists\/([^/]+)$/);
      if (listMatch && req.method() === "PATCH") {
        const body = req.postDataJSON() as { name: string };
        const found = lists.find((l) => l.id === listMatch[1]);
        if (found) found.name = body.name;
        return route.fulfill({ json: { id: listMatch[1], name: body.name } });
      }
      if (listMatch && req.method() === "DELETE") {
        const idx = lists.findIndex((l) => l.id === listMatch[1]);
        if (idx >= 0) lists.splice(idx, 1);
        return route.fulfill({ json: { removed: true } });
      }
      const listWorksMatch = pathname.match(
        /^\/api\/library\/lists\/([^/]+)\/works$/,
      );
      if (listWorksMatch) {
        const found = lists.find((l) => l.id === listWorksMatch[1]);
        const items =
          found && found.works.includes("luna")
            ? [
                {
                  id: "luna",
                  title: sampleWork.title,
                  coverUrl: sampleWork.coverUrl,
                  type: sampleWork.type,
                },
              ]
            : [];
        return route.fulfill({ json: { items, total: items.length } });
      }
      const listWorkMatch = pathname.match(
        /^\/api\/library\/lists\/([^/]+)\/works\/([^/]+)$/,
      );
      if (listWorkMatch) {
        const found = lists.find((l) => l.id === listWorkMatch[1]);
        if (found) {
          if (req.method() === "PUT" && !found.works.includes(listWorkMatch[2]))
            found.works.push(listWorkMatch[2]);
          if (req.method() === "DELETE")
            found.works = found.works.filter((id) => id !== listWorkMatch[2]);
        }
        return route.fulfill({ json: { included: req.method() === "PUT" } });
      }
      if (pathname === "/api/library/collection")
        return route.fulfill({ json: [] });
      if (pathname === "/api/library/history")
        return route.fulfill({
          json: { items: [], hasMore: false, nextOffset: null },
        });
      return route.fulfill({ status: 404, json: {} });
    });

    await page.goto("/obra/luna");
    await page.getByRole("button", { name: "Solo esenciales" }).click();
    await expect(
      page.getByRole("link", { name: "Continuar Cap. 2" }),
    ).toHaveAttribute("href", "/leer/ch2");
    await page.getByRole("button", { name: "Añadir a favoritos" }).click();
    await expect(
      page.getByRole("button", { name: "En favoritos" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Valorar con 4 estrellas" }).click();
    await expect(page.getByText("Tu valoración (4/5)")).toBeVisible();
    await expect(page.getByText("4.0 (1)")).toBeVisible();
    await page.getByRole("button", { name: "Quitar valoración" }).click();
    await expect(page.getByText("4.0 (1)")).toHaveCount(0);
    await page.getByLabel("Favoritas de invierno").check();
    await page.getByText("Títulos alternativos (1)").click();
    await expect(page.getByText("Winter Moon")).toBeVisible();
    await expect(
      page.getByRole("navigation", { name: "Secciones de la ficha" }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Compartir obra" }),
    ).toBeVisible();
    await expect(page.getByText("Última lectura")).toBeVisible();
    await page
      .getByRole("button", { name: "Marcar hasta el capítulo 2 como leído" })
      .click();
    await expect(page.getByText("2 de 2 leídos")).toBeVisible();
    await page.getByRole("button", { name: "Seleccionar visibles" }).click();
    await expect(
      page.getByRole("button", { name: "Descargar 2 ZIP" }),
    ).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);

    await page.goto("/mi-biblioteca");
    await expect(
      page
        .getByRole("region", { name: "Favoritos" })
        .getByText("Luna de invierno"),
    ).toBeVisible();
    await expect(
      page
        .getByRole("region", { name: "Listas personales" })
        .getByText("Luna de invierno"),
    ).toBeVisible();
    await page.getByLabel("Nombre de la lista").fill("Releer");
    await page.getByRole("button", { name: "Crear lista" }).click();
    await expect(
      page.getByRole("button", { name: "Releer (0)" }),
    ).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
  });
}

test("Mi biblioteca ordena por capítulos faltantes, muestra progreso dual, notas y edición múltiple", async ({
  page,
}) => {
  const entries = [
    {
      workId: "w-done",
      status: "FOLLOWING",
      note: null as string | null,
      updatedAt: "2026-12-22T00:00:00Z",
      chapterCount: 10,
      readCount: 10,
      nextUnreadChapter: null,
      work: {
        id: "w-done",
        title: "Al día",
        type: "MANHWA",
        status: "ONGOING",
        cover: null,
        coverUrl: "/art/0.webp",
        latestChapter: {
          id: "c10",
          number: "10",
          title: null,
          publishedAt: "2026-12-20T00:00:00Z",
        },
      },
      progress: null,
    },
    {
      workId: "w-mid",
      status: "READING",
      note: null as string | null,
      updatedAt: "2026-12-21T00:00:00Z",
      chapterCount: 10,
      readCount: 5,
      nextUnreadChapter: { id: "c6", number: "6", title: null },
      work: {
        id: "w-mid",
        title: "A medias",
        type: "MANHWA",
        status: "ONGOING",
        cover: null,
        coverUrl: "/art/0.webp",
        latestChapter: {
          id: "c10",
          number: "10",
          title: null,
          publishedAt: "2026-12-20T00:00:00Z",
        },
      },
      progress: {
        chapterId: "c6",
        pageId: "p1",
        position: "0.45",
        version: 1,
        updatedAt: "2026-12-21T00:00:00Z",
      },
    },
    {
      workId: "w-new",
      status: "PENDING",
      note: null as string | null,
      updatedAt: "2026-12-19T00:00:00Z",
      chapterCount: 10,
      readCount: 1,
      nextUnreadChapter: { id: "c2", number: "2", title: null },
      work: {
        id: "w-new",
        title: "Recién empezada",
        type: "MANGA",
        status: "ONGOING",
        cover: null,
        coverUrl: "/art/0.webp",
        latestChapter: {
          id: "c10",
          number: "10",
          title: null,
          publishedAt: "2026-12-20T00:00:00Z",
        },
      },
      progress: null,
    },
  ];

  await page.route("**/api/**", async (route) => {
    const req = route.request();
    const { pathname } = new URL(req.url());
    if (pathname === "/api/me") return route.fulfill({ json: user });
    if (pathname === "/api/library/notifications")
      return route.fulfill({ json: { unread: 0, total: 0, items: [] } });
    if (pathname === "/api/library/collection")
      return route.fulfill({ json: entries });
    if (pathname === "/api/library/collection/batch") {
      const body = req.postDataJSON() as { workIds: string[]; status: string };
      for (const e of entries) {
        if (body.workIds.includes(e.workId)) e.status = body.status;
      }
      return route.fulfill({ json: { updatedCount: body.workIds.length } });
    }
    if (pathname.startsWith("/api/library/collection/")) {
      const id = pathname.split("/").pop()!;
      const body = req.postDataJSON() as { status: string; note?: string };
      const found = entries.find((e) => e.workId === id);
      if (found) {
        found.status = body.status;
        if (body.note !== undefined) found.note = body.note;
      }
      return route.fulfill({
        json: {
          workId: id,
          status: body.status,
          note: body.note ?? null,
          updatedAt: new Date().toISOString(),
        },
      });
    }
    if (pathname === "/api/library/favorites")
      return route.fulfill({ json: { items: [], total: 0 } });
    if (pathname === "/api/library/lists") return route.fulfill({ json: [] });
    if (pathname === "/api/library/history")
      return route.fulfill({
        json: { items: [], hasMore: false, nextOffset: null },
      });
    return route.fulfill({ status: 404, json: {} });
  });

  await page.goto("/mi-biblioteca");
  await page.getByRole("button", { name: "Solo esenciales" }).click();
  await expect(
    page.getByRole("region", { name: "Estadísticas personales" }),
  ).toBeVisible();
  await expect(page.locator(".lib-collection-title")).toHaveText([
    "Recién empezada",
    "A medias",
    "Al día",
  ]);
  await expect(page.getByText("Posición en capítulo actual")).toBeVisible();
  await expect(page.getByText("45%")).toBeVisible();

  await page.getByLabel("Seleccionar Recién empezada").check();
  await page.getByLabel("Estado para edición múltiple").selectOption("READING");
  await page.getByRole("button", { name: "Aplicar (1)" }).click();
  await expect(page.getByLabel("Estado de Recién empezada")).toHaveValue(
    "READING",
  );

  await page.getByText("Añadir nota privada").first().click();
  await page
    .getByLabel("Nota privada de Recién empezada")
    .fill("Leer el fin de semana");
  await page.getByRole("button", { name: "Guardar nota" }).first().click();
  await expect(page.getByText("Ver nota privada")).toBeVisible();
});

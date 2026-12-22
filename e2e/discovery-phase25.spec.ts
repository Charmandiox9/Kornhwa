import { test, expect, type Page } from "@playwright/test";

const user = { id: "reader-1", name: "Lectora", roles: [] };
const viewports = [360, 768, 1440] as const;

const recommendationPool = [
  {
    id: "rec-1",
    title: "Crónica de ceniza",
    type: "MANHWA",
    status: "ONGOING",
    coverUrl: "/art/0.webp",
    cover: "/art/0.webp",
    genres: ["Fantasía", "Acción"],
    chapterCount: 12,
    followers: 420,
    ratingAverage: 4.8,
    ratingCount: 30,
    matchedGenres: ["Fantasía", "Acción"],
    reason: "Por tu interés en Fantasía y Acción",
    latestChapter: {
      id: "rec-1-ch-12",
      number: "12",
      title: "Ceniza viva",
      publishedAt: "2026-12-20T00:00:00Z",
    },
  },
  {
    id: "rec-2",
    title: "Espada del alba",
    type: "MANGA",
    status: "COMPLETED",
    coverUrl: "/art/1.webp",
    cover: "/art/1.webp",
    genres: ["Acción"],
    chapterCount: 24,
    followers: 280,
    ratingAverage: 4.5,
    ratingCount: 18,
    matchedGenres: ["Acción"],
    reason: "Similar a tus lecturas de Acción",
    latestChapter: {
      id: "rec-2-ch-24",
      number: "24",
      title: "Final",
      publishedAt: "2026-12-19T00:00:00Z",
    },
  },
];

const sampleWork = {
  id: "work-1",
  title: "Luna de invierno",
  aliases: ["Winter Moon"],
  genres: ["Fantasía", "Aventura"],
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

async function dismissCookieBanner(page: Page) {
  const essentials = page.getByRole("button", { name: "Solo esenciales" });
  if (await essentials.isVisible().catch(() => false)) {
    await essentials.click();
  }
}

async function assertNoHorizontalOverflow(page: Page, widths = viewports) {
  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 });
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    );
    expect(overflow, `Overflow horizontal detectado en ${width}px`).toBe(true);
  }
}

test("Recomendaciones permiten filtrar, ocultar con persistencia, restablecer y reintentar", async ({
  page,
}) => {
  const seenRequests: string[] = [];
  let shouldFailOnce = true;

  await page.route("**/api/**", (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const { pathname, searchParams } = url;

    if (pathname === "/api/me") return route.fulfill({ json: user });
    if (pathname === "/api/library/collection")
      return route.fulfill({ json: [] });
    if (pathname === "/api/library/notifications") {
      return route.fulfill({ json: { unread: 0, total: 0, items: [] } });
    }
    if (pathname === "/api/library/history") {
      return route.fulfill({
        json: { items: [], hasMore: false, nextOffset: null },
      });
    }
    if (pathname === "/api/catalog/genres") return route.fulfill({ json: [] });
    if (pathname === "/api/catalog/stats/genres") {
      return route.fulfill({ json: [{ name: "Fantasía", workCount: 5 }] });
    }
    if (pathname === "/api/catalog/stats/trending") {
      return route.fulfill({ json: { period: "week", items: [] } });
    }
    if (pathname === "/api/library/recommendations") {
      seenRequests.push(url.search);
      if (shouldFailOnce) {
        shouldFailOnce = false;
        return route.fulfill({
          status: 500,
          json: { error: "Error temporal" },
        });
      }
      const type = searchParams.get("type");
      const exclude = (searchParams.get("excludeIds") ?? "")
        .split(",")
        .filter(Boolean);
      const filtered = recommendationPool.filter(
        (item) => (!type || item.type === type) && !exclude.includes(item.id),
      );
      return route.fulfill({
        json: {
          basedOnGenres: ["Fantasía", "Acción"],
          basedOnTypes: ["MANHWA"],
          items: filtered,
        },
      });
    }
    return route.fulfill({ json: { items: [] } });
  });

  await page.goto("/");
  await dismissCookieBanner(page);

  const section = page.getByRole("region", { name: "Recomendado para ti" });
  await expect(section.getByRole("alert")).toBeVisible();
  await section
    .getByRole("button", { name: "Reintentar recomendaciones" })
    .click();

  await expect(section.getByText("Crónica de ceniza")).toBeVisible();
  await expect(
    section.getByText("Por tu interés en Fantasía y Acción"),
  ).toBeVisible();
  await expect(section.getByText("Espada del alba")).toBeVisible();

  await assertNoHorizontalOverflow(page);

  // Filtrar por formato Manhwa
  await section.getByRole("button", { name: "Manhwa", exact: true }).click();
  await expect(section.getByText("Crónica de ceniza")).toBeVisible();
  await expect(section.getByText("Espada del alba")).toHaveCount(0);
  expect(seenRequests.some((q) => q.includes("type=MANHWA"))).toBe(true);

  // Volver a Todos y ocultar una recomendación
  await section.getByRole("button", { name: "Todos", exact: true }).click();
  await expect(section.getByText("Espada del alba")).toBeVisible();
  await section
    .getByRole("button", { name: "Ocultar Crónica de ceniza" })
    .click();
  await expect(section.getByText("Crónica de ceniza")).toHaveCount(0);
  await expect(
    section.getByRole("button", { name: "Restablecer ocultas (1)" }),
  ).toBeVisible();

  // Persistencia tras recargar
  await page.reload();
  await dismissCookieBanner(page);
  await expect(section.getByText("Crónica de ceniza")).toHaveCount(0);
  await expect(
    section.getByRole("button", { name: "Restablecer ocultas (1)" }),
  ).toBeVisible();
  expect(seenRequests.some((q) => q.includes("excludeIds=rec-1"))).toBe(true);

  // Restablecer ocultas
  await section
    .getByRole("button", { name: "Restablecer ocultas (1)" })
    .click();
  await expect(section.getByText("Crónica de ceniza")).toBeVisible();
});

test("Tendencias filtran por periodo y formato y muestran accesos rápidos de descubrimiento", async ({
  page,
}) => {
  const trendingQueries: string[] = [];

  await page.route("**/api/**", (route) => {
    const url = new URL(route.request().url());
    const { pathname, searchParams } = url;

    if (pathname === "/api/me") return route.fulfill({ status: 401, json: {} });
    if (pathname === "/api/catalog/latest") {
      const sample = recommendationPool[0];
      return route.fulfill({
        json: {
          items: [
            {
              ...sample.latestChapter,
              work: {
                id: sample.id,
                title: sample.title,
                synopsis: sample.synopsis,
                type: sample.type,
                status: sample.status,
                demography: sample.demography,
                featured: sample.featured,
                cover: sample.cover,
                coverUrl: sample.coverUrl,
                chapterCount: sample.chapterCount,
              },
            },
          ],
          hasMore: false,
          nextCursor: null,
        },
      });
    }
    if (pathname === "/api/catalog/genres") return route.fulfill({ json: [] });
    if (pathname === "/api/catalog/stats/genres") {
      return route.fulfill({ json: [{ name: "Fantasía", workCount: 12 }] });
    }
    if (pathname === "/api/catalog/stats/trending") {
      trendingQueries.push(url.search);
      const period = searchParams.get("period") ?? "week";
      const type = searchParams.get("type");
      const items =
        period === "day" && type === "MANGA"
          ? [
              {
                id: "trend-manga-1",
                title: "Tormenta diaria",
                type: "MANGA",
                coverUrl: "/art/2.webp",
                cover: "/art/2.webp",
                readers: 95,
              },
            ]
          : [
              {
                id: "trend-week-1",
                title: "Lectura semanal",
                type: "MANHWA",
                coverUrl: "/art/0.webp",
                cover: "/art/0.webp",
                readers: 140,
              },
            ];
      return route.fulfill({ json: { period, items } });
    }
    return route.fulfill({ json: { items: [] } });
  });

  await page.goto("/");
  await dismissCookieBanner(page);

  const trending = page.getByRole("region", { name: "Tendencias" });
  await expect(trending.getByText("Lectura semanal")).toBeVisible();

  await trending.getByRole("button", { name: "24 h", exact: true }).click();
  await trending.getByRole("button", { name: "Manga", exact: true }).click();

  await expect(trending.getByText("Tormenta diaria")).toBeVisible();
  expect(
    trendingQueries.some(
      (q) => q.includes("period=day") && q.includes("type=MANGA"),
    ),
  ).toBe(true);

  const genres = page.getByRole("region", { name: "Géneros populares" });
  await expect(
    genres.getByRole("link", { name: "Mejor valoradas" }),
  ).toHaveAttribute("href", "/biblioteca?sort=rating");
  await expect(
    genres.getByRole("link", { name: "Más populares" }),
  ).toHaveAttribute("href", "/biblioteca?sort=popular");
  await expect(
    genres.getByRole("link", { name: "Terminadas" }),
  ).toHaveAttribute("href", "/biblioteca?status=COMPLETED");

  await assertNoHorizontalOverflow(page);
});

test("Ficha de obra muestra obras similares con géneros compartidos y valoración", async ({
  page,
}) => {
  let relatedUrl = "";

  await page.route("**/api/**", (route) => {
    const url = new URL(route.request().url());
    const { pathname } = url;

    if (pathname === "/api/me") return route.fulfill({ status: 401, json: {} });
    if (pathname === "/api/catalog/works/work-1") {
      return route.fulfill({ json: sampleWork });
    }
    if (pathname === "/api/catalog/works/work-1/related") {
      relatedUrl = `${pathname}${url.search}`;
      return route.fulfill({
        json: {
          total: 2,
          items: [
            {
              id: "rel-1",
              title: "Horizonte boreal",
              type: "MANHWA",
              coverUrl: "/art/3.webp",
              cover: "/art/3.webp",
              status: "ONGOING",
              chapterCount: 18,
              followers: 310,
              ratingAverage: 4.6,
              ratingCount: 22,
              sharedGenres: ["Fantasía", "Aventura"],
            },
          ],
        },
      });
    }
    return route.fulfill({ json: { items: [] } });
  });

  await page.goto("/obra/work-1");
  await dismissCookieBanner(page);

  const related = page.getByRole("region", { name: "Obras similares" });
  await expect(related.getByText("Horizonte boreal")).toBeVisible();
  await expect(related.getByText("4.6")).toBeVisible();
  await expect(related.getByText("Fantasía", { exact: true })).toBeVisible();
  await expect(related.getByText("Aventura", { exact: true })).toBeVisible();
  expect(relatedUrl).toBe("/api/catalog/works/work-1/related?limit=4");

  await assertNoHorizontalOverflow(page);
});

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
            { ...work, featured, title: featured ? "Destacada" : "Terminada" },
          ],
        },
      });
    }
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
  await expect(page.locator(".title")).toHaveText(["Reciente", "Terminada"]);
  await page.goto("/ultimos");
  await page.getByRole("button", { name: "Seguidas" }).click();
  await expect(page.locator(".title")).toHaveText("Mi serie");
  expect(requests).not.toContain("/api/catalog");
});

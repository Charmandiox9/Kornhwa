import { test, expect } from "@playwright/test";
const work = {
  id: "luna",
  title: "Luna de invierno",
  aliases: ["Éter"],
  genres: ["Fantasía"],
  status: "CANCELLED",
  type: "MANHWA",
  coverUrl: "/media/demo/0.webp",
  synopsis: "Una noche de invierno.",
  chapters: [{ id: "first", number: 1, publishedAt: "2026-01-01T00:00:00Z" }],
};
for (const width of [360, 768, 1440]) {
  test("Catálogo, filtros y recuperación a " + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    let mode = "empty";
    await page.route("**/api/catalog/genres", (r) =>
      r.fulfill({ json: ["Fantasía"] }),
    );
    await page.route(/\/api\/catalog(?:\?.*)?$/, (r) => {
      const params = new URL(r.request().url()).searchParams;
      if (mode === "failed") return r.fulfill({ status: 503, json: {} });
      const match =
        params.get("status") === "CANCELLED" &&
        params.get("type") === "MANHWA" &&
        params.get("genre") === "Fantasía" &&
        params.get("q") === "eter";
      return r.fulfill({ json: mode === "full" && match ? [work] : [] });
    });
    await page.goto("/#biblioteca");
    await expect(page.getByText("Todavía no hay publicaciones.")).toBeVisible();
    await expect(page.locator(".grid article")).toHaveCount(0);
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
      "#publicado/first",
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

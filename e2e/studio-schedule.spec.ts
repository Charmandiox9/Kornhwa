import { test, expect } from "@playwright/test";

for (const width of [360, 768, 1440]) {
  test(`Programación visual en el Estudio a ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    let scheduledAt: string | null = null;
    let scheduledTimezone: string | null = null;
    let version = 2;

    const getWork = () => ({
      id: "w1",
      title: "Luna de invierno",
      synopsis: "Prueba de programación.",
      author: "Autor",
      type: "MANHWA",
      status: "ONGOING",
      downloadsEnabled: false,
      genres: ["Fantasía"],
      chapters: [
        {
          id: "ch1",
          number: "1",
          title: "Inicio",
          status: "DRAFT",
          currentRevisionId: null,
          revisionId: "rev1",
          revisionStatus: "READY",
          version,
          scheduledAt,
          scheduledTimezone,
          pages: [1, 2, 3].map((position) => ({
            id: `p${position}`,
            position,
            originalName: `00${position}.webp`,
          })),
          job: null,
        },
      ],
    });

    await page.route("**/api/**", async (route) => {
      const req = route.request();
      const { pathname } = new URL(req.url());
      if (pathname === "/api/me")
        return route.fulfill({
          json: { id: "pub1", name: "Editor", roles: ["PUBLISHER"] },
        });
      if (pathname === "/api/library/notifications")
        return route.fulfill({ json: { unread: 0, total: 0, items: [] } });
      if (pathname === "/api/studio/works")
        return route.fulfill({ json: [getWork()] });
      if (pathname === "/api/studio/chapters/ch1/schedule") {
        if (req.method() === "POST") {
          const body = req.postDataJSON() as {
            scheduledAt: string;
            timezone: string;
          };
          scheduledAt = body.scheduledAt;
          scheduledTimezone = body.timezone;
          version += 1;
          return route.fulfill({
            json: {
              revisionId: "rev1",
              scheduledAt,
              timezone: scheduledTimezone,
            },
          });
        }
        if (req.method() === "DELETE") {
          scheduledAt = null;
          scheduledTimezone = null;
          version += 1;
          return route.fulfill({
            json: { revisionId: "rev1", scheduledAt: null },
          });
        }
      }
      if (pathname === "/api/studio/chapters/ch1/revisions")
        return route.fulfill({ json: [] });
      if (pathname.startsWith("/api/studio/pages/"))
        return route.fulfill({ status: 404 });
      return route.fulfill({ json: {} });
    });

    await page.goto("/estudio");
    await page.getByRole("button", { name: "Solo esenciales" }).click();
    await expect(
      page.getByRole("navigation", { name: "Secciones del Estudio" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Estadísticas" }).click();
    await expect(
      page.getByRole("region", { name: "Estadísticas editoriales" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Obras", exact: true }).click();
    await page.getByRole("button", { name: "Gestionar capítulos" }).click();
    await page.getByRole("button", { name: "Gestionar" }).click();

    const panel = page.getByRole("region", {
      name: "Programación de publicación",
    });
    await expect(panel).toBeVisible();
    await panel
      .getByLabel("Fecha y hora (tu zona horaria)")
      .fill("2027-06-15T18:30");
    await panel.getByRole("button", { name: "Programar", exact: true }).click();
    await expect(panel.getByText(/Programado:/)).toBeVisible();
    await page.getByRole("button", { name: "Publicar", exact: true }).click();
    await expect(
      page.getByRole("list", { name: "Validación previa de publicación" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Revisar" }).click();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);

    await panel.getByRole("button", { name: "Cancelar" }).click();
    await expect(panel.getByText("Programación cancelada.")).toBeVisible();
    await expect(panel.getByText(/Programado:/)).toHaveCount(0);
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true });
    await button("Seleccionar página 1").press("Space");
    await button("Seleccionar página 2").press("Space");
    await button("Bajar bloque").press("Enter");
    await expect(button("Ampliar página 1 (003.webp)")).toBeVisible();
    await expect(button("Ampliar página 2 (001.webp)")).toBeVisible();
    await button("Deshacer").press("Enter");
    await expect(button("Ampliar página 1 (001.webp)")).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
  });
}

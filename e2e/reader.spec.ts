import { test, expect, type Page } from "@playwright/test";
const pages = Array.from({ length: 6 }, (_, i) => ({
  id: "img" + i,
  stableId: "stable" + i,
  width: 720,
  height: 1800,
}));
const saved = {
  pageId: "stable1",
  chapterId: "uno",
  pageOffset: "0.37",
  position: "0.2",
  version: 7,
  updatedAt: "2026-12-22T00:00:00Z",
};
async function mock(page: Page, preferences = true) {
  const state = {
    writes: [] as (typeof saved)[],
    progress: null as typeof saved | null,
    reads: 0,
    conflict: false,
    images: [] as string[],
    badImage: false,
  };
  await page.addInitScript(
    (allow) =>
      localStorage.setItem(
        "kornhwa:cookie-consent:v1",
        JSON.stringify({ essential: true, preferences: allow }),
      ),
    preferences,
  );
  await page.route("**/media/pages/*", (route) => {
    const id = route.request().url().split("/").pop()!;
    state.images.push(id);
    if (id === "img0" && state.badImage) {
      state.badImage = false;
      return route.fulfill({ status: 503, body: "" });
    }
    return route.fulfill({
      contentType: "image/svg+xml",
      body:
        '<svg xmlns="http://www.w3.org/2000/svg" width="720" height="1800"><rect width="100%" height="100%" fill="#35224b"/><text y="120" x="40" font-size="60" fill="white">' +
        id +
        "</text></svg>",
    });
  });
  await page.route("**/api/**", (route) => {
    const req = route.request(),
      url = new URL(req.url()),
      path = url.pathname;
    const reply = (json: unknown, status = 200) =>
      route.fulfill({ json, status });
    if (path === "/api/me") return reply({ id: "reader", roles: [] });
    if (path.startsWith("/api/catalog/chapters/"))
      return reply({
        id: "uno",
        work: {
          id: path.endsWith("otra") ? "w2" : "w1",
          title: "La luna de cristal",
        },
        number: "12",
        prevChapterId: "prev",
        nextChapterId: "next",
        pages,
      });
    if (path.endsWith("/chapters")) {
      const next = url.searchParams.get("cursor");
      return reply({
        items: next
          ? [{ id: "prev", number: "11" }]
          : [{ id: "uno", number: "12" }],
        nextCursor: next ? null : "abc",
      });
    }
    if (path.startsWith("/api/library/works/"))
      return reply({
        readChapterIds: [],
        progress: state.progress,
        collection: null,
      });
    if (path.startsWith("/api/library/read/")) {
      state.reads++;
      return reply({ read: req.method() === "POST" });
    }
    if (path.startsWith("/api/library/progress/")) {
      const point = req.postDataJSON();
      state.writes.push(point);
      if (state.conflict)
        return reply({ message: "Conflicto", current: saved }, 409);
      state.progress = { ...point, version: point.version + 1 };
      return reply(state.progress);
    }
    return reply({}, 404);
  });
  return state;
}
for (const width of [360, 768, 1440]) {
  test("Lector, controles y dirección a " + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 820 });
    await mock(page);
    await page.goto("/leer/uno");
    await expect(page.locator(".reader-image")).toHaveCount(6);
    await page.getByRole("button", { name: "Por páginas" }).click();
    const slider = page.getByLabel("Ir a página");
    await page.keyboard.press("ArrowRight");
    await expect(slider).toHaveValue("2");
    await page.getByRole("button", { name: "Ajustes de lectura" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await dialog.getByLabel(/Dirección/).selectOption("rtl");
    await dialog
      .getByRole("checkbox", { name: /Mostrar doble página/ })
      .check();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(page.locator(".reader-image")).toHaveCount(
      width >= 800 ? 2 : 1,
    );
    await page.keyboard.press("ArrowLeft");
    await expect(slider).toHaveValue(width >= 800 ? "4" : "3");
    await page.getByRole("button", { name: "Elegir capítulo" }).click();
    await dialog.getByRole("button", { name: "Siguiente" }).click();
    await expect(dialog.getByRole("link", { name: "Cap. 11" })).toHaveAttribute(
      "href",
      "/leer/prev",
    );
    await dialog.getByRole("button", { name: "Cerrar" }).click();
    await page.getByRole("button", { name: "Continuo" }).click();
    await expect(page.locator(".reader-image")).toHaveCount(6);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
  });
}
test("Retoma y vuelve a guardar otra posición en la misma imagen sin adelantar el leído", async ({
  page,
}) => {
  const state = await mock(page);
  state.progress = saved;
  await page.goto("/leer/uno");
  await expect(page.getByText("Retomaste en página 2")).toBeVisible();
  const offset = () =>
    page.locator("[data-page-index='1']").evaluate((el) => {
      const box = el.getBoundingClientRect();
      return (innerHeight * 0.35 - box.top) / box.height;
    });
  await expect.poll(offset).toBeCloseTo(0.37, 2);
  await page.evaluate(() => window.scrollBy(0, 270));
  await expect.poll(() => state.writes.length).toBe(1);
  expect(state.writes[0].pageId).toBe("stable1");
  expect(Number(state.writes[0].pageOffset)).toBeCloseTo(await offset(), 3);
  expect(state.writes[0].version).toBe(7);
  await page.reload();
  await expect.poll(offset).toBeCloseTo(Number(state.writes[0].pageOffset), 2);
  await page
    .locator("[data-page-index='5']")
    .evaluate((el) => el.scrollIntoView());
  await page.waitForTimeout(650);
  expect(state.reads).toBe(0);
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await expect.poll(() => state.reads).toBe(1);
});
test("Un conflicto pausa el guardado hasta elegir la lectura remota", async ({
  page,
}) => {
  const state = await mock(page);
  state.conflict = true;
  await page.goto("/leer/uno");
  await page.getByRole("button", { name: "Por páginas" }).click();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByText(/otro dispositivo/)).toBeVisible();
  await page.keyboard.press("ArrowRight");
  expect(state.writes.length).toBe(1);
  await page.getByRole("button", { name: "Ir a página 2" }).click();
  await expect(page.getByLabel("Ir a página")).toHaveValue("2");
  state.conflict = false;
  await page.keyboard.press("ArrowRight");
  await expect.poll(() => state.writes.length).toBe(2);
  expect(state.writes[1].version).toBe(7);
});
test("Preferencias por obra y vuelta a la configuración global", async ({
  page,
}) => {
  await mock(page);
  await page.goto("/leer/uno");
  const settings = page.getByRole("button", { name: "Ajustes de lectura" });
  await settings.click();
  await page.getByLabel("Ajustes propios de esta obra").check();
  await page.getByLabel("Fondo").selectOption("light");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Por páginas" }).click();
  await page.goto("/leer/otra");
  await expect(page.locator(".reader-image")).toHaveCount(6);
  await page.goto("/leer/uno");
  await expect(page.locator(".reader-image")).toHaveCount(1);
  await settings.click();
  await expect(page.getByLabel("Fondo")).toHaveValue("light");
  await page.getByLabel("Ajustes propios de esta obra").uncheck();
  await expect(page.getByLabel("Fondo")).toHaveValue("dark");
});
test("Reintento individual y preferencias sin consentimiento", async ({
  page,
}) => {
  const state = await mock(page, false);
  state.badImage = true;
  await page.goto("/leer/uno");
  await page.getByRole("button", { name: "Reintentar página 1" }).click();
  await expect(page.getByAltText("Página 1", { exact: true })).toBeVisible();
  expect(state.images.filter((id) => id === "img0")).toHaveLength(2);
  await page.getByRole("button", { name: "Por páginas" }).click();
  expect(
    await page.evaluate(() => localStorage.getItem("kornhwa:reader-prefs:v1")),
  ).toBeNull();
});
test.describe("Gestos", () => {
  test.use({ hasTouch: true, viewport: { width: 360, height: 800 } });
  test("Toques, barrido y desplazamiento vertical", async ({ page }) => {
    await mock(page);
    await page.goto("/leer/uno");
    await page.getByRole("button", { name: "Por páginas" }).tap();
    const slider = page.getByLabel("Ir a página");
    await page.touchscreen.tap(312, 280);
    await expect(slider).toHaveValue("2");
    const client = await page.context().newCDPSession(page);
    async function swipe(x: number, y: number) {
      await client.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [{ x: 270, y: 410 }],
      });
      await client.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [{ x, y }],
      });
      await client.send("Input.dispatchTouchEvent", {
        type: "touchEnd",
        touchPoints: [],
      });
    }
    await swipe(100, 410);
    await expect(slider).toHaveValue("3");
    await swipe(266, 220);
    await expect(slider).toHaveValue("3");
  });
});

test("El ahorro de datos evita la precarga de las páginas siguientes", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "connection", {
      value: { saveData: true },
    });
    localStorage.setItem(
      "kornhwa:reader-prefs:v1",
      JSON.stringify({ paged: true }),
    );
  });
  const state = await mock(page);
  await page.goto("/leer/uno");
  await expect(page.locator(".reader-image")).toHaveCount(1);
  await page
    .locator(".reader-image img")
    .evaluate((el: HTMLImageElement) => el.decode());
  expect(state.images).toEqual(["img0"]);
});
test("El control de página permite saltar y la última página larga requiere llegar al final", async ({
  page,
}) => {
  const state = await mock(page);
  await page.goto("/leer/uno");
  await page.getByRole("button", { name: "Por páginas" }).click();
  await page.getByLabel("Ir a página").press("End");
  await expect(page.getByAltText("Página 6")).toBeVisible();
  expect(state.reads).toBe(0);
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await expect.poll(() => state.reads).toBe(1);
});
test("Arrastrar la barra guarda únicamente el destino", async ({ page }) => {
  const state = await mock(page);
  await page.goto("/leer/uno");
  const slider = page.getByLabel("Ir a página");
  const box = (await slider.boundingBox())!;
  await page.mouse.move(box.x + 6, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.8, box.y + box.height / 2, {
    steps: 15,
  });
  expect(state.writes.length).toBe(0);
  await page.mouse.up();
  await expect.poll(() => state.writes.length).toBe(1);
  expect(state.writes[0].pageId).toBe("stable4");
});
test("Conserva el anclaje al girar el dispositivo", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  const state = await mock(page);
  state.progress = saved;
  await page.goto("/leer/uno");
  await expect(page.getByText("Retomaste en página 2")).toBeVisible();
  await page.setViewportSize({ width: 800, height: 360 });
  await expect
    .poll(() =>
      page.locator("[data-page-index='1']").evaluate((el) => {
        const box = el.getBoundingClientRect();
        return (innerHeight * 0.35 - box.top) / box.height;
      }),
    )
    .toBeCloseTo(0.37, 2);
});

test("Al elegir Guardar aquí se usa la versión remota y el punto actual", async ({
  page,
}) => {
  const state = await mock(page);
  state.conflict = true;
  await page.goto("/leer/uno");
  await page.getByRole("button", { name: "Por páginas" }).click();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByText(/otro dispositivo/)).toBeVisible();
  await page.keyboard.press("ArrowRight");
  state.conflict = false;
  await page.getByRole("button", { name: "Guardar aquí" }).click();
  await expect.poll(() => state.writes.length).toBe(2);
  expect(state.writes[1]).toMatchObject({ version: 7, pageId: "stable2" });
  await expect(page.getByText(/otro dispositivo/)).toHaveCount(0);
});

test("Un fallo al cargar la biblioteca no sobrescribe el progreso", async ({
  page,
}) => {
  const state = await mock(page);
  state.progress = saved;
  await page.route(
    "**/api/library/works/w1",
    (route) => route.fulfill({ status: 503, json: {} }),
    { times: 1 },
  );
  await page.goto("/leer/uno");
  await expect(
    page.getByRole("alert").filter({ hasText: "Guardado en pausa" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Por páginas" }).click();
  await page.keyboard.press("ArrowRight");
  expect(state.writes).toHaveLength(0);
  await page.getByRole("button", { name: "Reintentar", exact: true }).click();
  await expect(page.getByText("Retomaste en página 2")).toBeVisible();
  await expect(page.getByLabel("Ir a página")).toHaveValue("2");
});

test("Modo nocturno, brillo y vista previa en barra de progreso", async ({
  page,
}) => {
  await mock(page);
  await page.goto("/leer/uno");
  await page.getByRole("button", { name: "Ajustes de lectura" }).click();
  const dialog = page.getByRole("dialog");
  await dialog
    .getByRole("checkbox", { name: /Modo de lectura nocturna/ })
    .check();
  await dialog.getByLabel("Brillo de página").fill("75");
  await page.keyboard.press("Escape");
  await expect(page.locator(".reader")).toHaveAttribute("data-night", "true");
  const filter = await page
    .locator(".reader")
    .evaluate((el) => getComputedStyle(el).getPropertyValue("--reader-filter"));
  expect(filter).toContain("brightness(0.75)");
  expect(filter).toContain("sepia(0.18)");

  const slider = page.getByLabel("Ir a página");
  const box = (await slider.boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height / 2);
  await page.mouse.down();
  await expect(page.locator(".reader-seek-preview img")).toBeVisible();
  await page.mouse.up();
  await expect(page.locator(".reader-seek-preview")).toHaveCount(0);
});

for (const width of [1440, 360]) {
  test(
    "Selector de 3 modos: continuo, por páginas (deslizar) y manga doble página a " +
      width,
    async ({ page }) => {
      await page.setViewportSize({ width, height: 820 });
      await mock(page);
      await page.goto("/leer/uno");
      await expect(page.locator(".reader-image")).toHaveCount(6);

      const mangaBtn = page.getByRole("button", { name: "Manga (2 págs.)" });
      await mangaBtn.click();
      await expect(mangaBtn).toHaveAttribute("aria-pressed", "true");
      await expect(page.locator(".reader-image")).toHaveCount(
        width >= 800 ? 2 : 1,
      );

      const pagedBtn = page.getByRole("button", { name: "Por páginas" });
      await pagedBtn.click();
      await expect(pagedBtn).toHaveAttribute("aria-pressed", "true");
      await expect(page.locator(".reader-image")).toHaveCount(1);

      const slider = page.getByLabel("Ir a página");
      await page.keyboard.press("ArrowRight");
      await expect(slider).toHaveValue("2");
      if (width >= 800) {
        await page.getByRole("button", { name: "Página siguiente" }).click();
        await expect(slider).toHaveValue("3");
        await page.getByRole("button", { name: "Página anterior" }).click();
        await expect(slider).toHaveValue("2");
      } else {
        await page
          .getByRole("button", { name: "Siguiente", exact: true })
          .click();
        await expect(slider).toHaveValue("3");
        await page
          .getByRole("button", { name: "Anterior", exact: true })
          .click();
        await expect(slider).toHaveValue("2");
      }

      const continuousBtn = page.getByRole("button", { name: "Continuo" });
      await continuousBtn.click();
      await expect(continuousBtn).toHaveAttribute("aria-pressed", "true");
      await expect(page.locator(".reader-image")).toHaveCount(6);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
    },
  );
}

test("Cada tipo de obra usa su modo por defecto y guarda la preferencia por obra", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 820 });
  await mock(page);
  await page.route("**/api/catalog/chapters/**", (route) => {
    const id = route.request().url().split("/").pop()!;
    const meta: Record<string, { workId: string; type: string }> = {
      "manga-1": { workId: "wm1", type: "MANGA" },
      "manga-2": { workId: "wm2", type: "MANGA" },
      "comic-1": { workId: "wc1", type: "COMIC" },
      "manhwa-1": { workId: "wh1", type: "MANHWA" },
    };
    const entry = meta[id] ?? { workId: "w1", type: "MANHWA" };
    return route.fulfill({
      json: {
        id,
        work: { id: entry.workId, title: "Obra " + id, type: entry.type },
        number: "1",
        prevChapterId: null,
        nextChapterId: null,
        pages,
      },
    });
  });

  await page.goto("/leer/manga-1");
  await expect(
    page.getByRole("button", { name: "Manga (2 págs.)" }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".reader-image")).toHaveCount(2);
  await page.getByRole("button", { name: "Ajustes de lectura" }).click();
  await expect(page.getByLabel("Dirección")).toHaveValue("rtl");
  await page.keyboard.press("Escape");

  await page.goto("/leer/comic-1");
  await expect(
    page.getByRole("button", { name: "Por páginas" }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".reader-image")).toHaveCount(1);

  await page.goto("/leer/manhwa-1");
  await expect(page.getByRole("button", { name: "Continuo" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.locator(".reader-image")).toHaveCount(6);

  await page.goto("/leer/manga-1");
  await page.getByRole("button", { name: "Continuo" }).click();
  await expect(page.getByRole("button", { name: "Continuo" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.reload();
  await expect(page.getByRole("button", { name: "Continuo" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.locator(".reader-image")).toHaveCount(6);

  await page.goto("/leer/manga-2");
  await expect(
    page.getByRole("button", { name: "Manga (2 págs.)" }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".reader-image")).toHaveCount(2);
});

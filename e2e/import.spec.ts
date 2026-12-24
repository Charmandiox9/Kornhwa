import { test, expect, type Locator, type Page } from "@playwright/test";

function sileoToast(page: Page, title: string): Locator {
  return page
    .locator("[data-sileo-toast]")
    .filter({ has: page.locator("[data-sileo-title]", { hasText: title }) });
}

async function dismissSileoToast(page: Page, toast: Locator) {
  await expect(toast).toBeVisible();
  await toast.hover();
  const box = await toast.boundingBox();
  if (!box) throw new Error("No se pudo obtener la caja del toast de Sileo.");
  const x = box.x + box.width / 2;
  const y = box.y + 14;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + 90, { steps: 6 });
  await page.mouse.up();
  await expect(toast).toHaveCount(0, { timeout: 5000 });
}

const coverPng = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  "base64",
);

const importedWork = {
  id: "work-new",
  title: "Obra Importada",
  synopsis: "Sinopsis importada.",
  author: "Autor de prueba",
  artist: null,
  demography: "Seinen",
  category: null,
  contentRating: "Adulto +18",
  releaseYear: null,
  aliases: ["Obra de Prueba"],
  coverUrl: null,
  type: "MANHWA",
  status: "DRAFT",
  source: "manhwaweb",
  sourceId: "obra_1",
  downloadsEnabled: false,
  genres: ["Acción"],
  chapters: [
    {
      id: "ch-1",
      number: "1",
      title: null,
      coverUrl: null,
      status: "PROCESSING",
      currentRevisionId: null,
      revisionId: "rev-1",
      revisionStatus: "PROCESSING",
      version: 0,
      pages: [],
      job: { id: "job-1", status: "QUEUED", errorCode: null, progress: null },
    },
    {
      id: "ch-2",
      number: "2",
      title: null,
      coverUrl: null,
      status: "PROCESSING",
      currentRevisionId: null,
      revisionId: "rev-2",
      revisionStatus: "PROCESSING",
      version: 0,
      pages: [],
      job: { id: "job-2", status: "QUEUED", errorCode: null, progress: null },
    },
  ],
};

const mangadexSourceId = "11111111-1111-1111-1111-111111111111";

const manhwawebSource = {
  source: "manhwaweb",
  sourceLabel: "ManhwaWeb",
  sourceId: "obra_1",
  title: "Obra de Prueba",
  alternativeTitle: "Test Work",
  alternativeTitles: ["Test Work"],
  url: "https://manhwaweb.com/manhwa/obra_1",
  coverUrl: "/api/studio/imports/manhwaweb/image?url=cover",
  type: "MANHWA",
  statusLabel: "En emisión",
  chapterCount: 4,
  author: null,
  year: null,
  description: null,
  alreadyImported: false,
  existingWorkId: null,
};

const mangadexSource = {
  source: "mangadex",
  sourceLabel: "MangaDex",
  sourceId: mangadexSourceId,
  title: "Obra de Prueba",
  alternativeTitle: "Test Work",
  alternativeTitles: ["Test Work"],
  url: `https://mangadex.org/title/${mangadexSourceId}`,
  coverUrl: null,
  type: "MANHWA",
  statusLabel: "En emisión",
  chapterCount: 12,
  author: "Autor de prueba",
  year: 2021,
  description: "Sinopsis de MangaDex para la obra agrupada.",
  alreadyImported: false,
  existingWorkId: null,
};

const searchGroup = {
  key: "obra de prueba",
  title: "Obra de Prueba",
  alternativeTitles: ["Test Work"],
  coverUrl: "/api/studio/imports/manhwaweb/image?url=cover",
  sources: [manhwawebSource, mangadexSource],
};

const searchResponse = {
  query: "Obra",
  page: 0,
  groups: [searchGroup],
  hasMore: false,
  sources: [
    {
      source: "manhwaweb",
      sourceLabel: "ManhwaWeb",
      count: 1,
      hasMore: false,
      error: null,
    },
    {
      source: "mangadex",
      sourceLabel: "MangaDex",
      count: 1,
      hasMore: false,
      error: null,
    },
    {
      source: "komiwa",
      sourceLabel: "Komiwa",
      count: 0,
      hasMore: false,
      error: "Komiwa no está disponible en este momento.",
    },
    {
      source: "somostmo",
      sourceLabel: "SomosTMO",
      count: 0,
      hasMore: false,
      error: null,
    },
  ],
};

const emptySearchResponse = {
  query: "zzz",
  page: 0,
  groups: [],
  hasMore: false,
  sources: [],
};

const preview = {
  source: "manhwaweb",
  sourceLabel: "ManhwaWeb",
  sourceId: "obra_1",
  url: "https://manhwaweb.com/manhwa/obra_1",
  title: "Obra de Prueba",
  alternativeTitle: "Test Work",
  synopsis: "Una sinopsis de prueba para la importación.",
  author: "Autor de prueba",
  artist: "Artista de prueba",
  type: "MANHWA",
  demography: "Seinen",
  contentRating: "Adulto +18",
  statusLabel: "En emisión",
  releaseYear: null,
  language: "es",
  genres: ["Acción", "Fantasía"],
  aliases: ["Test Work"],
  coverUrl: "/api/studio/imports/manhwaweb/image?url=cover",
  chapters: [
    {
      number: "1",
      title: null,
      chapterRef: "obra_1-1_01",
      uploadedAt: null,
      versions: 1,
    },
    {
      number: "2",
      title: null,
      chapterRef: "obra_1-2_01",
      uploadedAt: null,
      versions: 1,
    },
    {
      number: "3",
      title: null,
      chapterRef: "obra_1-3_01",
      uploadedAt: null,
      versions: 1,
    },
    {
      number: "4",
      title: null,
      chapterRef: "obra_1-4_01",
      uploadedAt: null,
      versions: 1,
    },
  ],
  unavailableChapterCount: 1,
  alreadyImported: false,
  existingWorkId: null,
};

const fullReport = {
  checked: 3,
  matched: 2,
  upToDate: 1,
  chaptersQueued: 2,
  updated: [
    {
      workId: "work-new",
      title: "Obra Importada",
      sourceId: "obra_1",
      source: "manhwaweb",
      matchedBy: "source",
      addedChapters: ["3", "4"],
    },
  ],
  skipped: [
    {
      workId: "manual-2",
      title: "Obra Manual",
      reason: "No se encontró una obra con el mismo título en ManhwaWeb.",
    },
  ],
  errors: [
    {
      workId: "manual-3",
      title: "Obra con Error",
      reason: "ManhwaWeb no respondió. Inténtalo de nuevo.",
    },
  ],
};

const upToDateReport = {
  checked: 1,
  matched: 1,
  upToDate: 1,
  chaptersQueued: 0,
  updated: [],
  skipped: [],
  errors: [],
};

type RefreshItem = typeof fullReport | typeof upToDateReport | "fail";

type MockState = {
  imported: boolean;
  failSearchOnce: boolean;
  failImportOnce: boolean;
  chapterCoverUrl: string | null;
  refreshReports: RefreshItem[];
  lastImportBody: unknown;
};

async function installMocks(page: Page, state: MockState) {
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    const method = request.method();

    if (path === "/api/me" && method === "GET") {
      return route.fulfill({
        json: {
          id: "user-1",
          name: "Editora de prueba",
          email: "editora@example.test",
          roles: ["PUBLISHER"],
        },
      });
    }
    if (path === "/api/studio/works" && method === "GET") {
      const works = state.imported
        ? [
            {
              ...importedWork,
              chapters: importedWork.chapters.map((chapter) => ({
                ...chapter,
                coverUrl: state.chapterCoverUrl,
              })),
            },
          ]
        : [];
      return route.fulfill({ json: works });
    }
    if (path === "/api/studio/chapters/ch-1/cover") {
      if (method === "POST") {
        state.chapterCoverUrl = "/api/media/chapters/ch-1/cover";
        return route.fulfill({
          status: 201,
          json: { id: "ch-1", coverUrl: state.chapterCoverUrl },
        });
      }
      if (method === "DELETE") {
        state.chapterCoverUrl = null;
        return route.fulfill({ json: { id: "ch-1", coverUrl: null } });
      }
    }
    if (path === "/api/media/chapters/ch-1/cover" && method === "GET") {
      if (!state.chapterCoverUrl) {
        return route.fulfill({ status: 404, json: {} });
      }
      return route.fulfill({
        status: 200,
        contentType: "image/png",
        body: coverPng,
      });
    }
    if (path === "/api/studio/imports/search" && method === "GET") {
      const q = url.searchParams.get("q") ?? "";
      if (q === "zzz") {
        return route.fulfill({ json: emptySearchResponse });
      }
      if (q === "Obra" && state.failSearchOnce) {
        state.failSearchOnce = false;
        return route.fulfill({
          status: 503,
          json: {
            message:
              "Ninguna fuente está disponible en este momento. Inténtalo de nuevo.",
          },
        });
      }
      return route.fulfill({ json: { ...searchResponse, query: q } });
    }
    if (
      path === "/api/studio/imports/manhwaweb/works/obra_1" &&
      method === "GET"
    ) {
      return route.fulfill({ json: preview });
    }
    if (
      path === `/api/studio/imports/mangadex/works/${mangadexSourceId}` &&
      method === "GET"
    ) {
      return route.fulfill({
        json: {
          ...preview,
          source: "mangadex",
          sourceLabel: "MangaDex",
          sourceId: mangadexSourceId,
          url: `https://mangadex.org/title/${mangadexSourceId}`,
        },
      });
    }
    if (path === "/api/studio/imports/manhwaweb/image" && method === "GET") {
      return route.fulfill({
        status: 200,
        contentType: "image/png",
        body: coverPng,
      });
    }
    if (path === "/api/studio/imports/refresh" && method === "POST") {
      const next = state.refreshReports.shift() ?? upToDateReport;
      if (next === "fail") {
        return route.fulfill({
          status: 503,
          json: { message: "No se pudo conectar con ManhwaWeb." },
        });
      }
      return route.fulfill({ json: next });
    }
    if (path === "/api/studio/imports/manhwaweb" && method === "POST") {
      state.lastImportBody = request.postDataJSON();
      if (state.failImportOnce) {
        state.failImportOnce = false;
        return route.fulfill({
          status: 409,
          json: { message: "Esta obra ya fue importada en el estudio." },
        });
      }
      state.imported = true;
      return route.fulfill({
        status: 201,
        json: {
          workId: "work-new",
          title: "Obra Importada",
          chaptersQueued: 2,
          chapterNumbers: ["1", "2"],
          coverImported: true,
          warnings: [],
        },
      });
    }
    return route.fulfill({ status: 404, json: { message: "No mockeado" } });
  });
}

for (const width of [360, 768, 1440]) {
  test(`Importar y actualizar obras desde fuentes a ${width}px`, async ({
    page,
  }) => {
    const state: MockState = {
      imported: false,
      failSearchOnce: true,
      failImportOnce: true,
      chapterCoverUrl: null,
      refreshReports: ["fail", fullReport, upToDateReport],
      lastImportBody: null,
    };
    await installMocks(page, state);
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/estudio");
    const cookieButton = page.getByRole("button", { name: "Solo esenciales" });
    if (await cookieButton.isVisible().catch(() => false)) {
      await cookieButton.click();
    }

    await expect(
      page.getByRole("heading", { name: "Publicaciones" }),
    ).toBeVisible();
    for (const name of ["Actualizar obras", "Importar", "Nueva obra"]) {
      await expect(
        page.getByRole("button", { name, exact: true }).first(),
      ).toBeVisible();
    }
    await expect(
      page.getByRole("button", {
        name: "Importar desde fuentes",
        exact: true,
      }),
    ).toBeVisible();

    // Abrir modal, foco inicial y cierre con Escape.
    await page.getByRole("button", { name: "Importar", exact: true }).click();
    const firstDialog = page.getByRole("dialog", {
      name: "Importar desde fuentes",
    });
    await expect(firstDialog).toBeVisible();
    await expect(
      firstDialog.getByLabel("Buscar obra en las fuentes"),
    ).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(firstDialog).toBeHidden();

    // Búsqueda: validación, vacío, error y reintento.
    await page.getByRole("button", { name: "Importar", exact: true }).click();
    const dialog = page.getByRole("dialog", {
      name: "Importar desde fuentes",
    });
    await dialog.getByRole("button", { name: "Buscar", exact: true }).click();
    await expect(
      dialog.getByText("Escribe un título para buscar en las fuentes."),
    ).toBeVisible();

    const searchInput = dialog.getByLabel("Buscar obra en las fuentes");
    await searchInput.fill("zzz");
    await searchInput.press("Enter");
    await expect(
      dialog.getByText("Sin resultados en las fuentes", { exact: true }),
    ).toBeVisible();

    await searchInput.fill("Obra");
    await dialog.getByRole("button", { name: "Buscar", exact: true }).click();
    await expect(dialog.getByRole("alert")).toContainText(
      "Ninguna fuente está disponible",
    );
    const searchErrorToast = sileoToast(
      page,
      "No se pudo buscar en las fuentes",
    );
    await expect(searchErrorToast).toBeVisible();
    await expect(searchErrorToast).toContainText(
      "Ninguna fuente está disponible en este momento.",
    );
    await dismissSileoToast(page, searchErrorToast);
    await dialog.getByRole("button", { name: "Reintentar" }).click();
    await expect(
      dialog.getByRole("button", { name: "Ver fuentes" }),
    ).toBeVisible();
    await expect(
      dialog.getByText(
        "No se pudo consultar Komiwa: Komiwa no está disponible en este momento.",
      ),
    ).toBeVisible();

    // Desplegable agrupado: muestra cada fuente con URL, estado, capítulos e info.
    await dialog.getByRole("button", { name: "Ver fuentes" }).click();
    await expect(
      dialog.getByRole("link", {
        name: "https://manhwaweb.com/manhwa/obra_1",
      }),
    ).toBeVisible();
    await expect(
      dialog.getByRole("link", {
        name: `https://mangadex.org/title/${mangadexSourceId}`,
      }),
    ).toBeVisible();
    await expect(dialog.getByText("12 capítulos")).toBeVisible();
    await expect(dialog.getByText("2021")).toBeVisible();
    await expect(
      dialog.getByText("Sinopsis de MangaDex para la obra agrupada."),
    ).toBeVisible();
    await expect(
      dialog.getByRole("button", { name: "Importar desde MangaDex" }),
    ).toBeVisible();

    // Elegir una fuente y configurar capítulos.
    await dialog
      .getByRole("button", { name: "Importar desde ManhwaWeb" })
      .click();
    const config = page.getByRole("dialog", {
      name: "Configurar importación",
    });
    await expect(config).toBeVisible();
    await expect(config.getByRole("checkbox")).toHaveCount(4);
    for (const checkbox of await config.getByRole("checkbox").all()) {
      await expect(checkbox).toBeChecked();
    }
    await config.getByRole("button", { name: "Quitar todos" }).click();
    await expect(
      config.getByRole("button", { name: "Importar 0 capítulos" }),
    ).toBeDisabled();
    await config.getByRole("checkbox", { name: /Cap\. 1\b/ }).check();
    await config.getByRole("checkbox", { name: /Cap\. 2\b/ }).check();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);

    // Primer intento fallido: error inline + toast, sin cerrar el modal.
    await config.getByRole("button", { name: "Importar 2 capítulos" }).click();
    await expect(config.getByRole("alert")).toContainText(
      "Esta obra ya fue importada en el estudio.",
    );
    const importErrorToast = sileoToast(page, "No se pudo importar la obra");
    await expect(importErrorToast).toBeVisible();
    await expect(importErrorToast).toContainText(
      "Esta obra ya fue importada en el estudio.",
    );
    await dismissSileoToast(page, importErrorToast);
    await expect(config).toBeVisible();

    // Reintento correcto.
    await config.getByRole("button", { name: "Importar 2 capítulos" }).click();
    await expect(config).toBeHidden();
    expect(state.lastImportBody).toEqual({
      sourceId: "obra_1",
      chapterNumbers: ["1", "2"],
    });
    const importToast = sileoToast(page, "Obra importada");
    await expect(importToast).toBeVisible();
    await expect(importToast).toContainText(
      "«Obra Importada»: 2 capítulos en cola de procesamiento.",
    );
    await dismissSileoToast(page, importToast);
    await expect(
      page.getByRole("heading", { name: "Obra Importada" }),
    ).toBeVisible();
    await expect(
      page.locator(".pub-chapter-name").filter({ hasText: /^Cap\. 1$/ }),
    ).toBeVisible();
    await expect(
      page.locator(".pub-chapter-name").filter({ hasText: /^Cap\. 2$/ }),
    ).toBeVisible();

    // Portada opcional del capítulo: subir, mostrar propia y quitar con fallback.
    await page
      .locator(".pub-chapter")
      .filter({
        has: page.locator(".pub-chapter-name", { hasText: /^Cap\. 1$/ }),
      })
      .click();
    await expect(
      page.getByText("Portada del capítulo", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText("Sin portada propia: se usa la portada de la obra.", {
        exact: false,
      }),
    ).toBeVisible();
    await page
      .locator('input[aria-label="Seleccionar portada del capítulo"]')
      .setInputFiles({
        name: "portada-capitulo.png",
        mimeType: "image/png",
        buffer: coverPng,
      });
    await expect(
      page.getByText("Este capítulo tiene su propia portada.", {
        exact: false,
      }),
    ).toBeVisible();
    await expect(
      page.getByAltText("Portada del capítulo 1", { exact: true }),
    ).toHaveAttribute("src", /\/api\/media\/chapters\/ch-1\/cover/);
    const chapterCoverToast = sileoToast(
      page,
      "Portada del capítulo actualizada",
    );
    await expect(chapterCoverToast).toBeVisible();
    await dismissSileoToast(page, chapterCoverToast);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    await page.getByRole("button", { name: "Quitar portada" }).click();
    await expect(
      page.getByText("Sin portada propia: se usa la portada de la obra.", {
        exact: false,
      }),
    ).toBeVisible();
    const removeCoverToast = sileoToast(page, "Portada del capítulo eliminada");
    await expect(removeCoverToast).toBeVisible();
    await dismissSileoToast(page, removeCoverToast);

    // Actualizar obras: fallo, recuperación y reporte detallado.
    await page
      .getByRole("button", { name: "Actualizar obras", exact: true })
      .click();
    const updateErrorToast = sileoToast(
      page,
      "No se pudieron actualizar las obras",
    );
    await expect(updateErrorToast).toBeVisible();
    await expect(updateErrorToast).toContainText(
      "No se pudo conectar con ManhwaWeb.",
    );
    await expect(
      page.getByRole("dialog", { name: "Resultado de la actualización" }),
    ).toBeHidden();
    await dismissSileoToast(page, updateErrorToast);

    await page
      .getByRole("button", { name: "Actualizar obras", exact: true })
      .click();
    const report = page.getByRole("dialog", {
      name: "Resultado de la actualización",
    });
    await expect(report).toBeVisible();
    const refreshToast = sileoToast(page, "Obras actualizadas");
    await expect(refreshToast).toBeVisible();
    await expect(refreshToast).toContainText(
      "1 obra actualizada · 2 capítulos nuevos en cola.",
    );
    await dismissSileoToast(page, refreshToast);
    await expect(
      report.getByText("Se revisaron 3 obras: 1 actualizada y 1 al día."),
    ).toBeVisible();
    await expect(
      report.getByText("2 capítulos nuevos en cola de procesamiento.", {
        exact: true,
      }),
    ).toBeVisible();
    await expect(report.getByText("Obra Importada")).toBeVisible();
    await expect(report.getByText("Cap. 3", { exact: true })).toBeVisible();
    await expect(report.getByText("Cap. 4", { exact: true })).toBeVisible();
    await expect(report.getByText("Obra Manual")).toBeVisible();
    await expect(
      report.getByText(
        "No se encontró una obra con el mismo título en ManhwaWeb.",
      ),
    ).toBeVisible();
    await expect(report.getByText("Obra con Error")).toBeVisible();
    await expect(
      report.getByText("ManhwaWeb no respondió. Inténtalo de nuevo."),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    await page.keyboard.press("Escape");
    await expect(report).toBeHidden();

    // Actualizar obras: todo al día.
    await page
      .getByRole("button", { name: "Actualizar obras", exact: true })
      .click();
    const upToDate = page.getByRole("dialog", {
      name: "Resultado de la actualización",
    });
    await expect(upToDate).toBeVisible();
    await expect(
      upToDate.getByText(
        "Todo está al día: no se encontraron capítulos nuevos en tus fuentes para tus obras.",
      ),
    ).toBeVisible();
    const upToDateToast = sileoToast(page, "Todo al día");
    await expect(upToDateToast).toBeVisible();
    await expect(upToDateToast).toContainText(
      "Se revisaron 1 obra y no hay capítulos nuevos.",
    );
    await dismissSileoToast(page, upToDateToast);
    await upToDate.getByRole("button", { name: "Cerrar", exact: true }).click();
    await expect(upToDate).toBeHidden();
    await expect(
      page.getByRole("button", { name: "Actualizar obras", exact: true }),
    ).toBeEnabled();
  });
}

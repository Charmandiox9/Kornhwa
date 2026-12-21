import { test, expect, type Page } from "@playwright/test";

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
  downloadsEnabled: false,
  genres: ["Acción"],
  chapters: [
    {
      id: "ch-1",
      number: "1",
      title: null,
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

const searchItem = {
  sourceId: "obra_1",
  title: "Obra de Prueba",
  alternativeTitle: "Test Work",
  coverUrl: "/api/studio/imports/manhwaweb/image?url=cover",
  type: "MANHWA",
  statusLabel: "En emisión",
  chapterCount: 4,
  alreadyImported: false,
  existingWorkId: null,
};

const preview = {
  sourceId: "obra_1",
  title: "Obra de Prueba",
  alternativeTitle: "Test Work",
  synopsis: "Una sinopsis de prueba para la importación.",
  author: "Autor de prueba",
  artist: "Artista de prueba",
  type: "MANHWA",
  demography: "Seinen",
  contentRating: "Adulto +18",
  statusLabel: "En emisión",
  genres: ["Acción", "Fantasía"],
  aliases: ["Test Work"],
  coverUrl: "/api/studio/imports/manhwaweb/image?url=cover",
  chapters: [
    { number: "1", title: null, versions: 1 },
    { number: "2", title: null, versions: 1 },
    { number: "3", title: null, versions: 1 },
    { number: "4", title: null, versions: 1 },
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
      return route.fulfill({ json: state.imported ? [importedWork] : [] });
    }
    if (path === "/api/studio/imports/manhwaweb/search" && method === "GET") {
      const q = url.searchParams.get("q") ?? "";
      if (q === "zzz") {
        return route.fulfill({ json: { items: [], page: 0, hasMore: false } });
      }
      if (q === "Obra" && state.failSearchOnce) {
        state.failSearchOnce = false;
        return route.fulfill({
          status: 503,
          json: {
            message:
              "ManhwaWeb no está disponible en este momento. Inténtalo de nuevo.",
          },
        });
      }
      return route.fulfill({
        json: { items: [searchItem], page: 0, hasMore: false },
      });
    }
    if (
      path === "/api/studio/imports/manhwaweb/works/obra_1" &&
      method === "GET"
    ) {
      return route.fulfill({ json: preview });
    }
    if (path === "/api/studio/imports/manhwaweb/image" && method === "GET") {
      return route.fulfill({
        status: 200,
        contentType: "image/png",
        body: coverPng,
      });
    }
    if (path === "/api/studio/imports/manhwaweb/refresh" && method === "POST") {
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
  test(`Importar y actualizar obras desde ManhwaWeb a ${width}px`, async ({
    page,
  }) => {
    const state: MockState = {
      imported: false,
      failSearchOnce: true,
      failImportOnce: true,
      refreshReports: ["fail", fullReport, upToDateReport],
      lastImportBody: null,
    };
    await installMocks(page, state);
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/estudio");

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
        name: "Importar desde ManhwaWeb",
        exact: true,
      }),
    ).toBeVisible();

    // Abrir modal, foco inicial y cierre con Escape.
    await page.getByRole("button", { name: "Importar", exact: true }).click();
    const firstDialog = page.getByRole("dialog", {
      name: "Importar desde ManhwaWeb",
    });
    await expect(firstDialog).toBeVisible();
    await expect(
      firstDialog.getByLabel("Buscar obra en ManhwaWeb"),
    ).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(firstDialog).toBeHidden();

    // Búsqueda: validación, vacío, error y reintento.
    await page.getByRole("button", { name: "Importar", exact: true }).click();
    const dialog = page.getByRole("dialog", {
      name: "Importar desde ManhwaWeb",
    });
    await dialog.getByRole("button", { name: "Buscar", exact: true }).click();
    await expect(
      dialog.getByText("Escribe un título para buscar en ManhwaWeb."),
    ).toBeVisible();

    const searchInput = dialog.getByLabel("Buscar obra en ManhwaWeb");
    await searchInput.fill("zzz");
    await searchInput.press("Enter");
    await expect(dialog.getByText("Sin resultados en ManhwaWeb")).toBeVisible();

    await searchInput.fill("Obra");
    await dialog.getByRole("button", { name: "Buscar", exact: true }).click();
    await expect(dialog.getByRole("alert")).toContainText(
      "ManhwaWeb no está disponible",
    );
    const searchErrorToast = page
      .locator(".pub-toast")
      .filter({ hasText: "No se pudo buscar en ManhwaWeb" });
    await expect(searchErrorToast).toBeVisible();
    await searchErrorToast
      .getByRole("button", { name: /Cerrar notificación/ })
      .click();
    await expect(searchErrorToast).toBeHidden();
    await dialog.getByRole("button", { name: "Reintentar" }).click();
    await expect(
      dialog.getByRole("button", { name: "Seleccionar" }),
    ).toBeVisible();

    // Seleccionar obra y configurar capítulos.
    await dialog.getByRole("button", { name: "Seleccionar" }).click();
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
    const importErrorToast = page
      .locator(".pub-toast")
      .filter({ hasText: "No se pudo importar la obra" });
    await expect(importErrorToast).toBeVisible();
    await expect(importErrorToast).toContainText(
      "Esta obra ya fue importada en el estudio.",
    );
    await importErrorToast
      .getByRole("button", { name: /Cerrar notificación/ })
      .click();
    await expect(importErrorToast).toBeHidden();
    await expect(config).toBeVisible();

    // Reintento correcto.
    await config.getByRole("button", { name: "Importar 2 capítulos" }).click();
    await expect(config).toBeHidden();
    expect(state.lastImportBody).toEqual({
      sourceId: "obra_1",
      chapterNumbers: ["1", "2"],
    });
    await expect(
      page.getByText(
        "Obra «Obra Importada» importada: 2 capítulos en cola de procesamiento.",
      ),
    ).toBeVisible();
    const importToast = page
      .locator(".pub-toast")
      .filter({ hasText: "Obra importada" });
    await expect(importToast).toBeVisible();
    await expect(importToast).toContainText(
      "«Obra Importada»: 2 capítulos en cola de procesamiento.",
    );
    await importToast
      .getByRole("button", { name: /Cerrar notificación/ })
      .click();
    await expect(importToast).toBeHidden();
    await expect(
      page.getByRole("heading", { name: "Obra Importada" }),
    ).toBeVisible();
    await expect(
      page.locator(".pub-chapter-name").filter({ hasText: /^Cap\. 1$/ }),
    ).toBeVisible();
    await expect(
      page.locator(".pub-chapter-name").filter({ hasText: /^Cap\. 2$/ }),
    ).toBeVisible();

    // Actualizar obras: fallo, recuperación y reporte detallado.
    await page
      .getByRole("button", { name: "Actualizar obras", exact: true })
      .click();
    const updateErrorToast = page
      .locator(".pub-toast")
      .filter({ hasText: "No se pudieron actualizar las obras" });
    await expect(updateErrorToast).toBeVisible();
    await expect(updateErrorToast).toContainText(
      "No se pudo conectar con ManhwaWeb.",
    );
    await expect(
      page.getByRole("dialog", { name: "Resultado de la actualización" }),
    ).toBeHidden();
    await updateErrorToast
      .getByRole("button", { name: /Cerrar notificación/ })
      .click();
    await expect(updateErrorToast).toBeHidden();

    await page
      .getByRole("button", { name: "Actualizar obras", exact: true })
      .click();
    const report = page.getByRole("dialog", {
      name: "Resultado de la actualización",
    });
    await expect(report).toBeVisible();
    const refreshToast = page
      .locator(".pub-toast")
      .filter({ hasText: "Obras actualizadas" });
    await expect(refreshToast).toBeVisible();
    await expect(refreshToast).toContainText(
      "1 obra actualizada · 2 capítulos nuevos en cola.",
    );
    await refreshToast
      .getByRole("button", { name: /Cerrar notificación/ })
      .click();
    await expect(refreshToast).toBeHidden();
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
        "Todo está al día: no se encontraron capítulos nuevos en ManhwaWeb para tus obras.",
      ),
    ).toBeVisible();
    const upToDateToast = page
      .locator(".pub-toast")
      .filter({ hasText: "Todo al día" });
    await expect(upToDateToast).toBeVisible();
    await expect(upToDateToast).toContainText(
      "Se revisaron 1 obra y no hay capítulos nuevos.",
    );
    await upToDateToast
      .getByRole("button", { name: /Cerrar notificación/ })
      .click();
    await expect(upToDateToast).toBeHidden();
    await upToDate.getByRole("button", { name: "Cerrar", exact: true }).click();
    await expect(upToDate).toBeHidden();
    await expect(
      page.getByRole("button", { name: "Actualizar obras", exact: true }),
    ).toBeEnabled();
  });
}

import { test, expect } from "@playwright/test";
for (const width of [1440, 768, 360])
  test("Prototipo " + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    await page.screenshot({ path: "test-results/home-" + width + ".jpg" });
    const fits = async () =>
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
    await fits();
    await page.getByRole("button", { name: "Mi lista", exact: true }).click();
    await expect(page.getByText("Guardado")).toBeVisible();
    await page
      .getByRole("heading", { name: "Heredero del Eclipse" })
      .getByRole("link")
      .click();
    await page.getByRole("combobox").selectOption("Siguiendo");
    await fits();
    await page.getByText("Leer muestra").click();
    await page.getByText("Por páginas").click();
    await page.getByText("Siguiente").click();
    await expect(page.locator(".reader img")).toHaveAttribute(
      "src",
      "/media/demo/chapter.webp",
    );
    await fits();
    await page.getByText("Volver a la obra").click();
    await page
      .getByText("Mis manhwas", { exact: true })
      .filter({ visible: true })
      .first()
      .click();
    await expect(page.locator('a[href="#ingresar"]').first()).toBeVisible();
    await fits();
    await page.getByRole("link", { name: "Estudio" }).click();
    await page.getByRole("button", { name: "Avanzar página 1" }).focus();
    await page.keyboard.press("Enter");
    await page.getByText("Previsualizar").click();
    await expect(page.locator(".reader img").first()).toHaveAttribute(
      "src",
      "/media/demo/chapter.webp",
    );
    await fits();
  });

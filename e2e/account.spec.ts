import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
test("Cuenta verificada, perfil y recuperación desde el navegador", async ({
  page,
  request,
}) => {
  const email = "web-" + randomUUID() + "@example.test";
  const password = randomUUID();
  async function link(subject: string) {
    let id = "";
    await expect
      .poll(async () => {
        const list = await (
          await request.get("http://127.0.0.1:8025/api/v1/messages")
        ).json();
        id = list.messages.find(
          (m: { To: { Address: string }[]; Subject: string }) =>
            m.To[0]?.Address === email && m.Subject.includes(subject),
        )?.ID;
        return !!id;
      })
      .toBe(true);
    const msg = await (
      await request.get("http://127.0.0.1:8025/api/v1/message/" + id)
    ).json();
    const url = msg.Text.match(/https?:\/\/\S+/)[0];
    expect(new URL(url).origin).toBe("http://localhost:3000");
    await page.goto(url);
  }
  const submit = (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  await page.addInitScript(() => {
    localStorage.setItem(
      "kornhwa:cookie-consent:v1",
      JSON.stringify({
        essential: true,
        preferences: false,
        decidedAt: new Date().toISOString(),
      }),
    );
  });
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/#registro");
  await page.getByLabel("Nombre").fill("Lector de prueba");
  await page.getByLabel("Correo electrónico").fill(email);
  await page.getByLabel("Contraseña").fill(password);
  await submit("Crear cuenta");
  await expect(page.getByRole("status")).toContainText("verificación");
  await link("Verifica");
  await page.getByLabel("Correo electrónico").fill(email);
  await page.getByLabel("Contraseña").fill(password);
  await submit("Iniciar sesión");
  await expect(page.getByText(email)).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(360);
  await submit("Cerrar sesión");
  await page.getByText("¿Olvidaste tu contraseña?").click();
  await expect(
    page.getByRole("heading", { name: "Recuperar contraseña" }),
  ).toBeVisible();
  await page.getByLabel("Correo electrónico").fill(email);
  await submit("Recuperar contraseña");
  await expect(page.getByRole("status")).toContainText("enlace");
  await link("Restablecer");
  await page.getByLabel("Nueva contraseña").fill(randomUUID());
  await submit("Elegir contraseña nueva");
  await expect(page.getByRole("status")).toContainText("actualizada");
});

import assert from "node:assert/strict";
import test from "node:test";
import { parseEnvFile, validateProdEnv } from "./preflight-prod.mjs";

function makeValidEnv(overrides = {}) {
  return {
    NODE_ENV: "production",
    POSTGRES_DB: "kornhwa",
    POSTGRES_USER: "kornhwa",
    POSTGRES_PASSWORD: "super-strong-pg-password-9f8e7d6c",
    DATABASE_URL:
      "postgresql://kornhwa:super-strong-pg-password-9f8e7d6c@postgres:5432/kornhwa",
    REDIS_PASSWORD: "super-strong-redis-password-1a2b3c4d",
    S3_BUCKET: "kornhwa-private",
    S3_ACCESS_KEY: "a1b2c3d4e5f60718293a4b5c",
    S3_SECRET_KEY: "99887766554433221100aabbccddeeff0011223344556677",
    BETTER_AUTH_URL: "https://kornhwa.app",
    BETTER_AUTH_SECRET: "0123456789abcdef0123456789abcdef0123456789abcdef",
    SMTP_HOST: "smtp.mailprovider.org",
    SMTP_PORT: "465",
    SMTP_SECURE: "true",
    SMTP_FROM: "Kornhwa <noreply@kornhwa.app>",
    WORKER_MAX_IMAGE_WIDTH: "1600",
    WORKER_WEBP_QUALITY: "82",
    WORKER_CONCURRENCY: "2",
    DOWNLOAD_MAX_CONCURRENT_GLOBAL: "10",
    DOWNLOAD_MAX_CONCURRENT_PER_USER: "2",
    ...overrides,
  };
}

function assertNoSecretsInOutput(result, secrets) {
  const combined = [...result.errors, ...result.warnings].join("\n");
  for (const secret of secrets) {
    assert.equal(
      combined.includes(secret),
      false,
      `El resultado no debe exponer el secreto "${secret}"`,
    );
  }
}

test("acepta una configuración válida completa sin errores ni avisos", () => {
  const result = validateProdEnv(makeValidEnv());
  assert.equal(result.ok, true);
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.warnings, []);
});

test("rechaza secretos de plantilla como local-change-me y REEMPLAZAR_PASSWORD", () => {
  const env = makeValidEnv({
    REDIS_PASSWORD: "local-change-me-redis-token",
    DATABASE_URL:
      "postgresql://kornhwa:REEMPLAZAR_PASSWORD@postgres:5432/kornhwa",
    SMTP_FROM: "Kornhwa <noreply@kornhwa.ejemplo.com>",
    POSTGRES_PASSWORD: "changeme-super-secret",
    S3_BUCKET: "drill.invalid-bucket",
  });

  const result = validateProdEnv(env);
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((e) => e.includes("REDIS_PASSWORD")));
  assert.ok(result.errors.some((e) => e.includes("DATABASE_URL")));
  assert.ok(result.errors.some((e) => e.includes("SMTP_FROM")));
  assert.ok(result.errors.some((e) => e.includes("POSTGRES_PASSWORD")));
  assert.ok(result.errors.some((e) => e.includes("S3_BUCKET")));
  assertNoSecretsInOutput(result, [
    env.REDIS_PASSWORD,
    env.DATABASE_URL,
    env.POSTGRES_PASSWORD,
    env.S3_SECRET_KEY,
  ]);
});

test("rechaza BETTER_AUTH_URL en http://, con barra final o con localhost/127.0.0.1", () => {
  const httpResult = validateProdEnv(
    makeValidEnv({ BETTER_AUTH_URL: "http://kornhwa.app" }),
  );
  assert.equal(httpResult.ok, false);
  assert.ok(httpResult.errors.some((e) => e.includes("https://")));

  const slashResult = validateProdEnv(
    makeValidEnv({ BETTER_AUTH_URL: "https://kornhwa.app/" }),
  );
  assert.equal(slashResult.ok, false);
  assert.ok(slashResult.errors.some((e) => e.includes("barra final")));

  const localhostResult = validateProdEnv(
    makeValidEnv({ BETTER_AUTH_URL: "https://localhost:3000" }),
  );
  assert.equal(localhostResult.ok, false);
  assert.ok(localhostResult.errors.some((e) => e.includes("localhost")));

  const loopbackResult = validateProdEnv(
    makeValidEnv({ BETTER_AUTH_URL: "https://127.0.0.1" }),
  );
  assert.equal(loopbackResult.ok, false);
  assert.ok(loopbackResult.errors.some((e) => e.includes("127.0.0.1")));
});

test("rechaza BETTER_AUTH_SECRET corto y avisa si tiene entre 32 y 47 caracteres", () => {
  const shortSecret = "too-short-secret-value-123";
  const shortResult = validateProdEnv(
    makeValidEnv({ BETTER_AUTH_SECRET: shortSecret }),
  );
  assert.equal(shortResult.ok, false);
  assert.ok(shortResult.errors.some((e) => e.includes("BETTER_AUTH_SECRET")));
  assertNoSecretsInOutput(shortResult, [shortSecret]);

  const mediumSecret = "a".repeat(36);
  const mediumResult = validateProdEnv(
    makeValidEnv({ BETTER_AUTH_SECRET: mediumSecret }),
  );
  assert.equal(mediumResult.ok, true);
  assert.ok(mediumResult.warnings.some((w) => w.includes("48")));
  assertNoSecretsInOutput(mediumResult, [mediumSecret]);
});

test("rechaza S3_SECRET_KEY y S3_ACCESS_KEY con comillas, barras invertidas o saltos de línea", () => {
  const badSecret = 'secret"with"quotes';
  const badResult = validateProdEnv(makeValidEnv({ S3_SECRET_KEY: badSecret }));
  assert.equal(badResult.ok, false);
  assert.ok(badResult.errors.some((e) => e.includes("S3_SECRET_KEY")));
  assertNoSecretsInOutput(badResult, [badSecret]);

  const backslashResult = validateProdEnv(
    makeValidEnv({ S3_ACCESS_KEY: "abc\\def" }),
  );
  assert.equal(backslashResult.ok, false);
  assert.ok(backslashResult.errors.some((e) => e.includes("S3_ACCESS_KEY")));

  const newlineResult = validateProdEnv(
    makeValidEnv({ S3_SECRET_KEY: "line1\nline2" }),
  );
  assert.equal(newlineResult.ok, false);
  assert.ok(newlineResult.errors.some((e) => e.includes("S3_SECRET_KEY")));
});

test("exige SMTP_HOST y SMTP_FROM si REQUIRE_EMAIL_VERIFICATION no es false y avisa por TLS en 465", () => {
  const missingSmtp = validateProdEnv(
    makeValidEnv({ SMTP_HOST: "", SMTP_FROM: "" }),
  );
  assert.equal(missingSmtp.ok, false);
  assert.ok(missingSmtp.errors.some((e) => e.includes("SMTP_HOST")));
  assert.ok(missingSmtp.errors.some((e) => e.includes("SMTP_FROM")));

  const verificationOff = validateProdEnv(
    makeValidEnv({
      REQUIRE_EMAIL_VERIFICATION: "false",
      SMTP_HOST: "",
      SMTP_FROM: "",
    }),
  );
  assert.equal(verificationOff.ok, true);

  const insecure465 = validateProdEnv(
    makeValidEnv({ SMTP_PORT: "465", SMTP_SECURE: "false" }),
  );
  assert.equal(insecure465.ok, true);
  assert.ok(insecure465.warnings.some((w) => w.includes("SMTP_PORT")));
});

test("avisa si NODE_ENV está definido y no es production", () => {
  const result = validateProdEnv(makeValidEnv({ NODE_ENV: "development" }));
  assert.equal(result.ok, true);
  assert.ok(result.warnings.some((w) => w.includes("NODE_ENV")));
});

test("valida rangos numéricos opcionales del worker y descargas", () => {
  const badQuality = validateProdEnv(
    makeValidEnv({ WORKER_WEBP_QUALITY: "99" }),
  );
  assert.equal(badQuality.ok, false);
  assert.ok(badQuality.errors.some((e) => e.includes("WORKER_WEBP_QUALITY")));

  const badLowQuality = validateProdEnv(
    makeValidEnv({ WORKER_WEBP_QUALITY: "40" }),
  );
  assert.equal(badLowQuality.ok, false);

  const badWidth = validateProdEnv(
    makeValidEnv({ WORKER_MAX_IMAGE_WIDTH: "200" }),
  );
  assert.equal(badWidth.ok, false);
  assert.ok(badWidth.errors.some((e) => e.includes("WORKER_MAX_IMAGE_WIDTH")));

  const zeroWidth = validateProdEnv(
    makeValidEnv({ WORKER_MAX_IMAGE_WIDTH: "0" }),
  );
  assert.equal(zeroWidth.ok, true);

  const badConcurrency = validateProdEnv(
    makeValidEnv({ WORKER_CONCURRENCY: "16" }),
  );
  assert.equal(badConcurrency.ok, false);

  const badDownloads = validateProdEnv(
    makeValidEnv({
      DOWNLOAD_MAX_CONCURRENT_GLOBAL: "0",
      DOWNLOAD_MAX_CONCURRENT_PER_USER: "abc",
    }),
  );
  assert.equal(badDownloads.ok, false);
  assert.ok(
    badDownloads.errors.some((e) =>
      e.includes("DOWNLOAD_MAX_CONCURRENT_GLOBAL"),
    ),
  );
  assert.ok(
    badDownloads.errors.some((e) =>
      e.includes("DOWNLOAD_MAX_CONCURRENT_PER_USER"),
    ),
  );
});

test("parseEnvFile interpreta comentarios, comillas simples/dobles y líneas vacías", () => {
  const input = [
    "",
    "# Comentario inicial",
    "NODE_ENV=production",
    'SMTP_FROM="Kornhwa <noreply@kornhwa.app>"',
    "SINGLE_QUOTED='valor con espacios y # hash'",
    'ESCAPED="linea1\\nlinea2"',
    "URL=https://kornhwa.app/path?a=1&b=2",
    "export EXPORTED_KEY=ok",
    "   ",
    "WITH_INLINE=123 # comentario",
  ].join("\r\n");

  const parsed = parseEnvFile(input);
  assert.deepEqual(parsed, {
    NODE_ENV: "production",
    SMTP_FROM: "Kornhwa <noreply@kornhwa.app>",
    SINGLE_QUOTED: "valor con espacios y # hash",
    ESCAPED: "linea1\nlinea2",
    URL: "https://kornhwa.app/path?a=1&b=2",
    EXPORTED_KEY: "ok",
    WITH_INLINE: "123",
  });
});

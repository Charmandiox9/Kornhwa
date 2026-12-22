import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REQUIRED_KEYS = [
  "POSTGRES_DB",
  "POSTGRES_USER",
  "POSTGRES_PASSWORD",
  "DATABASE_URL",
  "REDIS_PASSWORD",
  "S3_BUCKET",
  "S3_ACCESS_KEY",
  "S3_SECRET_KEY",
  "BETTER_AUTH_URL",
  "BETTER_AUTH_SECRET",
];

const PLACEHOLDER_PATTERNS = [
  "local-change-me",
  "reemplazar_password",
  "ejemplo.com",
  "drill.invalid",
  "changeme",
];

const NUMERIC_RULES = [
  {
    key: "WORKER_MAX_IMAGE_WIDTH",
    validate: (value) => value === 0 || (value >= 400 && value <= 8000),
    description: "0 o un entero entre 400 y 8000",
  },
  {
    key: "WORKER_WEBP_QUALITY",
    validate: (value) => value >= 50 && value <= 95,
    description: "un entero entre 50 y 95",
  },
  {
    key: "WORKER_CONCURRENCY",
    validate: (value) => value >= 1 && value <= 8,
    description: "un entero entre 1 y 8",
  },
  {
    key: "DOWNLOAD_MAX_CONCURRENT_GLOBAL",
    validate: (value) => value >= 1 && value <= 100,
    description: "un entero entre 1 y 100",
  },
  {
    key: "DOWNLOAD_MAX_CONCURRENT_PER_USER",
    validate: (value) => value >= 1 && value <= 100,
    description: "un entero entre 1 y 100",
  },
];

const KEYS_TO_CHECK_FOR_PLACEHOLDERS = new Set([
  ...REQUIRED_KEYS,
  "SMTP_HOST",
  "SMTP_USER",
  "SMTP_PASSWORD",
  "SMTP_FROM",
]);

/**
 * Parsea el contenido de un archivo .env en un objeto clave -> valor.
 * Soporta comentarios (#), líneas vacías, prefijo `export `, comillas simples y dobles.
 */
export function parseEnvFile(content) {
  const result = {};
  if (typeof content !== "string" || content.length === 0) {
    return result;
  }

  const lines = content.split(/\r?\n/);
  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith("#")) {
      continue;
    }

    const line = trimmed.startsWith("export ")
      ? trimmed.slice(7).trim()
      : trimmed;
    const eqIndex = line.indexOf("=");
    if (eqIndex <= 0) {
      continue;
    }

    const key = line.slice(0, eqIndex).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) {
      continue;
    }

    let rawValue = line.slice(eqIndex + 1).trim();
    if (
      (rawValue.startsWith('"') &&
        rawValue.endsWith('"') &&
        rawValue.length >= 2) ||
      (rawValue.startsWith("'") &&
        rawValue.endsWith("'") &&
        rawValue.length >= 2)
    ) {
      const quote = rawValue[0];
      rawValue = rawValue.slice(1, -1);
      if (quote === '"') {
        rawValue = rawValue
          .replace(/\\n/g, "\n")
          .replace(/\\r/g, "\r")
          .replace(/\\"/g, '"')
          .replace(/\\\\/g, "\\");
      }
    } else {
      const commentIndex = rawValue.indexOf(" #");
      if (commentIndex !== -1) {
        rawValue = rawValue.slice(0, commentIndex).trim();
      }
    }

    result[key] = rawValue;
  }

  return result;
}

function getString(env, key) {
  const value = env?.[key];
  return typeof value === "string" ? value : "";
}

function isBlank(value) {
  return value.trim().length === 0;
}

/**
 * Valida las variables de entorno de producción sin exponer valores secretos.
 * @param {Record<string, string | undefined>} env
 * @returns {{ ok: boolean, errors: string[], warnings: string[] }}
 */
export function validateProdEnv(env = {}) {
  const errors = [];
  const warnings = [];

  for (const key of REQUIRED_KEYS) {
    const value = getString(env, key);
    if (isBlank(value)) {
      errors.push(`Falta la variable obligatoria ${key}.`);
    }
  }

  for (const key of KEYS_TO_CHECK_FOR_PLACEHOLDERS) {
    const value = getString(env, key);
    if (isBlank(value)) {
      continue;
    }
    const lower = value.toLowerCase();
    for (const pattern of PLACEHOLDER_PATTERNS) {
      if (lower.includes(pattern)) {
        errors.push(
          `La variable ${key} contiene un valor de plantilla o inseguro.`,
        );
        break;
      }
    }
  }

  const databaseUrl = getString(env, "DATABASE_URL").trim();
  if (!isBlank(databaseUrl)) {
    if (
      !databaseUrl.startsWith("postgresql://") &&
      !databaseUrl.startsWith("postgres://")
    ) {
      errors.push("DATABASE_URL debe empezar por postgresql:// o postgres://.");
    } else {
      try {
        const parsed = new URL(databaseUrl);
        if (!parsed.hostname) {
          errors.push("DATABASE_URL no contiene un host válido.");
        }
      } catch {
        errors.push("DATABASE_URL no es una URL válida.");
      }
    }
  }

  const authUrl = getString(env, "BETTER_AUTH_URL").trim();
  if (!isBlank(authUrl)) {
    if (!authUrl.startsWith("https://")) {
      errors.push("BETTER_AUTH_URL debe usar https:// en producción.");
    }
    if (authUrl.endsWith("/")) {
      errors.push("BETTER_AUTH_URL no debe terminar con barra final (/).");
    }
    try {
      const parsed = new URL(authUrl);
      const hostname = parsed.hostname.toLowerCase();
      if (hostname === "localhost" || hostname === "127.0.0.1") {
        errors.push(
          "BETTER_AUTH_URL no puede apuntar a localhost ni a 127.0.0.1 en producción.",
        );
      }
    } catch {
      errors.push("BETTER_AUTH_URL no es una URL válida.");
    }
  }

  const authSecret = getString(env, "BETTER_AUTH_SECRET");
  if (!isBlank(authSecret)) {
    const trimmedLength = authSecret.trim().length;
    if (trimmedLength < 32) {
      errors.push("BETTER_AUTH_SECRET debe tener al menos 32 caracteres.");
    } else if (trimmedLength < 48) {
      warnings.push(
        "BETTER_AUTH_SECRET tiene menos de 48 caracteres; se recomienda usar al menos 48.",
      );
    }
  }

  for (const s3Key of ["S3_ACCESS_KEY", "S3_SECRET_KEY"]) {
    const value = getString(env, s3Key);
    if (isBlank(value)) {
      continue;
    }
    if (
      value.includes('"') ||
      value.includes("\\") ||
      value.includes("\n") ||
      value.includes("\r")
    ) {
      errors.push(
        `La variable ${s3Key} no puede contener comillas dobles, barras invertidas ni saltos de línea.`,
      );
    }
  }

  const nodeEnv = getString(env, "NODE_ENV").trim();
  if (!isBlank(nodeEnv) && nodeEnv !== "production") {
    warnings.push('NODE_ENV está definido pero no es "production".');
  }

  const requireEmailVerification = getString(env, "REQUIRE_EMAIL_VERIFICATION")
    .trim()
    .toLowerCase();
  if (requireEmailVerification !== "false") {
    if (isBlank(getString(env, "SMTP_HOST"))) {
      errors.push(
        'Falta SMTP_HOST mientras REQUIRE_EMAIL_VERIFICATION no esté en "false".',
      );
    }
    if (isBlank(getString(env, "SMTP_FROM"))) {
      errors.push(
        'Falta SMTP_FROM mientras REQUIRE_EMAIL_VERIFICATION no esté en "false".',
      );
    }
  }

  const smtpPort = getString(env, "SMTP_PORT").trim();
  const smtpSecure = getString(env, "SMTP_SECURE").trim().toLowerCase();
  if (smtpPort === "465" && smtpSecure === "false") {
    warnings.push(
      'SMTP_PORT es 465 pero SMTP_SECURE está en "false"; revisa la configuración TLS.',
    );
  }

  for (const rule of NUMERIC_RULES) {
    const rawValue = getString(env, rule.key).trim();
    if (isBlank(rawValue)) {
      continue;
    }
    if (!/^-?\d+$/.test(rawValue)) {
      errors.push(`${rule.key} debe ser ${rule.description}.`);
      continue;
    }
    const parsed = Number.parseInt(rawValue, 10);
    if (!Number.isSafeInteger(parsed) || !rule.validate(parsed)) {
      errors.push(`${rule.key} debe ser ${rule.description}.`);
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
  };
}

function parseCliArgs(argv) {
  let envFile = null;
  let json = false;
  let help = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "-h" || arg === "--help") {
      help = true;
    } else if (arg === "--json") {
      json = true;
    } else if (arg === "--env-file") {
      const next = argv[i + 1];
      if (!next || next.startsWith("-")) {
        throw new Error("Falta la ruta después de --env-file.");
      }
      envFile = next;
      i += 1;
    } else if (arg.startsWith("--env-file=")) {
      const value = arg.slice("--env-file=".length);
      if (!value) {
        throw new Error("La ruta de --env-file no puede estar vacía.");
      }
      envFile = value;
    } else {
      throw new Error(`Argumento no reconocido: ${arg}`);
    }
  }

  return { envFile, json, help };
}

function printHelp() {
  console.log(`Uso: node scripts/preflight-prod.mjs [opciones]

Opciones:
  --env-file <ruta>   Carga variables desde un archivo .env y las combina con process.env
  --json              Muestra el resultado en formato JSON estructurado
  -h, --help          Muestra esta ayuda`);
}

function runCli(argv) {
  let options;
  try {
    options = parseCliArgs(argv);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Error al analizar argumentos.";
    console.error(`Error: ${message}`);
    process.exitCode = 1;
    return;
  }

  if (options.help) {
    printHelp();
    process.exitCode = 0;
    return;
  }

  let env = { ...process.env };
  if (options.envFile) {
    try {
      const content = readFileSync(options.envFile, "utf8");
      env = { ...env, ...parseEnvFile(content) };
    } catch {
      const result = {
        ok: false,
        errors: [
          `No se pudo leer el archivo de entorno especificado: ${options.envFile}`,
        ],
        warnings: [],
      };
      if (options.json) {
        console.log(JSON.stringify(result, null, 2));
      } else {
        console.error(`Error: ${result.errors[0]}`);
      }
      process.exitCode = 1;
      return;
    }
  }

  const result = validateProdEnv(env);
  if (options.json) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    if (result.ok) {
      console.log("Preflight de producción: OK.");
    } else {
      console.error(
        `Preflight de producción: FALLÓ (${result.errors.length} error(es)).`,
      );
      for (const error of result.errors) {
        console.error(`  - ERROR: ${error}`);
      }
    }
    for (const warning of result.warnings) {
      console.warn(`  - AVISO: ${warning}`);
    }
  }

  process.exitCode = result.ok ? 0 : 1;
}

const isEntrypoint =
  typeof process.argv[1] === "string" &&
  path.resolve(process.argv[1]) ===
    path.resolve(fileURLToPath(import.meta.url));

if (isEntrypoint) {
  runCli(process.argv.slice(2));
}

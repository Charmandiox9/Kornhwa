import { randomBytes } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

const example = readFileSync(
  new URL("../.env.example", import.meta.url),
  "utf8",
);
const local = example.replace(
  /^BETTER_AUTH_SECRET=$/m,
  "BETTER_AUTH_SECRET=" + randomBytes(48).toString("hex"),
);
try {
  writeFileSync(new URL("../.env", import.meta.url), local, {
    flag: "wx",
    mode: 0o600,
  });
  console.log("Entorno local creado.");
} catch (error) {
  if (error.code !== "EEXIST") throw error;
  console.log("Se conservó el .env existente.");
}

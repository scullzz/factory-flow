import { randomBytes } from "node:crypto";
import { existsSync, writeFileSync, readFileSync } from "node:fs";
import { parse } from "dotenv";
const root = new URL("../", import.meta.url);
const apiPath = new URL("apps/api/.env", root);
let text = existsSync(apiPath) ? readFileSync(apiPath, "utf8") : "";
const pgPath = new URL(".env", root);
let pg = existsSync(pgPath) ? parse(readFileSync(pgPath)) : {};
if (!pg.POSTGRES_PASSWORD) {
  pg.POSTGRES_PASSWORD = randomBytes(24).toString("hex");
  writeFileSync(pgPath, `POSTGRES_PASSWORD=${pg.POSTGRES_PASSWORD}\n`, {
    mode: 0o600,
  });
}
if (!parse(text).JWT_SECRET) {
  const password = randomBytes(18).toString("base64url");
  text += `JWT_SECRET=${randomBytes(48).toString("hex")}\nADMIN_EMAIL=admin@factory.local\nADMIN_PASSWORD=${password}\nAPP_ORIGIN=http://localhost:5173\nPORT=3001\nHOST=127.0.0.1\n`;
  writeFileSync(
    new URL(".local-access.txt", root),
    `Factory Flow — local access\nURL: http://localhost:5173\nEmail: admin@factory.local\nPassword: ${password}\n`,
    { mode: 0o600 },
  );
}
if (!parse(text).DATABASE_URL)
  text += `\nDATABASE_URL=postgresql://factory:${pg.POSTGRES_PASSWORD}@127.0.0.1:55433/factory_flow\n`;
if (!parse(text).DEMO_OPERATOR_PASSWORD)
  text += `DEMO_OPERATOR_EMAIL=operator@factory.local\nDEMO_OPERATOR_PASSWORD=${randomBytes(18).toString("base64url")}\n`;
writeFileSync(apiPath, text, { mode: 0o600 });
const config = parse(text),
  accessPath = new URL(".local-access.txt", root);
let access = existsSync(accessPath) ? readFileSync(accessPath, "utf8") : "";
if (!access.includes(config.DEMO_OPERATOR_EMAIL)) {
  access += `\nDemo operator (created by npm run seed:demo)\nEmail: ${config.DEMO_OPERATOR_EMAIL}\nPassword: ${config.DEMO_OPERATOR_PASSWORD}\nRole: operator\n`;
  writeFileSync(accessPath, access, { mode: 0o600 });
}
console.log(
  "PostgreSQL environment configured; credentials saved in .local-access.txt. Existing secrets retained.",
);

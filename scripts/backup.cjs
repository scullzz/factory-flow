// pg_dump writes a consistent PostgreSQL custom-format backup. Credentials stay in the environment.
const { spawnSync } = require("node:child_process");
const { existsSync, openSync, closeSync, readFileSync } = require("node:fs");
const path = require("node:path");
const { parse } = require("dotenv");
const destination = process.argv[2];
if (!destination) {
  console.error("Usage: node scripts/backup.cjs /absolute/path/backup.dump");
  process.exit(1);
}
if (existsSync(destination)) {
  console.error("Destination already exists; not overwritten.");
  process.exit(1);
}
const config = parse(readFileSync(path.resolve(__dirname, "../apps/api/.env")));
const url = new URL(process.env.DATABASE_URL || config.DATABASE_URL);
const fd = openSync(destination, "wx", 0o600);
const result = spawnSync(
  process.env.PG_DUMP || "pg_dump",
  ["--format=custom", "--no-owner", "--no-acl"],
  {
    env: {
      ...process.env,
      PGHOST: url.hostname,
      PGPORT: url.port || "5432",
      PGDATABASE: decodeURIComponent(url.pathname.slice(1)),
      PGUSER: decodeURIComponent(url.username),
      PGPASSWORD: decodeURIComponent(url.password),
      ...(url.searchParams.has("sslmode")
        ? { PGSSLMODE: url.searchParams.get("sslmode") }
        : {}),
    },
    stdio: ["ignore", fd, "inherit"],
  },
);
closeSync(fd);
if (result.error || result.status) {
  console.error(
    "Backup failed. Check pg_dump installation/version and database access. Partial destination retained.",
  );
  process.exit(1);
}
console.log("PostgreSQL backup created.");

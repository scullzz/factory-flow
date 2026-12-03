const { Pool } = require("pg");
const { randomUUID } = require("node:crypto");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const { parse } = require("dotenv");
async function testDatabase() {
  const local = process.env.TEST_DATABASE_URL ? {} : parse(
    readFileSync(path.resolve(__dirname, "../apps/api/.env")),
  );
  const base = process.env.TEST_DATABASE_URL || local.DATABASE_URL;
  if (!base)
    throw new Error("PostgreSQL required: npm run setup && npm run db:up");
  const pool = new Pool({ connectionString: base });
  const name = "factory_test_" + randomUUID().replaceAll("-", "");
  await pool.query(`CREATE DATABASE "${name}"`);
  const url = new URL(base);
  url.pathname = "/" + name;
  return {
    url: url.toString(),
    cleanup: async () => {
      await pool.query(`DROP DATABASE "${name}" WITH (FORCE)`);
      await pool.end();
    },
  };
}
module.exports = { testDatabase };

const { spawn, spawnSync } = require("node:child_process");
const { testDatabase } = require("./postgres.cjs");
async function main() {
  const db = await testDatabase();
  const env = {
    ...process.env,
    DATABASE_URL: db.url,
    JWT_SECRET: "browser-tests-secret-at-least-32-characters",
    ADMIN_EMAIL: "admin@e2e.local",
    ADMIN_PASSWORD: "browser-test-password-123",
    DEMO_OPERATOR_EMAIL: "operator@e2e.local",
    DEMO_OPERATOR_PASSWORD: "operator-test-password-123",
    APP_ORIGIN: process.env.E2E_ORIGIN || "http://127.0.0.1:3102",
    HOST: process.env.E2E_HOST || "127.0.0.1",
    PORT: "3102",
    NODE_ENV: "test",
  };
  const seed = spawnSync(process.execPath, ["apps/api/dist/seed.js"], {
    env,
    stdio: "inherit",
  });
  if (seed.status) {
    await db.cleanup();
    process.exit(seed.status);
  }
  const meatSeed=spawnSync(process.execPath,['apps/api/dist/seed-xoja.js'],{env,stdio:'inherit'});
  if(meatSeed.status){await db.cleanup();process.exit(meatSeed.status);}
  const materials=spawnSync(process.execPath,['apps/api/dist/ensure-materials.js'],{env,stdio:'inherit'});
  if(materials.status){await db.cleanup();process.exit(materials.status);}
  const api = spawn(process.execPath, ["apps/api/dist/main.js"], {
    env,
    stdio: "inherit",
  });
  let stopping = false;
  async function stop() {
    if (stopping) return;
    stopping = true;
    api.kill("SIGTERM");
    if (api.exitCode === null) await new Promise((r) => api.once("exit", r));
    await db.cleanup();
    process.exit(0);
  }
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
  api.on("exit", async (code) => {
    if (!stopping) {
      await db.cleanup();
      process.exit(code || 0);
    }
  });
}
main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});

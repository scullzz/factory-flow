import "reflect-metadata";
import "dotenv/config";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Db } from "./db";
import { Business } from "./business";
async function main() {
  const db = new Db();
  try {
    await db.initialize(false);
    const data = JSON.parse(
      readFileSync(
        process.argv[2] ||
          resolve(process.cwd(), "../../data/legacy-sqlite-export.json"),
        "utf8",
      ),
    );
    await db.transaction(async () => {
      for (const table of [
        "users",
        "groups",
        "products",
        "operations",
        "audit",
      ]) {
        if (await db.one(`SELECT 1 FROM ${table} LIMIT 1`))
          throw new Error(
            "Import requires empty PostgreSQL tables; existing data retained.",
          );
      }
      const columns: Record<string, string[]> = {
        users: ["id", "name", "email", "password", "role", "active"],
        groups: ["id", "name", "name_uz"],
        products: [
          "id",
          "name",
          "name_uz",
          "sku",
          "group_id",
          "kind",
          "unit",
          "minimum",
          "active",
        ],
        operations: [
          "seq",
          "id",
          "kind",
          "date",
          "data",
          "created_by",
          "created_at",
          "cancelled",
          "cancel_reason",
        ],
        audit: [
          "seq",
          "id",
          "user_id",
          "action",
          "entity",
          "entity_id",
          "before_json",
          "after_json",
          "created_at",
        ],
      };
      for (const [table, cols] of Object.entries(columns)) {
        for (const row of data[table])
          await db.execute(
            `INSERT INTO ${table}(${cols.join(",")}) VALUES(${cols.map((_, i) => "$" + (i + 1)).join(",")})`,
            cols.map((c) => row[c] ?? null),
          );
      }
      for (const table of ["operations", "audit"])
        await db.execute(
          `SELECT setval(pg_get_serial_sequence('${table}','seq'),COALESCE((SELECT max(seq) FROM ${table}),1),EXISTS(SELECT 1 FROM ${table}))`,
        );
      await new Business(db).state();
      const admin = await db.one(
        "SELECT id FROM users WHERE role='admin' LIMIT 1",
      );
      if (admin)
        await db.audit(
          admin.id,
          "create",
          "operation",
          "postgres-migration",
          null,
          {
            source: "legacy export",
            counts: Object.fromEntries(
              Object.entries(data).map(([k, v]) => [
                k,
                (v as unknown[]).length,
              ]),
            ),
          },
        );
    });
    console.log(
      "Legacy users, products, operations and audit imported; sessions revoked.",
    );
  } finally {
    await db.onModuleDestroy();
  }
}
main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});

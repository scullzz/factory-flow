import { Injectable, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { Pool, PoolClient, types } from "pg";
import { AsyncLocalStorage } from "node:async_hooks";
import {
  randomUUID,
  scryptSync,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import { schema, settlementsSchema, catalogSchema, openingPayrollSchema } from "./schema";

// Public API uses JSON numbers for safe integer sequences, expiry timestamps and quantities.
types.setTypeParser(20, (value) => {
  const n = Number(value);
  if (!Number.isSafeInteger(n)) throw new Error("Unsafe database integer");
  return n;
});
types.setTypeParser(1700, Number);
types.setTypeParser(1082, (value) => value);
types.setTypeParser(1184, (value) => new Date(value).toISOString());
export function passwordHash(password: string) {
  const salt = randomBytes(16).toString("hex");
  return `${salt}:${scryptSync(password, salt, 64).toString("hex")}`;
}
export function checkPassword(password: string, encoded: string) {
  const [salt, hash] = encoded.split(":");
  const candidate = scryptSync(password, salt, 64),
    expected = Buffer.from(hash, "hex");
  return (
    expected.length === candidate.length && timingSafeEqual(candidate, expected)
  );
}
export interface User {
  id: string;
  name: string;
  email: string;
  password: string;
  role: "admin" | "operator" | "viewer";
  active: number;
}
export const publicUser = ({ password: _, ...user }: User) => user;
@Injectable()
export class Db implements OnModuleInit, OnModuleDestroy {
  readonly pool: Pool;
  private context = new AsyncLocalStorage<PoolClient>();
  constructor() {
    if (!process.env.DATABASE_URL)
      throw new Error(
        "DATABASE_URL is required. Run npm run setup and npm run db:up.",
      );
    this.pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      max: 10,
      connectionTimeoutMillis: 5000,
      idleTimeoutMillis: 30000,
      statement_timeout: 30000,
    });
    this.pool.on("error", (err) =>
      console.error("PostgreSQL idle connection error:", err.message),
    );
  }
  async all<T = any>(sql: string, params: unknown[] = []): Promise<T[]> {
    return (await (this.context.getStore() || this.pool).query(sql, params))
      .rows;
  }
  async one<T = any>(
    sql: string,
    params: unknown[] = [],
  ): Promise<T | undefined> {
    return (await this.all<T>(sql, params))[0];
  }
  async execute(sql: string, params: unknown[] = []) {
    return (await (this.context.getStore() || this.pool).query(sql, params))
      .rowCount;
  }
  async transaction<T>(work: () => Promise<T>): Promise<T> {
    if (this.context.getStore()) return work();
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      // Serialize writes across API instances. Acquired BEFORE reads under READ COMMITTED:
      // a second sale replays the first committed sale, never the same stale balance.
      await client.query("SELECT pg_advisory_xact_lock(73491201)");
      const result = await this.context.run(client, work);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }
  async snapshot<T>(work: () => Promise<T>): Promise<T> {
    if (this.context.getStore()) return work();
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
      const result = await this.context.run(client, work);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }
  async initialize(bootstrap = true) {
    await this.transaction(async () => {
      await this.execute(
        "CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())",
      );
      if (
        !(await this.one(
          "SELECT version FROM schema_migrations WHERE version=1",
        ))
      ) {
        await this.execute(schema);
        await this.execute("INSERT INTO schema_migrations(version) VALUES(1)");
      }
      if (!await this.one('SELECT version FROM schema_migrations WHERE version=2')) {
        await this.execute(settlementsSchema);
        await this.execute('INSERT INTO schema_migrations(version) VALUES(2)');
      }
      if (!await this.one('SELECT version FROM schema_migrations WHERE version=3')) {
        await this.execute(catalogSchema);
        await this.execute('INSERT INTO schema_migrations(version) VALUES(3)');
      }
      if (!await this.one('SELECT version FROM schema_migrations WHERE version=4')) {
        await this.execute(openingPayrollSchema);
        await this.execute('INSERT INTO schema_migrations(version) VALUES(4)');
      }
      if (!await this.one('SELECT version FROM schema_migrations WHERE version=5')) {
        // Keep historical codes for old backups. New products only need their UUID.
        await this.execute('ALTER TABLE products ALTER COLUMN sku DROP NOT NULL');
        await this.execute('INSERT INTO schema_migrations(version) VALUES(5)');
      }
      if (!await this.one('SELECT version FROM schema_migrations WHERE version=6')) {
        await this.execute(`CREATE TABLE customer_prices (
          counterparty_id UUID NOT NULL REFERENCES counterparties(id),
          product_id UUID NOT NULL REFERENCES products(id),
          price NUMERIC(12,2) NOT NULL CHECK(price BETWEEN 0 AND 1000000000),
          PRIMARY KEY(counterparty_id,product_id)
        )`);
        await this.execute('INSERT INTO schema_migrations(version) VALUES(6)');
      }
      if (
        bootstrap &&
        !(await this.one("SELECT id FROM users LIMIT 1")) &&
        process.env.ADMIN_PASSWORD &&
        process.env.ADMIN_EMAIL
      ) {
        if (process.env.ADMIN_PASSWORD.length < 12)
          throw new Error("ADMIN_PASSWORD must have at least 12 characters");
        const id = randomUUID();
        await this.execute(
          "INSERT INTO users(id,name,email,password,role) VALUES($1,$2,$3,$4,$5)",
          [
            id,
            "Администратор",
            process.env.ADMIN_EMAIL.toLowerCase(),
            passwordHash(process.env.ADMIN_PASSWORD),
            "admin",
          ],
        );
        await this.audit(id, "bootstrap", "user", id, null, {
          email: process.env.ADMIN_EMAIL,
        });
      }
    });
  }
  async onModuleInit() {
    await this.initialize();
  }
  async audit(
    userId: string,
    action: string,
    entity: string,
    entityId: string,
    before: unknown,
    after: unknown,
  ) {
    await this.execute(
      "INSERT INTO audit(id,user_id,action,entity,entity_id,before_json,after_json,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8)",
      [
        randomUUID(),
        userId,
        action,
        entity,
        entityId,
        before == null ? null : JSON.stringify(before),
        after == null ? null : JSON.stringify(after),
        new Date().toISOString(),
      ],
    );
  }
  async onModuleDestroy() {
    await this.pool.end();
  }
}

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { Db } = require("../apps/api/dist/db");
const { Business, BusinessController } = require("../apps/api/dist/business");
const { testDatabase } = require("./postgres.cjs");
process.env.ADMIN_EMAIL = "test@example.com";
process.env.ADMIN_PASSWORD = "long-test-password";
async function fixture() {
  const database = await testDatabase();
  process.env.DATABASE_URL = database.url;
  const db = new Db();
  await db.initialize();
  const service = new Business(db),
    controller = new BusinessController(service, db);
  const uid = (await db.one("SELECT id FROM users")).id;
  const gid = randomUUID(),
    raw = randomUUID(),
    raw2 = randomUUID(),
    finished = randomUUID();
  await db.execute("INSERT INTO groups VALUES($1,$2,$3)", [
    gid,
    "Group",
    "Guruh",
  ]);
  for (const [id, name, kind] of [
    [raw, "Raw", "raw"],
    [raw2, "Raw2", "raw"],
    [finished, "Finished", "finished"],
  ])
    await db.execute(
      "INSERT INTO products(id,name,name_uz,sku,group_id,kind,unit,minimum) VALUES($1,$2,$3,$4,$5,$6,$7,$8)",
      [id, name, name, name, gid, kind, "t", 1],
    );
  return {
    db,
    service,
    controller,
    uid,
    gid,
    raw,
    raw2,
    finished,
    add: (dto) => service.create({ date: "2026-01-01", ...dto }, uid),
    cleanup: async () => {
      await db.onModuleDestroy();
      await database.cleanup();
    },
  };
}
test("weighted average costs flow from multiple inputs into output and realized profit", async () => {
  const f = await fixture();
  try {
    await f.add({
      kind: "receipt",
      productId: f.raw,
      quantity: 10,
      unitPrice: 100,
    });
    await f.add({
      kind: "receipt",
      productId: f.raw,
      quantity: 10,
      unitPrice: 200,
    });
    await f.add({
      kind: "receipt",
      productId: f.raw2,
      quantity: 5,
      unitPrice: 40,
    });
    await f.add({
      kind: "production",
      productId: f.finished,
      quantity: 8,
      inputs: [
        { productId: f.raw, quantity: 10 },
        { productId: f.raw2, quantity: 2 },
      ],
      amount: 20,
    });
    const sale = await f.add({
      kind: "sale",
      productId: f.finished,
      quantity: 4,
      unitPrice: 300,
    });
    assert.equal(sale.cost, 800);
    assert.equal(sale.profit, 400);
    await f.add({ kind: "expense", amount: 50, note: "Delivery" });
    const a = await f.controller.analytics({});
    assert.equal(a.revenue, 1200);
    assert.equal(a.profit, 350);
    assert.equal(a.cashFlow, -2070);
    assert.equal(a.inventoryValue, 2420);
  } finally {
    await f.cleanup();
  }
});
test("overselling rolls back operation and audit in PostgreSQL", async () => {
  const f = await fixture();
  try {
    await f.add({
      kind: "receipt",
      productId: f.raw,
      quantity: 1,
      unitPrice: 100,
    });
    const count = (await f.db.one("SELECT count(*) n FROM audit")).n;
    await assert.rejects(
      f.add({ kind: "sale", productId: f.raw, quantity: 2, unitPrice: 150 }),
    );
    assert.equal((await f.service.operations()).length, 1);
    assert.equal((await f.db.one("SELECT count(*) n FROM audit")).n, count);
  } finally {
    await f.cleanup();
  }
});
test("cannot cancel consumed receipt; cancelling sale restores stock", async () => {
  const f = await fixture();
  try {
    const r = await f.add({
      kind: "receipt",
      productId: f.raw,
      quantity: 10,
      unitPrice: 100,
    });
    const s = await f.add({
      kind: "sale",
      productId: f.raw,
      quantity: 4,
      unitPrice: 150,
    });
    await assert.rejects(f.service.cancel(r.id, "Incorrect receipt", f.uid));
    assert.equal((await f.service.operations())[0].cancelled, 0);
    await f.service.cancel(s.id, "Customer returned order", f.uid);
    assert.equal(
      (await f.service.state()).inventory.find((p) => p.id === f.raw).quantity,
      10,
    );
    assert.equal((await f.controller.analytics({})).revenue, 0);
    await f.service.cancel(r.id, "Incorrect receipt", f.uid);
    assert.equal(
      (await f.service.state()).inventory.find((p) => p.id === f.raw).quantity,
      0,
    );
  } finally {
    await f.cleanup();
  }
});
test("backdated sale cannot consume future receipts", async () => {
  const f = await fixture();
  try {
    await f.add({
      kind: "receipt",
      date: "2026-01-05",
      productId: f.raw,
      quantity: 10,
      unitPrice: 100,
    });
    await assert.rejects(
      f.add({
        kind: "sale",
        date: "2026-01-04",
        productId: f.raw,
        quantity: 1,
        unitPrice: 150,
      }),
    );
  } finally {
    await f.cleanup();
  }
});
test("backdated receipt revalues subsequent costs", async () => {
  const f = await fixture();
  try {
    await f.add({
      kind: "receipt",
      date: "2026-01-02",
      productId: f.raw,
      quantity: 10,
      unitPrice: 100,
    });
    await f.add({
      kind: "sale",
      date: "2026-01-03",
      productId: f.raw,
      quantity: 5,
      unitPrice: 200,
    });
    await f.add({
      kind: "receipt",
      date: "2026-01-01",
      productId: f.raw,
      quantity: 10,
      unitPrice: 300,
    });
    assert.equal((await f.controller.analytics({})).cogs, 1000);
  } finally {
    await f.cleanup();
  }
});
test("fractional quantities leave no ghost value", async () => {
  const f = await fixture();
  try {
    await f.add({
      kind: "receipt",
      productId: f.raw,
      quantity: 0.333,
      unitPrice: 12.34,
    });
    for (const quantity of [0.111, 0.111, 0.111])
      await f.add({ kind: "sale", productId: f.raw, quantity, unitPrice: 20 });
    const p = (await f.service.state()).inventory.find((p) => p.id === f.raw);
    assert.equal(p.quantity, 0);
    assert.equal(p.value, 0);
  } finally {
    await f.cleanup();
  }
});
test("audit is protected against update, delete and truncate", async () => {
  const f = await fixture();
  try {
    await assert.rejects(f.db.execute("DELETE FROM audit"), /immutable/);
    await assert.rejects(
      f.db.execute("UPDATE audit SET action='fake'"),
      /immutable/,
    );
    await assert.rejects(f.db.execute("TRUNCATE audit"), /immutable/);
    assert.equal(
      JSON.stringify(await f.controller.audit({})).includes(
        process.env.ADMIN_PASSWORD,
      ),
      false,
    );
  } finally {
    await f.cleanup();
  }
});
test("date-filtered reports retain current inventory", async () => {
  const f = await fixture();
  try {
    await f.add({
      kind: "receipt",
      productId: f.raw,
      quantity: 10,
      unitPrice: 100,
    });
    await f.add({
      kind: "sale",
      date: "2026-01-02",
      productId: f.raw,
      quantity: 4,
      unitPrice: 150,
    });
    const a = await f.controller.analytics({
      from: "2026-01-02",
      to: "2026-01-02",
    });
    assert.equal(a.purchases, 0);
    assert.equal(a.revenue, 600);
    assert.equal(a.inventoryValue, 600);
    await assert.rejects(
      f.controller.analytics({ from: "2026-02-01", to: "2026-01-01" }),
    );
  } finally {
    await f.cleanup();
  }
});
test("concurrent sales from separate pools cannot oversell", async () => {
  const f = await fixture();
  const secondDb = new Db();
  try {
    await secondDb.initialize();
    const other = new Business(secondDb);
    await f.add({
      kind: "receipt",
      productId: f.raw,
      quantity: 10,
      unitPrice: 100,
    });
    const results = await Promise.allSettled([
      f.add({ kind: "sale", productId: f.raw, quantity: 7, unitPrice: 150 }),
      other.create(
        {
          kind: "sale",
          date: "2026-01-01",
          productId: f.raw,
          quantity: 7,
          unitPrice: 150,
        },
        f.uid,
      ),
    ]);
    assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
    assert.equal(results.filter((r) => r.status === "rejected").length, 1);
    assert.equal(
      (await f.service.state()).inventory.find((p) => p.id === f.raw).quantity,
      3,
    );
  } finally {
    await secondDb.onModuleDestroy();
    await f.cleanup();
  }
});
test("restarting DB pool retains data; repeated migrations are safe", async () => {
  const f = await fixture();
  let second;
  try {
    await f.add({
      kind: "receipt",
      productId: f.raw,
      quantity: 10,
      unitPrice: 100,
    });
    second = new Db();
    await second.initialize();
    assert.equal(
      (await new Business(second).state()).inventory.find((p) => p.id === f.raw)
        .quantity,
      10,
    );
    assert.equal(
      (await second.one("SELECT count(*) n FROM schema_migrations")).n,
      6,
    );
  } finally {
    if (second) await second.onModuleDestroy();
    await f.cleanup();
  }
});

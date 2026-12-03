const { test } = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { mkdtempSync, rmSync } = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { testDatabase } = require("./postgres.cjs");
test("HTTP: closed auth, DTOs, ledger, RBAC, sessions, audit and Swagger", async () => {
  const database = await testDatabase();
  const server = spawn(process.execPath, ["apps/api/dist/main.js"], {
    cwd: path.resolve(__dirname, ".."),
    env: {
      ...process.env,
      DATABASE_URL: database.url,
      JWT_SECRET: "test-secret-that-is-at-least-32-characters",
      ADMIN_EMAIL: "owner@test.local",
      ADMIN_PASSWORD: "owner-password-12345",
      APP_ORIGIN: "http://localhost:3099",
      HOST: "127.0.0.1",
      PORT: "3099",
      NODE_ENV: "test",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  server.stdout.on("data", (d) => (output += d));
  server.stderr.on("data", (d) => (output += d));
  const base = "http://127.0.0.1:3099/api";
  let token = "",
    cookie = "";
  async function call(url, method = "GET", body, override = {}) {
    const r = await fetch(base + url, {
      method,
      headers: {
        ...(token ? { Authorization: "Bearer " + token } : {}),
        ...(cookie ? { Cookie: cookie } : {}),
        ...(body ? { "Content-Type": "application/json" } : {}),
        ...override,
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const d = await r.json().catch(() => null);
    return { r, d };
  }
  try {
    let ready = false;
    for (let n = 0; n < 100; n++) {
      try {
        await fetch(base + "/groups");
        ready = true;
        break;
      } catch {
        await new Promise((r) => setTimeout(r, 100));
      }
    }
    assert.ok(ready, output);
    assert.equal((await call("/products")).r.status, 401);
    assert.equal((await call('/reconciliation/stock?month=2025-10')).r.status,401);
    assert.equal((await call('/reconciliation/partners?month=2025-10')).r.status,401);
    assert.equal((await call("/auth/register", "POST", {})).r.status, 404);
    const login = await call("/auth/login", "POST", {
      email: "owner@test.local",
      password: "owner-password-12345",
    });
    assert.equal(login.r.status, 201);
    assert.equal(login.d.user.password, undefined);
    token = login.d.accessToken;
    cookie = login.r.headers.get("set-cookie").split(";")[0];
    assert.match(login.r.headers.get("set-cookie"), /HttpOnly/i);
    assert.equal(
      (
        await call("/auth/refresh", "POST", undefined, {
          Origin: "https://evil.example",
        })
      ).r.status,
      403,
    );
    const oldCookie = cookie;
    const refreshed = await call("/auth/refresh", "POST");
    assert.equal(refreshed.r.status, 201);
    cookie = refreshed.r.headers.get("set-cookie").split(";")[0];
    token = refreshed.d.accessToken;
    assert.equal(
      (await call("/auth/refresh", "POST", undefined, { Cookie: oldCookie })).r
        .status,
      401,
    );
    assert.equal(
      (await call("/groups", "POST", { name: "   ", nameUz: "Test" })).r.status,
      400,
    );
    const group = (
      await call("/groups", "POST", { name: "Сырьё", nameUz: "Xomashyo" })
    ).d;
    const raw = (
      await call("/products", "POST", {
        name: "Пшеница",
        nameUz: "Bug‘doy",
        groupId: group.id,
        kind: "raw",
        unit: "t",
        minimum: 1,
      })
    ).d;
    const finished = (
      await call("/products", "POST", {
        name: "Мука",
        nameUz: "Un",
        sku: "F-01",
        groupId: group.id,
        kind: "finished",
        unit: "t",
        minimum: 1,
      })
    ).d;
    assert.equal(
      (
        await call("/operations", "POST", {
          kind: "receipt",
          date: "2026-01-01",
          productId: raw.id,
          quantity: -1,
          unitPrice: 100,
        })
      ).r.status,
      400,
    );
    assert.equal(
      (
        await call("/operations", "POST", {
          kind: "receipt",
          date: "2026-02-31",
          productId: raw.id,
          quantity: 1,
          unitPrice: 100,
        })
      ).r.status,
      400,
    );
    const receipt = await call("/operations", "POST", {
      kind: "receipt",
      date: "2026-01-01",
      productId: raw.id,
      quantity: 10,
      unitPrice: 100,
    });
    assert.equal(receipt.r.status, 201);
    assert.equal(
      (
        await call("/operations", "POST", {
          kind: "production",
          date: "2026-01-01",
          productId: finished.id,
          quantity: 8,
          inputs: [{ productId: raw.id, quantity: 10 }],
          amount: 200,
        })
      ).r.status,
      201,
    );
    const sale = await call("/operations", "POST", {
      kind: "sale",
      date: "2026-01-01",
      productId: finished.id,
      quantity: 4,
      unitPrice: 300,
    });
    assert.ok((await call('/products')).d.every(p=>!('sku' in p)));
    assert.equal(sale.d.cost, 600);
    assert.equal(sale.d.profit, 600);
    assert.equal(
      (
        await call("/operations/" + receipt.d.id + "/cancel", "POST", {
          reason: "Mistaken entry",
        })
      ).r.status,
      409,
    );
    assert.equal(
      (
        await call("/operations", "POST", {
          kind: "sale",
          date: "2026-01-01",
          productId: finished.id,
          quantity: 5,
          unitPrice: 300,
        })
      ).r.status,
      409,
    );
    assert.equal((await call("/operations?kind=sale")).d.length, 1);
    const report = await call("/analytics?from=2026-01-01&to=2026-01-01");
    assert.equal(report.d.profit, 600);
    assert.equal(report.d.inventoryValue, 600);
    const priceBody = {name:"Мука",nameUz:"Un",groupId:group.id,kind:"finished",unit:"t",minimum:1,salePrice:750};
    assert.equal((await call('/products/'+finished.id,'PATCH',priceBody)).r.status,200);
    assert.equal((await call('/products')).d.find(p=>p.id===finished.id).sale_price,750);
    assert.equal((await call('/operations?kind=sale')).d[0].unitPrice,300);
    assert.equal((await call('/operations?kind=sale')).d[0].total,1200);
    assert.equal((await call('/products/'+finished.id,'PATCH',{...priceBody,salePrice:-1})).r.status,400);
    assert.equal((await call('/users','POST',{name:'Second owner',email:'second@test.local',password:'second-password-123',role:'admin'})).d.message,'MAIN_ACCOUNT_ONLY');
    const accidental = await call('/products', 'POST', {
      ...priceBody, kind:'raw', name:'Лишний материал'
    });
    const deletePath='/materials/'+accidental.d.id;
    assert.equal(accidental.r.status,201);
    assert.equal((await call('/materials/'+raw.id,'DELETE')).d.message,'MATERIAL_HAS_DOCUMENTS');
    assert.equal((await call('/materials/'+finished.id,'DELETE')).r.status,404);
    const priceCustomer = (await call('/counterparties','POST',{name:'Price customer'})).d;
    const otherCustomer = (await call('/counterparties','POST',{name:'Other price customer'})).d;
    const pricePath = '/counterparties/'+priceCustomer.id+'/prices';
    const setPrice = (price,previous) => call(pricePath,'PATCH',{changes:[{productId:finished.id,price,previous}]});
    assert.equal((await setPrice(500.25,null)).r.status,200);
    assert.equal((await setPrice(400,null)).r.status,409);
    assert.equal((await setPrice(-1,500.25)).r.status,400);
    assert.equal((await call(pricePath,'PATCH',{changes:[{productId:finished.id,previous:500.25,price:50},{productId:raw.id,price:1,previous:null}]})).r.status,400);
    const customerPrices = (await call('/counterparties')).d;
    assert.equal(customerPrices.find(p=>p.id===priceCustomer.id).prices[finished.id],500.25);
    assert.deepEqual(customerPrices.find(p=>p.id===otherCustomer.id).prices,{});
    const pricedSale = await call('/operations','POST',{kind:'sale',date:'2026-01-01',counterpartyId:priceCustomer.id,lines:[{productId:finished.id,quantity:1,unitPrice:500.25}],paidAmount:100});
    assert.equal(pricedSale.r.status,201);
    assert.equal((await setPrice(0,500.25)).d[finished.id],0);
    assert.deepEqual((await setPrice(null,0)).d,{});
    const invoice=(await call('/settlements')).d.invoices.find(i=>i.id===pricedSale.d.id);
    assert.equal(invoice.lines[0].unitPrice,500.25);
    assert.equal(invoice.remaining,400.25);
    const adminToken = token,
      adminCookie = cookie;
    const viewer = (
      await call("/users", "POST", {
        name: "Viewer User",
        email: "viewer@test.local",
        password: "viewer-password-123",
        role: "viewer",
      })
    ).d;
    const viewerLogin = await call("/auth/login", "POST", {
      email: "viewer@test.local",
      password: "viewer-password-123",
    });
    token = viewerLogin.d.accessToken;
    cookie = viewerLogin.r.headers.get("set-cookie").split(";")[0];
    assert.equal((await call("/products")).r.status, 200);
    assert.equal((await call("/analytics")).r.status, 200);
    assert.equal((await call('/payroll')).r.status,200);
    assert.equal((await call('/reconciliation/stock?month=2026-01&compareMonth=2026-02')).r.status,200);
    assert.equal((await call('/reconciliation/partners?month=2026-01&compareMonth=2026-02')).r.status,200);
    assert.equal((await call('/reconciliation/stock?month=2026-13')).r.status,400);
    assert.equal((await call('/reconciliation/stock?month=2099-01')).r.status,400);
    assert.equal((await call('/reconciliation/partners?month=2026-01&compareMonth=2099-01')).r.status,400);
    assert.equal((await call('/payroll/workers','POST',{name:'Blocked worker'})).r.status,403);
    assert.equal((await call('/payroll/entries','POST',{})).r.status,403);
    assert.equal((await call("/users")).r.status, 403);
    assert.equal((await call("/audit")).r.status, 403);
    assert.equal(
      (await call("/groups", "POST", { name: "Blocked", nameUz: "Blocked" })).r
        .status,
      403,
    );
    assert.equal((await call('/settlements')).r.status,200);
    assert.equal((await call('/counterparties','POST',{name:'Forbidden partner'})).r.status,403);
    assert.equal((await call('/payments','POST',{operationId:sale.d.id,date:'2026-01-01',amount:1})).r.status,403);
    assert.equal((await call("/products/"+finished.id,"PATCH",priceBody)).r.status,403);
    assert.equal((await call(deletePath,'DELETE')).r.status,403);
    assert.equal((await setPrice(300,null)).r.status,403);
    const viewerToken = token;
    token = adminToken;
    cookie = adminCookie;
    assert.equal(
      (await call("/users/" + viewer.id, "PATCH", { active: 0 })).r.status,
      200,
    );
    assert.equal(
      (
        await call("/products", "GET", undefined, {
          Authorization: "Bearer " + viewerToken,
        })
      ).r.status,
      401,
    );
    const operator = (
      await call("/users", "POST", {
        name: "Operator User",
        email: "operator@test.local",
        password: "operator-password-123",
        role: "operator",
      })
    ).d;
    assert.equal((await call('/users/'+operator.id,'PATCH',{role:'admin'})).d.message,'MAIN_ACCOUNT_ONLY');
    const opLogin = await call("/auth/login", "POST", {
      email: "operator@test.local",
      password: "operator-password-123",
    });
    token = opLogin.d.accessToken;
    cookie = opLogin.r.headers.get("set-cookie").split(";")[0];
    assert.equal(
      (
        await call("/operations", "POST", {
          kind: "expense",
          date: "2026-01-01",
          amount: 10,
          note: "Delivery expense",
        })
      ).r.status,
      201,
    );
    assert.equal(
      (
        await call("/operations/" + sale.d.id + "/cancel", "POST", {
          reason: "Not authorized",
        })
      ).r.status,
      403,
    );
    assert.equal((await call('/payments/'+sale.d.id+'/cancel','POST',{reason:'Not authorized'})).r.status,403);
    const worker=await call('/payroll/workers','POST',{name:'Worker created by accountant',position:'Factory'});assert.equal(worker.r.status,201);
    const wage=await call('/payroll/entries','POST',{workerId:worker.d.id,kind:'accrual',date:'2026-01-31',period:'2026-01',amount:3000000});assert.equal(wage.r.status,201);
    assert.equal((await call('/payroll/entries','POST',{workerId:worker.d.id,kind:'payment',date:'2026-02-01',amount:1000000})).r.status,201);
    assert.equal((await call('/payroll')).d.balance,2000000);
    assert.equal((await call('/payroll/entries/'+wage.d.id+'/cancel','POST',{reason:'Not allowed for operator'})).r.status,403);
    assert.equal((await call('/payroll/entries','POST',{workerId:worker.d.id,kind:'payment',date:'2026-02-01',amount:0.001})).r.status,400);
    assert.equal((await call('/payroll/entries','POST',{workerId:worker.d.id,kind:'accrual',date:'2026-01-31',period:'2026-13',amount:100})).r.status,400);
    assert.equal((await call(deletePath,'DELETE')).r.status,403);
    assert.equal((await setPrice(300,null)).r.status,200);
    const logoutToken = token;
    assert.equal((await call("/auth/logout", "POST")).r.status, 201);
    assert.equal(
      (
        await call("/products", "GET", undefined, {
          Authorization: "Bearer " + logoutToken,
        })
      ).r.status,
      401,
    );
    token = adminToken;
    cookie = adminCookie;
    assert.equal((await call(deletePath,'DELETE')).r.status,200);
    assert.equal((await call(deletePath,'DELETE')).r.status,404);
    assert.ok(!(await call('/products')).d.some(p=>p.id===accidental.d.id));
    const audit = (await call("/audit")).d;
    assert.ok(audit.some(a=>a.action==='delete' && a.entity_id===accidental.d.id && a.before.name==='Лишний материал' && !('sku' in a.before)));
    assert.ok(
      audit.some(
        (a) =>
          a.action === "create" &&
          a.entity === "operation" &&
          a.author === "Operator User",
      ),
    );
    assert.ok(audit.some(a=>a.entity==='customerPriceList' && a.entity_id===priceCustomer.id && a.after.price===300 && a.author==='Operator User'));
    assert.ok(!JSON.stringify(audit).includes("operator-password"));
    const spec = await fetch(base + "/docs-json").then((r) => r.json());
    assert.ok(!('sku' in spec.components.schemas.ProductDto.properties));
    assert.ok(spec.paths["/api/operations"]);
    assert.ok(spec.components.securitySchemes.bearer);
    assert.ok(spec.components.schemas.OperationDto.properties.inputs);
    assert.equal((await call("/auth/logout-all", "POST")).r.status, 201);
    assert.equal((await call("/auth/me")).r.status, 401);
  } finally {
    if (server.exitCode === null) {
      server.kill("SIGTERM");
      await new Promise((r) => server.once("exit", r));
    }
    await database.cleanup();
  }
});

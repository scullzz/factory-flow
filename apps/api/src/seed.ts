import "reflect-metadata";
import "dotenv/config";
import { randomUUID } from "node:crypto";
import { Db, passwordHash, User } from "./db";
import { Business } from "./business";

/** Idempotent, additive demo seed. Never deletes or resets existing data/passwords. */
async function main() {
  const db = new Db();
  try {
    await db.initialize();
    const business = new Business(db);
    await db.transaction(async () => {
      const admin = await db.one<User>(
        "SELECT * FROM users WHERE role='admin' AND active=1 ORDER BY email LIMIT 1",
      );
      if (!admin)
        throw new Error("Configure ADMIN_EMAIL and ADMIN_PASSWORD first.");
      let operator = admin;
      if (
        process.env.DEMO_OPERATOR_PASSWORD &&
        process.env.DEMO_OPERATOR_EMAIL
      ) {
        if (process.env.DEMO_OPERATOR_PASSWORD.length < 12)
          throw new Error("Demo password must have at least 12 characters");
        const email = process.env.DEMO_OPERATOR_EMAIL.toLowerCase();
        const existing = await db.one<User>(
          "SELECT * FROM users WHERE lower(email)=lower($1)",
          [email],
        );
        if (existing) operator = existing;
        else {
          const id = randomUUID();
          await db.execute(
            "INSERT INTO users(id,name,email,password,role) VALUES($1,$2,$3,$4,$5)",
            [
              id,
              "Азиз Каримов",
              email,
              passwordHash(process.env.DEMO_OPERATOR_PASSWORD),
              "operator",
            ],
          );
          await db.audit(admin.id, "create", "user", id, null, {
            name: "Азиз Каримов",
            email,
            role: "operator",
            demo: true,
          });
          operator = (await db.one<User>("SELECT * FROM users WHERE id=$1", [
            id,
          ]))!;
        }
      }
      const today = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Tashkent",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(new Date());
      const month = today.slice(0, 7),
        current = Number(today.slice(8));
      // Initial example mill. Existing installations keep their original records.
      if (!(await db.one("SELECT id FROM products LIMIT 1"))) {
        const groups: string[] = [];
        for (const [name, uz] of [
          ["Сырьё", "Xomashyo"],
          ["Основная продукция", "Asosiy mahsulot"],
          ["Побочная продукция", "Qo‘shimcha mahsulot"],
        ]) {
          const id = randomUUID();
          await db.execute("INSERT INTO groups VALUES($1,$2,$3)", [
            id,
            name,
            uz,
          ]);
          await db.audit(admin.id, "create", "group", id, null, {
            name,
            nameUz: uz,
            demo: true,
          });
          groups.push(id);
        }
        const ids: string[] = [];
        for (const values of [
          ["Пшеница", "Bug‘doy", groups[0], "raw", "t", 18],
          ["Кукуруза", "Makkajo‘xori", groups[0], "raw", "t", 12],
          [
            "Мука высший сорт",
            "Oliy navli un",
            groups[1],
            "finished",
            "t",
            8,
          ],
          [
            "Мука первый сорт",
            "Birinchi navli un",
            groups[1],
            "finished",
            "t",
            6,
          ],
          [
            "Кукурузная мука",
            "Makkajo‘xori uni",
            groups[1],
            "finished",
            "t",
            4,
          ],
          [
            "Отруби пшеничные",
            "Bug‘doy kepagi",
            groups[2],
            "finished",
            "t",
            4,
          ],
        ]) {
          const id = randomUUID();
          await db.execute(
            "INSERT INTO products(id,name,name_uz,group_id,kind,unit,minimum) VALUES($1,$2,$3,$4,$5,$6,$7)",
            [id, ...values],
          );
          await db.audit(admin.id, "create", "product", id, null, {
            name: values[0],
            demo: true,
          });
          ids.push(id);
        }
        for (let day = 1; day <= current; day++) {
          const date = `${month}-${String(day).padStart(2, "0")}`,
            author = day % 2 ? admin.id : operator.id;
          if (day === 1 || day % 5 === 0) {
            await business.create(
              {
                kind: "receipt",
                date,
                productId: ids[0],
                quantity: 25,
                unitPrice: 2850000,
                counterparty: "Agro Supply",
                note: "Демонстрационные данные",
              },
              author,
            );
            await business.create(
              {
                kind: "receipt",
                date,
                productId: ids[1],
                quantity: 10,
                unitPrice: 2400000,
                counterparty: "Zamin Agro",
              },
              author,
            );
          }
          const output = day % 3 === 0 ? 3 : 2;
          await business.create(
            {
              kind: "production",
              date,
              productId: ids[output],
              quantity: 3,
              inputs: [{ productId: ids[0], quantity: 3.7 }],
              amount: 950000,
              note: "Демонстрационная партия",
            },
            author,
          );
          if (day % 2 === 0)
            await business.create(
              {
                kind: "production",
                date,
                productId: ids[4],
                quantity: 2,
                inputs: [{ productId: ids[1], quantity: 2.5 }],
                amount: 650000,
              },
              author,
            );
          if (day % 4 === 0)
            await business.create(
              {
                kind: "production",
                date,
                productId: ids[5],
                quantity: 1,
                inputs: [{ productId: ids[0], quantity: 0.5 }],
                amount: 100000,
              },
              author,
            );
          await business.create(
            {
              kind: "sale",
              date,
              productId: ids[output],
              quantity: day % 2 === 0 ? 2.7 : 2.1,
              unitPrice: output === 2 ? 5400000 : 4600000,
              counterparty: day % 2 === 0 ? "Non House" : "Baraka Market",
            },
            author,
          );
          if (day % 2 === 0)
            await business.create(
              {
                kind: "sale",
                date,
                productId: ids[4],
                quantity: 1.8,
                unitPrice: 4500000,
                counterparty: "Baraka Market",
              },
              author,
            );
          if (day % 4 === 0)
            await business.create(
              {
                kind: "sale",
                date,
                productId: ids[5],
                quantity: 0.7,
                unitPrice: 2100000,
                counterparty: "Chorva Savdo",
              },
              author,
            );
          if (day % 3 === 0)
            await business.create(
              {
                kind: "expense",
                date,
                amount: 1250000 + day * 22000,
                note: day % 2 === 0 ? "Электроэнергия" : "Доставка продукции",
              },
              author,
            );
        }
      }
      // Additional scenario tests kg, pieces, multiple materials, two authors and cancellation.
      if (
        !(await db.one(
          "SELECT id FROM audit WHERE entity_id='demo-expanded-v1'",
        ))
      ) {
        const groupId = randomUUID();
        await db.execute("INSERT INTO groups VALUES($1,$2,$3)", [
          groupId,
          "Демо · фасовка",
          "Demo · qadoqlash",
        ]);
        await db.audit(admin.id, "create", "group", groupId, null, {
          name: "Демо · фасовка",
          demo: true,
        });
        const ids: string[] = [];
        for (const values of [
          [
            "Мука для фасовки",
            "Qadoqlash uchun un",
            "raw",
            "kg",
            200,
          ],
          [
            "Бумажные пакеты 2 кг",
            "2 kg qog‘oz paketlar",
            "raw",
            "pcs",
            100,
          ],
          [
            "Мука в пакете 2 кг",
            "2 kg qadoqlangan un",
            "finished",
            "pcs",
            100,
          ],
        ]) {
          const [name, uz, kind, unit, minimum] = values;
          const id = randomUUID();
          await db.execute(
            "INSERT INTO products(id,name,name_uz,group_id,kind,unit,minimum) VALUES($1,$2,$3,$4,$5,$6,$7)",
            [id, name, uz, groupId, kind, unit, minimum],
          );
          await db.audit(admin.id, "create", "product", id, null, {
            name,
            demo: true,
          });
          ids.push(id);
        }
        await business.create(
          {
            kind: "receipt",
            date: today,
            productId: ids[0],
            quantity: 1000,
            unitPrice: 4200,
            counterparty: "Demo Mill",
            note: "Демо: сырьё в кг",
          },
          operator.id,
        );
        await business.create(
          {
            kind: "receipt",
            date: today,
            productId: ids[1],
            quantity: 500,
            unitPrice: 800,
            counterparty: "Demo Packaging",
            note: "Демо: упаковка в штуках",
          },
          operator.id,
        );
        await business.create(
          {
            kind: "production",
            date: today,
            productId: ids[2],
            quantity: 400,
            inputs: [
              { productId: ids[0], quantity: 800 },
              { productId: ids[1], quantity: 400 },
            ],
            amount: 160000,
            note: "Демо: выпуск из двух видов сырья",
          },
          operator.id,
        );
        await business.create(
          {
            kind: "sale",
            date: today,
            productId: ids[2],
            quantity: 200,
            unitPrice: 13500,
            counterparty: "Demo Market",
            note: "Демо: оптовая продажа",
          },
          operator.id,
        );
        const wrong = await business.create(
          {
            kind: "sale",
            date: today,
            productId: ids[2],
            quantity: 10,
            unitPrice: 12000,
            counterparty: "Demo Market",
            note: "Демо: ошибочная продажа",
          },
          operator.id,
        );
        await business.cancel(
          wrong.id,
          "Демо: неверное количество, создана исправленная продажа",
          admin.id,
        );
        await business.create(
          {
            kind: "sale",
            date: today,
            productId: ids[2],
            quantity: 120,
            unitPrice: 13500,
            counterparty: "Demo Market",
            note: "Демо: исправленная продажа",
          },
          operator.id,
        );
        await business.create(
          {
            kind: "expense",
            date: today,
            amount: 150000,
            note: "Демо: доставка фасованной продукции",
          },
          operator.id,
        );
        await db.audit(
          admin.id,
          "create",
          "operation",
          "demo-expanded-v1",
          null,
          { demo: true, operatorId: operator.id },
        );
      }
    });
    const state = await business.state();
    console.log(
      `Demo ready: ${state.inventory.length} products, ${state.operations.length} operations. Existing data and passwords retained.`,
    );
  } finally {
    await db.onModuleDestroy();
  }
}
main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});

const {test}=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {testDatabase}=require('./postgres.cjs');
const {Db}=require('../apps/api/dist/db');
const {Business,BusinessController}=require('../apps/api/dist/business');
const {Payroll}=require('../apps/api/dist/payroll');
const {Settlements}=require('../apps/api/dist/settlements');
async function fixture(){
 const database=await testDatabase();process.env.DATABASE_URL=database.url;process.env.ADMIN_EMAIL='owner@wage.local';process.env.ADMIN_PASSWORD='opening-payroll-password';
 const db=new Db();await db.initialize();const uid=(await db.one('SELECT id FROM users LIMIT 1')).id;
 const b=new Business(db),c=new BusinessController(b,db),p=new Payroll(db),s=new Settlements(db),g=randomUUID();
 await db.execute('INSERT INTO groups VALUES($1,$2,$2)',[g,'Factory']);
 const raw=randomUUID(),finished=randomUUID(),pcs=randomUUID();
 for(const [id,kind,unit] of [[raw,'raw','kg'],[finished,'finished','kg'],[pcs,'raw','pcs']])await db.execute('INSERT INTO products(id,name,name_uz,sku,group_id,kind,unit,minimum) VALUES($1,$2,$2,$2,$3,$4,$5,0)',[id,id,g,kind,unit]);
 const worker=(await p.addWorker({name:'Работник один',position:'Упаковщик'},uid)).id;
 const add=op=>b.create({date:'2026-01-01',...op},uid),wage=op=>p.add({workerId:worker,date:'2026-01-31',...op},uid);
 return{db,uid,b,c,p,s,raw,finished,pcs,worker,add,wage,close:async()=>{await db.onModuleDestroy();await database.cleanup();}};
}
test('December stocks carry into January without purchases, cash, supplier debt or profit',async()=>{const f=await fixture();try{
 const opening=await f.add({kind:'opening',lines:[{productId:f.raw,quantity:100,unitPrice:5},{productId:f.finished,quantity:80,unitPrice:10},{productId:f.pcs,quantity:100,unitPrice:1}]});
 assert.equal(opening.total,1400);const a=await f.c.analytics({});assert.equal(a.inventoryValue,1400);for(const key of ['revenue','profit','expenses','purchases','cashFlow','payable','receivable','moneyPaid','moneyReceived'])assert.equal(a[key],0,key);
 const partner=await f.s.addParty({name:'Клиент'},f.uid);const sale=await f.add({kind:'sale',counterpartyId:partner.id,paidAmount:100,lines:[{productId:f.finished,quantity:20,unitPrice:20}]});assert.equal(sale.cost,200);assert.equal(sale.profit,200);
 const after=await f.c.analytics({});assert.equal(after.inventoryValue,1200);assert.equal(after.profit,200);assert.equal(after.receivable,300);assert.equal(after.moneyReceived,100);assert.equal(after.moneyPaid,0);
 assert.equal((await f.c.operations({kind:'opening'})).length,1);assert.equal((await f.db.one('SELECT count(*) n FROM audit WHERE entity_id=$1',[opening.id])).n,1);
 }finally{await f.close();}});
test('opening documents reject duplicates, fractional pieces, settlement fields and dates after movements atomically',async()=>{const f=await fixture();try{
 await f.add({kind:'opening',lines:[{productId:f.raw,quantity:10,unitPrice:5}]});
 const before=await f.b.state();await assert.rejects(f.add({kind:'opening',lines:[{productId:f.finished,quantity:1,unitPrice:5},{productId:f.raw,quantity:1,unitPrice:5}]}),/OPENING_ALREADY_EXISTS/);assert.deepEqual(await f.b.state(),before);
 await assert.rejects(f.add({kind:'opening',lines:[{productId:f.pcs,quantity:1.5,unitPrice:5}]}),/WHOLE_PIECES_REQUIRED/);
 await assert.rejects(f.add({kind:'opening',paidAmount:0,lines:[{productId:f.finished,quantity:1,unitPrice:5}]}),/INVALID_SETTLEMENT_FIELDS/);
 await assert.rejects(f.add({kind:'receipt',date:'2025-12-31',productId:f.raw,quantity:1,unitPrice:5}),/OPENING_AFTER_MOVEMENTS/);
 await f.add({kind:'receipt',productId:f.pcs,quantity:1,unitPrice:5});await assert.rejects(f.add({kind:'opening',date:'2026-01-02',lines:[{productId:f.pcs,quantity:1,unitPrice:5}]}),/OPENING_AFTER_MOVEMENTS/);
 }finally{await f.close();}});
test('backdated opening precedes same-day sales; consumed opening cannot be cancelled',async()=>{const f=await fixture();try{
 const first=await f.add({kind:'opening',lines:[{productId:f.finished,quantity:10,unitPrice:5}]});
 const sale=await f.add({kind:'sale',productId:f.finished,quantity:8,unitPrice:10});
 await assert.rejects(f.b.cancel(first.id,'Ошибка остатков',f.uid),/INSUFFICIENT_STOCK/);
 await f.b.cancel(sale.id,'Ошибка продажи',f.uid);await f.b.cancel(first.id,'Ошибка остатков',f.uid);
 const replacement=await f.add({kind:'opening',lines:[{productId:f.finished,quantity:10,unitPrice:6}]});assert.equal(replacement.total,60);
 }finally{await f.close();}});
test('salary accrual is one expense; two partial payments reduce debt and cash without duplicate expenses',async()=>{const f=await fixture();try{
 await f.wage({kind:'accrual',period:'2026-01',amount:3000000});
 let a=await f.c.analytics({});assert.equal(a.expenses,3000000);assert.equal(a.profit,-3000000);assert.equal(a.cashFlow,0);assert.equal(a.salaryPayable,3000000);
 await f.wage({kind:'payment',date:'2026-02-01',amount:1000000});await f.wage({kind:'payment',date:'2026-02-10',amount:500000});
 const report=await f.p.report();assert.equal(report.workers[0].balance,1500000);assert.equal(report.paid,1500000);assert.equal(report.accrued,3000000);
 const feb=await f.c.analytics({from:'2026-02-01',to:'2026-02-28'});assert.equal(feb.salaryExpenses,0);assert.equal(feb.expenses,0);assert.equal(feb.profit,0);assert.equal(feb.cashFlow,-1500000);assert.equal(feb.salaryPaid,1500000);assert.equal(feb.salaryPayable,1500000);assert.equal(feb.payable,0);
 a=await f.c.analytics({});assert.equal(a.expenses,3000000);assert.equal(a.cashFlow,-1500000);assert.equal(a.daily.reduce((n,d)=>n+d.profit,0),-3000000);
 assert.equal((await f.p.report({from:'2026-02-01',to:'2026-02-28'})).accrued,0);
 }finally{await f.close();}});
test('old wage debt transfers without expenses; payment reversal restores debt and immutable audit',async()=>{const f=await fixture();try{
 const open=await f.wage({kind:'opening',date:'2026-01-01',amount:1000000});assert.equal((await f.c.analytics({})).expenses,0);
 await assert.rejects(f.wage({kind:'opening',date:'2026-01-01',amount:1}),/WAGE_OPENING_EXISTS/);
 const pay=await f.wage({kind:'payment',amount:250000});assert.equal((await f.p.report()).balance,750000);
 await assert.rejects(f.p.cancel(open.id,'Неверное начисление',f.uid),/WAGE_OVERPAYMENT/);
 await f.p.cancel(pay.id,'Неверная выплата',f.uid);assert.equal((await f.p.report()).balance,1000000);assert.equal((await f.c.analytics({})).cashFlow,0);
 assert.equal((await f.p.report()).entries.find(e=>e.id===pay.id).cancelled,1);
 await f.p.cancel(open.id,'Неверный старый долг',f.uid);assert.equal((await f.p.report()).balance,0);
 }finally{await f.close();}});
test('salary rejects overpayment, backdated payout, bad month and invalid amount with no partial writes',async()=>{const f=await fixture();try{
 const before=(await f.db.one('SELECT count(*) n FROM audit')).n;
 await assert.rejects(f.wage({kind:'payment',amount:1}),/WAGE_OVERPAYMENT/);assert.equal((await f.p.report()).entries.length,0);assert.equal((await f.db.one('SELECT count(*) n FROM audit')).n,before);
 await assert.rejects(f.wage({kind:'accrual',period:'2026-13',amount:100}),/INVALID_WAGE_PERIOD/);
 await assert.rejects(f.wage({kind:'accrual',period:'2099-01',amount:100}),/INVALID_WAGE_PERIOD/);
 await assert.rejects(f.wage({kind:'accrual',period:'2026-01',amount:0.001}),/VALIDATION_ERROR/);
 await f.wage({kind:'accrual',period:'2026-01',amount:100});await assert.rejects(f.wage({kind:'payment',date:'2026-01-01',amount:1}),/WAGE_OVERPAYMENT/);
 await assert.rejects(f.wage({kind:'payment',amount:101}),/WAGE_OVERPAYMENT/);await assert.rejects(f.wage({kind:'opening',date:'2026-02-01',amount:50}),/OPENING_AFTER_MOVEMENTS/);
 }finally{await f.close();}});
test('simultaneous partial wage payments from different pools cannot exceed salary balance',async()=>{const f=await fixture();const other=new Db();try{
 await f.wage({kind:'accrual',period:'2026-01',amount:100});
 const dto={workerId:f.worker,date:'2026-02-01',kind:'payment',amount:70};const results=await Promise.allSettled([f.p.add(dto,f.uid),new Payroll(other).add(dto,f.uid)]);
 assert.equal(results.filter(r=>r.status==='fulfilled').length,1);assert.equal((await f.p.report()).balance,30);assert.equal((await f.c.analytics({})).moneyPaid,70);
 }finally{await other.onModuleDestroy();await f.close();}});
test('stock recount stores a reason and difference, accepts zero, books shortage once and never creates cash or partner debt',async()=>{const f=await fixture();try{
 await f.add({kind:'opening',lines:[{productId:f.finished,quantity:10,unitPrice:20}]});
 const today=require('../apps/api/dist/settlements').businessDay();
 const adjust=actual=>f.add({kind:'adjustment',date:today,note:'Фактический пересчёт склада',adjustment:{productId:f.finished,expectedQuantity:(actual===0?7:10),actualQuantity:actual}});
 const first=await adjust(7);assert.equal(first.adjustmentDelta,-3);assert.equal(first.adjustmentBefore,10);assert.equal(first.cost,60);assert.equal((await f.b.state()).inventory.find(p=>p.id===f.finished).quantity,7);
 let a=await f.c.analytics({});assert.equal(a.expenses,60);assert.equal(a.profit,-60);assert.equal(a.cashFlow,0);assert.equal(a.moneyPaid,0);assert.equal(a.payable,0);
 await adjust(0);assert.equal((await f.b.state()).inventory.find(p=>p.id===f.finished).value,0);a=await f.c.analytics({});assert.equal(a.expenses,200);assert.equal(a.cashFlow,0);
 }finally{await f.close();}});
test('stock recount prevents stale overwrites and overselling; surplus cost follows goods and consumed surplus cannot be cancelled',async()=>{const f=await fixture();try{
 const today=require('../apps/api/dist/settlements').businessDay();
 const surplus=await f.add({kind:'adjustment',date:today,note:'Пересчёт начатого склада',adjustment:{productId:f.finished,expectedQuantity:0,actualQuantity:10,unitCost:25}});
 assert.equal(surplus.adjustmentDelta,10);assert.equal((await f.c.analytics({})).expenses,0);assert.equal((await f.c.analytics({})).inventoryValue,250);
 await assert.rejects(f.add({kind:'adjustment',date:today,note:'Устаревший пересчёт',adjustment:{productId:f.finished,expectedQuantity:0,actualQuantity:5,unitCost:25}}),/STOCK_CHANGED/);
 await assert.rejects(f.add({kind:'adjustment',date:today,note:'Нет изменений',adjustment:{productId:f.finished,expectedQuantity:10,actualQuantity:10}}),/STOCK_UNCHANGED/);
 const sale=await f.add({kind:'sale',date:today,productId:f.finished,quantity:5,unitPrice:50});assert.equal(sale.cost,125);
 await assert.rejects(f.b.cancel(surplus.id,'Ошибочный пересчёт',f.uid),/INSUFFICIENT_STOCK/);
 await assert.rejects(f.add({kind:'adjustment',date:'2026-01-01',note:'Прошлая дата пересчёта',adjustment:{productId:f.finished,expectedQuantity:5,actualQuantity:0}}),/ADJUSTMENT_TODAY_ONLY/);
 assert.equal((await f.c.operations({search:f.finished,kind:'adjustment'})).length,1);
 }finally{await f.close();}});
test('opening client and supplier debts have no goods, turnover or cash; later repayments affect cash only on their dates',async()=>{const f=await fixture();try{
 const party=await f.s.addParty({name:'Старый партнёр'},f.uid);
 const receivable=await f.add({kind:'debt_opening',counterpartyId:party.id,debtDirection:'receivable',amount:5000000});
 const payable=await f.add({kind:'debt_opening',counterpartyId:party.id,debtDirection:'payable',amount:2000000});
 let report=await f.s.report();assert.equal(report.receivable,5000000);assert.equal(report.payable,2000000);assert.equal(report.contacts[0].sales,0);assert.equal(report.contacts[0].purchases,0);assert.equal(report.invoices[0].openingDebt,true);
 let a=await f.c.analytics({});for(const key of ['revenue','expenses','profit','purchases','inventoryValue','cashFlow','moneyReceived','moneyPaid'])assert.equal(a[key],0,key);
 await f.s.pay({operationId:receivable.id,date:'2026-02-01',amount:1000000},f.uid);await f.s.pay({operationId:payable.id,date:'2026-02-02',amount:500000},f.uid);
 report=await f.s.report();assert.equal(report.receivable,4000000);assert.equal(report.payable,1500000);
 a=await f.c.analytics({from:'2026-02-01',to:'2026-02-28'});assert.equal(a.moneyReceived,1000000);assert.equal(a.moneyPaid,500000);assert.equal(a.cashFlow,500000);assert.equal(a.revenue,0);assert.equal(a.purchases,0);assert.equal(a.profit,0);
 }finally{await f.close();}});
test('opening debts reject duplicates and fake goods; cancellation requires payment reversals and preserves history',async()=>{const f=await fixture();try{
 const party=await f.s.addParty({name:'Клиент со старым долгом'},f.uid),dto={kind:'debt_opening',counterpartyId:party.id,debtDirection:'receivable',amount:500};
 const open=await f.add(dto);await assert.rejects(f.add(dto),/OPENING_DEBT_EXISTS/);
 await assert.rejects(f.add({...dto,lines:[{productId:f.finished,quantity:1,unitPrice:100}]}),/INVALID_OPENING_DEBT/);
 const pay=await f.s.pay({operationId:open.id,date:'2026-01-02',amount:100},f.uid);
 await assert.rejects(f.b.cancel(open.id,'Ошибочный старый долг',f.uid),/CANCEL_PAYMENTS_FIRST/);
 await f.s.cancelPayment(pay.id,'Ошибочная оплата',f.uid);await f.b.cancel(open.id,'Ошибочный старый долг',f.uid);assert.equal((await f.s.report()).receivable,0);assert.equal((await f.c.analytics({})).cashFlow,0);
 await f.add({...dto,amount:600});assert.equal((await f.s.report()).receivable,600);
 }finally{await f.close();}});

const {test}=require('node:test');const assert=require('node:assert/strict');const {randomUUID}=require('node:crypto');
const {testDatabase}=require('./postgres.cjs');const {Db}=require('../apps/api/dist/db');const {Business}=require('../apps/api/dist/business');const {Settlements,businessDay}=require('../apps/api/dist/settlements');const {stockReconciliation,partnerReconciliation,monthRange,ReconciliationController}=require('../apps/api/dist/reconciliation');
async function fixture(){
 const database=await testDatabase();process.env.DATABASE_URL=database.url;process.env.ADMIN_EMAIL='owner@recon.local';process.env.ADMIN_PASSWORD='reconciliation-password';const db=new Db();await db.initialize();const uid=(await db.one('SELECT id FROM users LIMIT 1')).id,b=new Business(db),s=new Settlements(db),g=randomUUID(),raw=randomUUID(),finished=randomUUID(),pack=randomUUID();
 await db.execute('INSERT INTO groups VALUES($1,$2,$2)',[g,'Reconciliation']);for(const [id,kind,unit] of [[raw,'raw','kg'],[finished,'finished','kg'],[pack,'raw','pcs']])await db.execute('INSERT INTO products(id,name,name_uz,sku,group_id,kind,unit,minimum) VALUES($1,$2,$2,$2,$3,$4,$5,0)',[id,id,g,kind,unit]);
 const party=await s.addParty({name:'Клиент с историей'},uid);const add=dto=>b.create({date:'2025-10-01',...dto},uid);
 const stock=month=>db.snapshot(async()=>stockReconciliation(await b.products(),await b.operations(),monthRange(month)));
 const partners=month=>db.snapshot(()=>partnerReconciliation(b,monthRange(month)));
 return{db,uid,b,s,raw,finished,pack,party,add,stock,partners,close:async()=>{await db.onModuleDestroy();await database.cleanup();}};
}
test('monthly stock: first-day opening baseline, receipts, multiple production inputs, sales and exact cost balance',async()=>{const f=await fixture();try{
 await f.add({kind:'opening',lines:[{productId:f.raw,quantity:10,unitPrice:100},{productId:f.pack,quantity:100,unitPrice:7},{productId:f.finished,quantity:80,unitPrice:20000}]});
 await f.add({kind:'receipt',date:'2025-10-02',lines:[{productId:f.raw,quantity:90,unitPrice:200}],counterpartyId:f.party.id,paidAmount:0});
 await f.add({kind:'production',date:'2025-10-03',productId:f.finished,quantity:10,amount:1000,inputs:[{productId:f.raw,quantity:20},{productId:f.pack,quantity:40}]});
 await f.add({kind:'sale',date:'2025-10-05',lines:[{productId:f.finished,quantity:20,unitPrice:40000}],counterpartyId:f.party.id,paidAmount:0});
 const r=await f.stock('2025-10'),row=r.rows.find(r=>r.product.id===f.finished),raw=r.rows.find(r=>r.product.id===f.raw);
 assert.equal(row.opening.quantity,80);assert.equal(row.initial.quantity,0);assert.equal(row.production.quantity,10);assert.equal(row.sold.quantity,20);assert.equal(row.closing.quantity,70);assert.equal(raw.receipt.quantity,90);assert.equal(raw.consumed.quantity,20);assert.equal(raw.closing.quantity,80);
 for(const row of r.rows){assert.equal(Math.round((row.opening.quantity+row.initial.quantity+row.receipt.quantity+row.production.quantity-row.consumed.quantity-row.sold.quantity+row.adjustment.quantity)*1000),Math.round(row.closing.quantity*1000));assert.equal(Math.round((row.opening.value+row.incomingValue-row.outgoingValue)*100),Math.round(row.closing.value*100));}
 assert.equal(Math.round((r.summary.openingValue+r.summary.incomingValue-r.summary.outgoingValue)*100),Math.round(r.summary.closingValue*100));assert.equal(row.movements.length,2);
 const next=await f.stock('2025-11');assert.deepEqual(next.rows.find(r=>r.product.id===f.finished).opening,row.closing);assert.deepEqual(next.rows.find(r=>r.product.id===f.finished).closing,row.closing);
 }finally{await f.close();}});
test('later sale, receipt and today recount never overwrite previous-month stock; corrections still reconcile this month',async()=>{const f=await fixture();try{
 await f.add({kind:'opening',lines:[{productId:f.finished,quantity:80,unitPrice:100},{productId:f.raw,quantity:10,unitPrice:20}]});const before=await f.stock('2025-10');
 await f.add({kind:'sale',date:'2025-12-05',productId:f.finished,quantity:20,unitPrice:150});await f.add({kind:'receipt',date:'2025-12-06',productId:f.raw,quantity:30,unitPrice:25});
 await f.add({kind:'adjustment',date:businessDay(),note:'Пересчёт в новом месяце',adjustment:{productId:f.finished,expectedQuantity:60,actualQuantity:57}});
 assert.deepEqual(await f.stock('2025-10'),before);assert.equal((await f.stock('2025-12')).rows.find(r=>r.product.id===f.finished).closing.quantity,60);
 const current=await f.stock(businessDay().slice(0,7)),row=current.rows.find(r=>r.product.id===f.finished);assert.equal(row.adjustment.quantity,-3);assert.equal(row.adjustment.value,-300);assert.equal(row.closing.quantity,57);assert.equal(row.outgoingValue,300);
 const controller=new ReconciliationController(f.b),compared=await controller.stock({month:'2025-10',compareMonth:businessDay().slice(0,7)});assert.equal(compared.rows.find(r=>r.product.id===f.finished).closing.quantity,80);assert.equal(compared.comparison.rows.find(r=>r.product.id===f.finished).closing.quantity,57);
 }finally{await f.close();}});
test('December 5 repayment changes current debt, while October 30 and November history retain the original debt',async()=>{const f=await fixture();try{
 const open=await f.add({kind:'debt_opening',counterpartyId:f.party.id,debtDirection:'receivable',amount:5000000});const before=await f.partners('2025-10');
 await f.s.pay({operationId:open.id,date:'2025-12-05',amount:1000000},f.uid);
 assert.deepEqual(await f.partners('2025-10'),before);const oct=(await f.partners('2025-10')).rows[0],nov=(await f.partners('2025-11')).rows[0],dec=(await f.partners('2025-12')).rows[0];
 assert.equal(oct.opening.receivable,5000000);assert.equal(oct.closing.receivable,5000000);assert.equal(nov.closing.receivable,5000000);assert.equal(dec.opening.receivable,5000000);assert.equal(dec.received,1000000);assert.equal(dec.closing.receivable,4000000);assert.equal(dec.sales,0);
 const controller=new ReconciliationController(f.b),compared=await controller.partners({month:'2025-10',compareMonth:'2025-12'});assert.equal(compared.summary.closingReceivable,5000000);assert.equal(compared.comparison.summary.closingReceivable,4000000);
 }finally{await f.close();}});
test('partner reconciliation keeps reciprocal debts separate, first-day debt as baseline and later imports separate from sales',async()=>{const f=await fixture();try{
 await f.add({kind:'opening',lines:[{productId:f.finished,quantity:10,unitPrice:10}]});
 await f.add({kind:'debt_opening',counterpartyId:f.party.id,debtDirection:'receivable',amount:1000});
 const payable=await f.add({kind:'debt_opening',date:'2025-10-02',counterpartyId:f.party.id,debtDirection:'payable',amount:2000});
 await f.add({kind:'sale',date:'2025-10-03',counterpartyId:f.party.id,lines:[{productId:f.finished,quantity:2,unitPrice:100}],paidAmount:50});
 await f.add({kind:'receipt',date:'2025-10-03',counterpartyId:f.party.id,lines:[{productId:f.raw,quantity:10,unitPrice:10}],paidAmount:25});
 const pay=await f.s.pay({operationId:payable.id,date:'2025-11-05',amount:500},f.uid);
 const row=(await f.partners('2025-10')).rows[0];assert.equal(row.opening.receivable,1000);assert.equal(row.initialPayable,2000);assert.equal(row.sales,200);assert.equal(row.received,50);assert.equal(row.purchases,100);assert.equal(row.paid,25);assert.equal(row.closing.receivable,1150);assert.equal(row.closing.payable,2075);
 const nov=(await f.partners('2025-11')).rows[0];assert.deepEqual(nov.opening,row.closing);assert.equal(nov.paid,500);assert.equal(nov.closing.payable,1575);
 await f.s.cancelPayment(pay.id,'Ошибочная оплата',f.uid);assert.equal((await f.partners('2025-11')).rows[0].paid,0);
 }finally{await f.close();}});
test('month boundaries handle leap years, year rollover, current cutoff and reject invalid/future months',()=>{
 assert.deepEqual(monthRange(undefined,'2026-01-15'),{month:'2025-12',from:'2025-12-01',to:'2025-12-31',isCurrent:false});assert.equal(monthRange('2024-02','2026-11-20').to,'2024-02-29');assert.equal(monthRange('2025-02','2026-11-20').to,'2025-02-28');assert.equal(monthRange('2026-11','2026-11-20').to,'2026-11-20');for(const month of ['2026-13','2026-00','2026-1','2026-12','0000-01'])assert.throws(()=>monthRange(month,'2026-11-20'),/INVALID_REPORT_MONTH/);
});
test('zero-cost fractional stock and cancelled documents reconcile without ghost value; read-only reports do not write audit',async()=>{const f=await fixture();try{
 await f.add({kind:'opening',lines:[{productId:f.raw,quantity:0.003,unitPrice:1}]});await f.add({kind:'production',date:'2025-10-02',productId:f.finished,quantity:1,inputs:[{productId:f.raw,quantity:0.001}]});const op=await f.add({kind:'sale',date:'2025-10-03',productId:f.finished,quantity:1,unitPrice:2});await f.b.cancel(op.id,'Отмена для сверки',f.uid);
 const count=(await f.db.one('SELECT count(*) n FROM audit')).n,before=await f.b.state();const report=await f.stock('2025-10');assert.equal(report.rows.find(r=>r.product.id===f.finished).sold.quantity,0);assert.equal(report.rows.find(r=>r.product.id===f.raw).closing.quantity,0.002);assert.equal((await f.db.one('SELECT count(*) n FROM audit')).n,count);assert.deepEqual(await f.b.state(),before);assert.equal((await f.stock('2025-09')).firstMovementDate,'2025-10-01');
 }finally{await f.close();}});

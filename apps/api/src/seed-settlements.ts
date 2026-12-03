import 'reflect-metadata';
import 'dotenv/config';
import {randomUUID} from 'node:crypto';
import {Db} from './db';
import {Business} from './business';
import {Settlements,businessDay} from './settlements';
async function main(){const db=new Db();try{await db.initialize();await db.transaction(async()=>{
 if(!await db.one("SELECT id FROM audit WHERE entity_id='demo-expanded-v1'"))throw new Error('This seed only runs in an existing demonstration database.');
 if(await db.one("SELECT id FROM audit WHERE entity_id='demo-settlements-v2'")){console.log('Settlement demo already exists; no changes.');return;}
 const admin=await db.one("SELECT id FROM users WHERE role='admin' AND active=1 LIMIT 1");if(!admin)throw new Error('Admin required');const operator=await db.one("SELECT id FROM users WHERE role='operator' AND active=1 LIMIT 1")||admin;
 const s=new Settlements(db),b=new Business(db),date=businessDay(),day=(offset:number)=>{const d=new Date(date+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+offset);return d.toISOString().slice(0,10);};
 const supplier=await s.addParty({name:'Демо · Agro Partner',phone:'+998 90 000 00 01',note:'Демонстрационный поставщик. Частичная оплата сырья.'},operator.id);
 const customer=await s.addParty({name:'Демо · Savdo Market',phone:'+998 90 000 00 02',note:'Демонстрационный покупатель. Продажа с отсрочкой.'},operator.id);
 const group=randomUUID(),raw=randomUUID(),finished=randomUUID();await db.execute('INSERT INTO groups VALUES($1,$2,$3)',[group,'Демо · взаиморасчёты','Demo · hisob-kitoblar']);await db.audit(operator.id,'create','group',group,null,{demo:true});
 for(const [id,name,uz,kind] of [[raw,'Демо-сырьё','Demo xomashyo','raw'],[finished,'Демо-продукция','Demo mahsulot','finished']]){await db.execute("INSERT INTO products(id,name,name_uz,group_id,kind,unit,minimum) VALUES($1,$2,$3,$4,$5,'t',5)",[id,name,uz,group,kind]);await db.audit(operator.id,'create','product',id,null,{name,demo:true});}
 const receipt=await b.create({kind:'receipt',date:day(-2),productId:raw,quantity:20,unitPrice:3000000,counterpartyId:supplier.id,paidAmount:20000000,dueDate:day(-1),note:'Демо: поставка 20 тонн с частичной оплатой'},operator.id);
 await b.create({kind:'production',date:day(-2),productId:finished,quantity:10,inputs:[{productId:raw,quantity:12}],amount:1000000,note:'Демо: выпуск продукции из полученного сырья'},operator.id);
 const sale=await b.create({kind:'sale',date:day(-2),productId:finished,quantity:6,unitPrice:5000000,counterpartyId:customer.id,paidAmount:10000000,dueDate:day(7),note:'Демо: продажа с отсрочкой'},operator.id);
 await s.pay({operationId:receipt.id,date,amount:10000000,note:'Демо: доплата поставщику'},admin.id);await s.pay({operationId:sale.id,date,amount:5000000,note:'Демо: получена часть долга'},operator.id);
 await db.audit(admin.id,'create','payment','demo-settlements-v2',null,{demo:true,payable:30000000,receivable:15000000});console.log('Settlement demo added: payable 30,000,000 UZS; receivable 15,000,000 UZS.');
 });}finally{await db.onModuleDestroy();}}
main().catch(e=>{console.error(e.message);process.exitCode=1;});

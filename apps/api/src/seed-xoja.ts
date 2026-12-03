import 'reflect-metadata';
import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { Db } from './db';
import { Business } from './business';
import { Settlements, businessDay } from './settlements';
export async function seedXoja(db:Db){return db.transaction(async()=>{
 if(!await db.one("SELECT id FROM audit WHERE entity_id='demo-expanded-v1'"))throw new Error('XO’JA examples require the existing demo database.');
 if(await db.one("SELECT id FROM audit WHERE entity_id='demo-xoja-v3'"))return {created:false};
 const admin=await db.one("SELECT id FROM users WHERE role='admin' AND active=1 ORDER BY email LIMIT 1");if(!admin)throw new Error('Main account required');
 const operator=await db.one("SELECT id FROM users WHERE role='operator' AND active=1 ORDER BY email LIMIT 1")||admin;
 const b=new Business(db),s=new Settlements(db),today=businessDay(),day=(offset:number)=>{const d=new Date(today+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+offset);return d.toISOString().slice(0,10);};
 const groups=[['XO’JA · Колбасы','XO’JA · Kolbasalar'],['XO’JA · Сосиски и сардельки','XO’JA · Sosiska va sardelkalar'],['XO’JA · Деликатесы','XO’JA · Delikateslar'],['XO’JA · Полуфабрикаты','XO’JA · Yarim tayyor mahsulotlar'],['XO’JA · Копчёности','XO’JA · Dudlangan mahsulotlar'],['XO’JA · Мясное сырьё','XO’JA · Go‘sht xomashyosi']];const gids:string[]=[];
 for(const [name,uz] of groups){const existing=await db.one('SELECT id FROM groups WHERE name=$1',[name]);const id=existing?.id||randomUUID();if(!existing){await db.execute('INSERT INTO groups VALUES($1,$2,$3)',[id,name,uz]);await db.audit(admin.id,'create','group',id,null,{name,nameUz:uz,demo:true});}gids.push(id);}
 const items:[string,string,number,number][]=[
 ['Колбаса говяжья варёная','Qaynatilgan mol go‘shti kolbasasi',0,78000],['Колбаса «Докторская»','Doktorskaya kolbasasi',0,72000],['Колбаса «Молочная»','Sutli kolbasa',0,68000],['Колбаса куриная','Tovuq kolbasasi',0,58000],['Колбаса «Любительская»','Lyubitelskaya kolbasasi',0,82000],['Колбаса полукопчёная','Yarim dudlangan kolbasa',0,95000],
 ['Сосиски говяжьи','Mol go‘shtli sosiskalar',1,76000],['Сосиски куриные','Tovuq sosiskalari',1,55000],['Сосиски сливочные','Qaymoqli sosiskalar',1,68000],['Сосиски с сыром','Pishloqli sosiskalar',1,79000],['Сардельки говяжьи','Mol go‘shtli sardelkalar',1,80000],['Сардельки куриные','Tovuq sardelkalari',1,59000],
 ['Рулет говяжий','Mol go‘shti ruleti',2,125000],['Рулет куриный','Tovuq ruleti',2,85000],['Пастрами из говядины','Mol go‘shti pastramisi',2,140000],['Язык говяжий','Mol tili',2,135000],['Ветчина говяжья','Mol go‘shti vetchinasi',2,110000],['Куриная грудка запечённая','Pishirilgan tovuq ko‘kragi',2,92000],
 ['Котлеты говяжьи','Mol go‘shtli kotletlar',3,78000],['Котлеты куриные','Tovuq kotletlari',3,58000],['Фрикадельки говяжьи','Mol go‘shtli frikadelkalar',3,75000],['Фарш говяжий','Mol go‘shti qiymasi',3,82000],['Фарш куриный','Tovuq qiymasi',3,55000],['Купаты говяжьи','Mol go‘shtli kupatlar',3,88000],
 ['Говядина копчёная','Dudlangan mol go‘shti',4,138000],['Куриная грудка копчёная','Dudlangan tovuq ko‘kragi',4,89000],['Окорочка копчёные','Dudlangan tovuq sonlari',4,72000],['Крылышки копчёные','Dudlangan tovuq qanotlari',4,65000],['Рёбрышки говяжьи','Mol qovurg‘alari',4,118000],['Рулет копчёный','Dudlangan rulet',4,98000]
 ];
 const raw=randomUUID();await db.execute("INSERT INTO products(id,name,name_uz,group_id,kind,unit,minimum) VALUES($1,$2,$3,$4,'raw','kg',100)",[raw,'Демо · мясное сырьё','Demo · go‘sht xomashyosi',gids[5]]);await db.audit(admin.id,'create','product',raw,null,{name:'Демо · мясное сырьё',demo:true});
 const supplier=await s.addParty({name:'Демо · Мясной поставщик',phone:'+998 90 000 10 01',note:'Учебный пример поставки сырья XO’JA. Данные вымышленные.'},operator.id);
 const customers=[];for(const [name,phone] of [['Демо · Sardor Market','+998 90 000 20 01'],['Демо · Кафе Anor','+998 90 000 20 02'],['Демо · Dilshod Savdo','+998 90 000 20 03']])customers.push(await s.addParty({name,phone,note:'Учебный покупатель XO’JA. Несколько изделий и частичные оплаты.'},operator.id));
 const receipt=await b.create({kind:'receipt',date:day(-3),productId:raw,quantity:2200,unitPrice:45000,counterpartyId:supplier.id,paidAmount:40000000,dueDate:day(4),note:'Демо XO’JA: закупка мясного сырья'},operator.id);
 await s.pay({operationId:receipt.id,date:day(-1),amount:10000000,note:'Демо XO’JA: частичная оплата поставщику'},admin.id);
 const ids:string[]=[];for(const [name,uz,group,price] of items){
 const id=randomUUID();ids.push(id);await db.execute("INSERT INTO products(id,name,name_uz,group_id,kind,unit,minimum,sale_price) VALUES($1,$2,$3,$4,'finished','kg',10,$5)",[id,name,uz,gids[group],price]);await db.audit(admin.id,'create','product',id,null,{name,nameUz:uz,salePrice:price,demo:true});
 await b.create({kind:'production',date:day(-3),productId:id,quantity:50,inputs:[{productId:raw,quantity:55}],amount:150000,note:'Демо XO’JA: выпуск изделия'},operator.id);
 }
 for(let c=0;c<3;c++)for(let line=0;line<3;line++){
 const i=c*6+line,quantity=6+line*2,total=quantity*items[i][3];const sale=await b.create({kind:'sale',date:day(-2),productId:ids[i],quantity,unitPrice:items[i][3],counterpartyId:customers[c].id,paidAmount:line===2?total:100000,dueDate:day(c===0?-1:7),note:'Демо XO’JA: выдача продукции клиенту'},operator.id);
 if(line===0)await s.pay({operationId:sale.id,date:day(-1),amount:100000,note:'Демо XO’JA: клиент погасил часть долга'},admin.id);
 }
 await db.audit(admin.id,'create','product','demo-xoja-v3',null,{demo:true,products:30,customers:3});return{created:true,products:30};
});}
if(require.main===module){const db=new Db();db.initialize().then(()=>seedXoja(db)).then(r=>console.log('XO’JA demo:',r)).catch(e=>{console.error(e.message);process.exitCode=1;}).finally(()=>db.onModuleDestroy());}

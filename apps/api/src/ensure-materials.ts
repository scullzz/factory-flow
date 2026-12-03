import 'reflect-metadata';
import 'dotenv/config';
import {Db} from './db';
import {Business,BusinessController} from './business';
/** Catalogue templates only: no stock, purchases, payments or debts are created. */
export async function ensureMaterials(db:Db){return db.transaction(async()=>{
 const marker='xoja-materials-catalog-v1';if(await db.one('SELECT id FROM audit WHERE entity_id=$1',[marker]))return {created:0};
 const owner=await db.one("SELECT id FROM users WHERE role='admin' AND active=1 ORDER BY email LIMIT 1");if(!owner)throw Error('Owner required');const req:any={user:{id:owner.id}},controller=new BusinessController(new Business(db),db);
 const groups=[['Мясо и птица','Go‘sht va parranda'],['Специи и добавки','Ziravorlar va qo‘shimchalar'],['Упаковка и расходники','Qadoqlash va sarf materiallari']];const groupIds:string[]=[];
 for(const [name,nameUz] of groups){const existing=await db.one('SELECT id FROM groups WHERE name=$1',[name]);groupIds.push(existing?.id||(await controller.addGroup({name,nameUz},req)).id);}
 const items:[string,string,number,'kg'|'pcs'][]=[['Говядина','Mol go‘shti',0,'kg'],['Курица','Tovuq go‘shti',0,'kg'],['Жир говяжий','Mol yog‘i',0,'kg'],['Соль','Tuz',1,'kg'],['Перец чёрный','Qora murch',1,'kg'],['Смесь специй','Ziravorlar aralashmasi',1,'kg'],['Пакеты для упаковки','Qadoqlash paketlari',2,'pcs'],['Скотч','Skotch',2,'pcs'],['Плёнка упаковочная','Qadoqlash plyonkasi',2,'kg'],['Перчатки','Qo‘lqoplar',2,'pcs'],['Лотки для продукции','Mahsulot patnislari',2,'pcs'],['Этикетки','Yorliqlar',2,'pcs']];let created=0;
 for(const [name,nameUz,group,unit] of items){if(await db.one("SELECT id FROM products WHERE kind='raw' AND lower(name)=lower($1)",[name]))continue;await controller.addProduct({name,nameUz,groupId:groupIds[group],kind:'raw',unit,minimum:0,salePrice:0},req);created++;}
 await db.audit(owner.id,'create','product',marker,null,{catalogueOnly:true,created,initialStock:0});return{created};
});}
if(require.main===module){const db=new Db();db.initialize().then(()=>ensureMaterials(db)).then(r=>console.log('Materials catalogue:',r)).catch(e=>{console.error(e.message);process.exitCode=1;}).finally(()=>db.onModuleDestroy());}

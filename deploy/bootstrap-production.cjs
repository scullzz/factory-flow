// Run only in XO’JA app container. Takes a private JSON payload on stdin.
require('reflect-metadata');
const fs=require('node:fs');
const {Db}=require('/app/apps/api/dist/db');
const {Business,BusinessController}=require('/app/apps/api/dist/business');
const payload=JSON.parse(fs.readFileSync(0,'utf8'));
(async()=>{const db=new Db();try{await db.initialize();const b=new Business(db),c=new BusinessController(b,db);await db.transaction(async()=>{
 const marker='xoja-production-bootstrap-20261029';if(await db.one('SELECT id FROM audit WHERE entity_id=$1',[marker])){console.log('Production setup already completed; no duplicate data created.');return;}
 if(await db.one('SELECT id FROM operations LIMIT 1'))throw Error('Production database already has operations; refusing catalogue import');
 const owner=await db.one("SELECT id FROM users WHERE role='admin' AND active=1");if(!owner)throw Error('Owner missing');const req={user:{id:owner.id}};
 for(const staff of payload.staff){if(await db.one('SELECT id FROM users WHERE lower(email)=lower($1)',[staff.email]))throw Error('Account already exists; refusing to reset password');await c.addUser(staff,req);}
 for(const group of payload.groups){const added=await c.addGroup({name:group.name,nameUz:group.nameUz},req);for(const product of group.products)await c.addProduct({...product,groupId:added.id},req);}
 await db.audit(owner.id,'create','product',marker,null,{products:payload.groups.reduce((s,g)=>s+g.products.length,0),staff:payload.staff.length,source:'catalogue templates, no demonstration transactions'});
 });const counts=await db.one('SELECT (SELECT count(*) FROM users) users,(SELECT count(*) FROM products) products,(SELECT count(*) FROM operations) operations,(SELECT count(*) FROM payments) payments');console.log(JSON.stringify(counts));}finally{await db.onModuleDestroy();}})().catch(e=>{console.error(e.message);process.exitCode=1;});

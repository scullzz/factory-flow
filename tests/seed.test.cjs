const {test}=require('node:test');const assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process');const {testDatabase}=require('./postgres.cjs');const {Pool}=require('pg');
test('demo seed adds two accounts, mixed units and multi-input production and is idempotent',async()=>{
 const database=await testDatabase();const pool=new Pool({connectionString:database.url});
 try{
  const env={...process.env,DATABASE_URL:database.url,ADMIN_EMAIL:'owner@seed.local',ADMIN_PASSWORD:'owner-seed-password-123',DEMO_OPERATOR_EMAIL:'operator@seed.local',DEMO_OPERATOR_PASSWORD:'operator-seed-password-123'};
  const seed=()=>{const p=spawnSync(process.execPath,['apps/api/dist/seed.js'],{env,encoding:'utf8'});assert.equal(p.status,0,p.stderr);};
  seed();
  const before=(await pool.query('SELECT (SELECT count(*) FROM users) users,(SELECT count(*) FROM products) products,(SELECT count(*) FROM operations) operations,(SELECT count(*) FROM audit) audit')).rows[0];
  assert.equal(Number(before.users),2);assert.equal(Number(before.products),9);
  assert.equal((await pool.query("SELECT count(*) FROM operations WHERE kind='production' AND jsonb_array_length(data->'inputs')=2")).rows[0].count,'1');
  assert.equal((await pool.query('SELECT count(*) FROM operations WHERE cancelled=1')).rows[0].count,'1');
  const authors=(await pool.query('SELECT count(DISTINCT created_by) FROM operations')).rows[0].count;assert.equal(authors,'2');
  const credentials=(await pool.query('SELECT id,password FROM users ORDER BY id')).rows;
  seed();
  const after=(await pool.query('SELECT (SELECT count(*) FROM users) users,(SELECT count(*) FROM products) products,(SELECT count(*) FROM operations) operations,(SELECT count(*) FROM audit) audit')).rows[0];assert.deepEqual(after,before);assert.deepEqual((await pool.query('SELECT id,password FROM users ORDER BY id')).rows,credentials);
  const xoja=()=>{const p=spawnSync(process.execPath,['apps/api/dist/seed-xoja.js'],{env,encoding:'utf8'});assert.equal(p.status,0,p.stderr);};
  xoja();const meatBefore=(await pool.query("SELECT (SELECT count(*) FROM products WHERE group_id IN (SELECT id FROM groups WHERE name LIKE 'XO’JA · %') AND kind='finished') products,(SELECT count(*) FROM operations) operations,(SELECT count(*) FROM audit) audit")).rows[0];assert.equal(Number(meatBefore.products),30);
  assert.equal((await pool.query("SELECT count(*) FROM products WHERE group_id IN (SELECT id FROM groups WHERE name LIKE 'XO’JA · %') AND kind='finished' AND sale_price>0")).rows[0].count,'30');
  xoja();const meatAfter=(await pool.query("SELECT (SELECT count(*) FROM products WHERE group_id IN (SELECT id FROM groups WHERE name LIKE 'XO’JA · %') AND kind='finished') products,(SELECT count(*) FROM operations) operations,(SELECT count(*) FROM audit) audit")).rows[0];assert.deepEqual(meatAfter,meatBefore);
 }finally{await pool.end();await database.cleanup();}
});

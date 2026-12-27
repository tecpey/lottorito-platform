import { Client } from 'pg';
const ROLE = 'lot_cccccccccccc4ccc8ccccccccccccccc_affiliate_agent';
const s = new Client({ host:'localhost', port:5432, user:'postgres', password:'scramadminpw123', database:'staging' });
await s.connect();
const objs = (await s.query(`
  SELECT sd.objid,
         CASE WHEN c.oid IS NOT NULL THEN 'pg_class ' || c.oid
              WHEN p.oid IS NOT NULL THEN 'pg_proc ' || p.oid
              ELSE 'pg_namespace ' || sd.objid END AS target
    FROM pg_shdepend sd
    LEFT JOIN pg_class c ON c.oid = sd.objid
    LEFT JOIN pg_proc p ON p.oid = sd.objid
   WHERE sd.refobjid = (SELECT oid FROM pg_roles WHERE rolname=$1) AND sd.deptype='a'`, [ROLE])).rows;
for (const o of objs) {
  await s.query(`REVOKE ALL ON ${o.target} FROM "${ROLE}"`);
}
console.log('explicit REVOKE done for', objs.length, 'objects');
const left = await s.query("SELECT count(*) n FROM pg_shdepend WHERE refobjid=(SELECT oid FROM pg_roles WHERE rolname=$1) AND deptype='a'", [ROLE]);
console.log('remaining:', left.rows[0].n);
await s.end();
if (Number(left.rows[0].n) === 0) {
  const c = new Client({ host:'localhost', port:5432, user:'postgres', password:'scramadminpw123', database:'postgres' });
  await c.connect();
  await c.query(`DROP ROLE IF EXISTS "${ROLE}"`);
  console.log('role dropped');
  await c.end();
}

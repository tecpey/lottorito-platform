import { Client } from 'pg';
const ROLE = 'lot_cccccccccccc4ccc8ccccccccccccccc_affiliate_agent';
const s = new Client({ host:'localhost', port:5432, user:'postgres', password:'scramadminpw123', database:'staging' });
await s.connect();
const rows = (await s.query(`
  SELECT sd.objid, sd.classid,
         COALESCE(c.relname, p.proname, ns.nspname) AS name,
         n.nspname AS sch,
         CASE WHEN c.oid IS NOT NULL THEN 'table'
              WHEN p.oid IS NOT NULL THEN 'function'
              ELSE 'schema' END AS kind
    FROM pg_shdepend sd
    LEFT JOIN pg_class c ON c.tableoid = sd.classid AND c.oid = sd.objid
    LEFT JOIN pg_proc p ON p.tableoid = sd.classid AND p.oid = sd.objid
    LEFT JOIN pg_namespace ns ON ns.tableoid = sd.classid AND ns.oid = sd.objid
    LEFT JOIN (SELECT oid, nspname, 0::oid AS tableoid FROM pg_namespace) n ON n.oid = COALESCE(c.relnamespace, p.pronamespace, ns.nspowner)
   WHERE sd.refobjid = (SELECT oid FROM pg_roles WHERE rolname=$1) AND sd.deptype='a'`, [ROLE])).rows;
for (const o of rows) {
  const qname = `"${o.sch}"."${o.name}"`;
  if (o.kind === 'table') await s.query(`REVOKE ALL ON TABLE ${qname} FROM "${ROLE}"`);
  else if (o.kind === 'function') await s.query(`REVOKE ALL ON FUNCTION ${qname} FROM "${ROLE}"`).catch(()=>{});
  else await s.query(`REVOKE ALL ON SCHEMA ${qname} FROM "${ROLE}"`);
}
console.log('revoked', rows.length);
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

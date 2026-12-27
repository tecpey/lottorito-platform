#!/usr/bin/env node
/**
 * Staging migration runner — applies platform/db/migrations in filename
 * order, tracked in a marker table (same discipline as the test harnesses).
 * Idempotent: re-running skips already-applied migrations.
 *
 * Usage: DATABASE_URL=postgres://... node deploy/migrate.mjs
 */
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { Client } = require(join("..", "platform", "node_modules", "pg"));
import { readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const MIG_DIR = join(HERE, "..", "platform", "db", "migrations");

const REQUIRED_SCHEMAS = ["platform", "app_data"];

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("migrate: DATABASE_URL is required");
  process.exit(1);
}

const client = new Client({ connectionString: url });
await client.connect();

try {
  for (const s of REQUIRED_SCHEMAS) {
    await client.query(`CREATE SCHEMA IF NOT EXISTS ${s}`);
  }
  await client.query(
    `CREATE TABLE IF NOT EXISTS public.schema_migrations (
       id text PRIMARY KEY,
       applied_at timestamptz NOT NULL DEFAULT clock_timestamp())`);

  const applied = new Set(
    (await client.query("SELECT id FROM public.schema_migrations")).rows.map(r => r.id));

  const files = readdirSync(MIG_DIR)
    .filter(f => f.endsWith(".sql"))
    .sort(); // V01...V31 lexical order == numeric order here (zero-padded not needed: V1..V9 < V10..: WRONG — sort numerically)

  // numeric ordering by the leading V<number>
  files.sort((a, b) => {
    const na = parseInt(a.match(/^V(\d+)/)?.[1] ?? "0", 10);
    const nb = parseInt(b.match(/^V(\d+)/)?.[1] ?? "0", 10);
    return na - nb || a.localeCompare(b);
  });

  let ran = 0;
  for (const f of files) {
    if (applied.has(f)) continue;
    process.stdout.write(`applying ${f} ... `);
    try {
      await client.query("BEGIN");
      await client.query(readFileSync(join(MIG_DIR, f), "utf8"));
      await client.query("INSERT INTO public.schema_migrations (id) VALUES ($1)", [f]);
      await client.query("COMMIT");
      console.log("OK");
      ran++;
    } catch (e) {
      await client.query("ROLLBACK");
      console.log("FAILED");
      console.error(String(e).slice(0, 400));
      process.exit(2);
    }
  }
  const done = (await client.query("SELECT count(*)::int AS n FROM public.schema_migrations")).rows[0].n;
  console.log(`migrate: applied ${ran}, total recorded ${done} — DONE`);
} finally {
  await client.end();
}

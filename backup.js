import { neon } from '@neondatabase/serverless'
import { writeFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
const sql = neon(process.env.DATABASE_URL)
const tables = (
  await sql`select tablename from pg_tables where schemaname='public'`
)
  .map((x) => x.tablename)
  .filter((n) => /^(demo|store)_[a-z]+$/.test(n) && !n.endsWith('sessions'))
const rows = await sql.transaction(
  tables.map((t) => sql.query('select * from ' + t)),
  { isolationLevel: 'RepeatableRead', readOnly: true },
)
console.log(tables.map((t, i) => [t, rows[i].length]))
writeFileSync(
  '../market-private-' + Date.now() + '.json.gz',
  gzipSync(
    JSON.stringify(Object.fromEntries(tables.map((t, i) => [t, rows[i]]))),
  ),
  { mode: 0o600 },
)

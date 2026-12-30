import { neon } from '@neondatabase/serverless'
import { randomBytes, scryptSync, createHash } from 'node:crypto'
import { categories, products } from './catalog.js'
import { quote } from './pricing.js'
export const token = () => randomBytes(32).toString('hex')
export const digest = (s) => createHash('sha256').update(s).digest('hex')
export function hash(s, salt = token()) {
  return salt + ':' + scryptSync(s, salt, 64).toString('hex')
}
const names = [
  'products',
  'categories',
  'users',
  'orders',
  'promos',
  'history',
  'notifications',
  'sessions',
  'payments',
  'media',
]
const sql = process.env.DATABASE_URL ? neon(process.env.DATABASE_URL) : null
const space =
  process.env.MARKET_SPACE || (process.env.VERCEL ? 'store' : 'demo')
if (!['demo', 'qa', 'store', 'staging'].includes(space))
  throw Error('Invalid namespace')
const tbl = (n) => space + '_' + n
// Shlomi's published details, used until the owner first saves the settings.
const storeDetails = {
  phone: '050-8371837',
  whatsapp: '050-8371837',
  address: 'דבורה הנביאה 121, תל אביב',
  hours: 'ראשון עד חמישי 6:00–19:00 · שישי 7:00–13:00',
  deliveryHours: 'ראשון עד חמישי 7:00–17:00 · שישי 8:00–11:00',
  zones: 'המרכז, גוש דן, השרון, השפלה',
}
export async function setup() {
  const db = {
    products,
    categories,
    settings: {
      fee: 20,
      minimum: 0,
      free: 250,
      zones: '',
      address: '',
      phone: '',
      email: '',
      whatsapp: '',
      hours: '',
      about: '',
      banners: [],
    },
    users: [
      {
        id: 1,
        email: ['store', 'staging'].includes(space)
          ? 'owner@shlomi.invalid'
          : 'owner@example.invalid',
        role: 'owner',
        pass: hash(
          ['store', 'staging'].includes(space)
            ? process.env.STORE_OWNER_PASSWORD
            : process.env.ADMIN_PASSWORD,
        ),
        name: 'Admin',
        date: Date.now(),
      },
    ],
    promos: [],
    orders: [],
  }
  if (!['store', 'staging'].includes(space)) {
    db.users.push({
      id: 2,
      email: 'demo@example.invalid',
      role: 'customer',
      pass: hash(process.env.DEMO_PASSWORD),
      name: 'דנה לוי',
      date: Date.now() - 8000000000,
    })
    db.promos = [
      {
        id: 1,
        code: 'MARKET10',
        kind: 'percent',
        value: 10,
        active: true,
        limit: 100,
        used: 0,
      },
    ]
    for (let i = 0; i < 54; i++) {
      let index = i % 6,
        cart = { [1 + (i % 14)]: 3, [21 + (i % 20)]: 2, [61 + (i % 10)]: 1 }
      db.orders.push({
        ...quote(db, cart, !!(i % 2)),
        id: 10001 + i,
        user: index ? 0 : 2,
        name: [
          'דנה לוי',
          'עידו כהן',
          'נטע אור',
          'רוני גל',
          'אדם בר',
          'ליאור טל',
        ][index],
        email: index
          ? 'shopper' + index + '@example.invalid'
          : 'demo@example.invalid',
        phone: '',
        date: Date.now() - i * i * 5400000,
        status: i < 5 ? i : 5,
      })
    }
  } else {
    db.products = []
    db.categories = categories
    db.settings = {
      ...db.settings,
      fee: 0,
      free: 0,
      accepting: false,
      terms: '',
      cash: true,
      revision: 1,
    }
  }
  await sql.query(
    'create table if not exists ' +
      tbl('settings') +
      ' (id int primary key, rev bigint default 1, data jsonb not null)',
  )
  for (const n of names)
    await sql.query(
      'create table if not exists ' +
        tbl(n) +
        ' (id text primary key, data jsonb not null)',
    )
  if ((await sql.query('select id from ' + tbl('settings'))).length) return
  await sql.transaction([
    sql.query('insert into ' + tbl('settings') + '(id,data) values(1,$1)', [
      JSON.stringify(db.settings),
    ]),
    ...names.map((n) => save(n, db[n] || [])),
  ])
}
function save(n, rows) {
  return sql.query(
    'insert into ' +
      tbl(n) +
      " select value->>'id',value from jsonb_array_elements($1::jsonb) on conflict(id) do update set data=excluded.data",
    [JSON.stringify(rows)],
  )
}
export async function media(id) {
  return (
    await sql.query('select data from ' + tbl('media') + ' where id=$1', [id])
  )[0]?.data
}
// Every catalog write goes through run(), which bumps rev. An unchanged rev means
// this instance's copy is current, so repeated reads cost one small query.
const tables = names.slice(0, -1)
const recent = { history: 3000, notifications: 500 }
let cache
async function snapshot() {
  const now = (
    await sql.query('select rev from ' + tbl('settings') + ' where id=1')
  )[0]
  if (cache && now && String(cache.rev) === String(now.rev)) return cache
  cache = (
    await sql.query(
      'select rev,data as settings,' +
        tables
          .map(
            (n) =>
              `(select coalesce(jsonb_agg(data),'[]') from ${
                recent[n]
                  ? `(select data from ${tbl(n)} order by (data->>'date')::bigint desc limit ${recent[n]}) latest`
                  : tbl(n)
              }) as ${n}`,
          )
          .join(',') +
        ' from ' +
        tbl('settings') +
        ' where id=1',
    )
  )[0]
  const first = cache?.settings
  if (space === 'store' && first?.revision === 1)
    for (const [k, v] of Object.entries(storeDetails)) first[k] ||= v
  return cache
}
export async function run(fn) {
  for (let i = 0; i < 5; i++) {
    const old = await snapshot()
    const db = structuredClone(old)
    db.media = []
    db.demo = !['store', 'staging'].includes(space)
    const result = fn(db)
    let ops = []
    for (const n of names) {
      let before = new Map((old[n] || []).map((x) => [x.id, JSON.stringify(x)]))
      let rows = db[n].filter((x) => {
        let prev = before.get(x.id)
        before.delete(x.id)
        return prev !== JSON.stringify(x)
      })
      if (rows.length) ops.push(save(n, rows))
      if (before.size)
        ops.push(
          sql.query('delete from ' + tbl(n) + ' where id=any($1::text[])', [
            [...before.keys()],
          ]),
        )
    }
    if (
      !ops.length &&
      JSON.stringify(db.settings) === JSON.stringify(old.settings)
    )
      return result
    try {
      await sql.transaction([
        sql.query(
          'update ' +
            tbl('settings') +
            ' set rev=case when rev=$2 then rev+1 else rev/(rev-rev) end,data=$1 where id=1',
          [JSON.stringify(db.settings), db.rev],
        ),
        ...ops,
      ])
      return result
    } catch (e) {
      if (e.code !== '22012') throw e
    }
  }
  throw Error('retry')
}

// Keep private account data out of the public catalog.
export async function storefront(sid) {
  const db = await snapshot()
  const session = db.sessions.find((x) => x.id === sid && x.until > Date.now())
  const account = session && db.users.find((u) => u.id === session.user)
  let user = null
  if (account) {
    const { pass, ...profile } = account
    user = profile
  }
  const sold = new Map()
  for (const o of db.orders)
    if (o.status !== 6)
      for (const i of o.items) sold.set(i.id, (sold.get(i.id) || 0) + i.qty)
  return {
    settings: db.settings,
    user,
    products: db.products.filter((p) => p.active).sort((a, b) => a.id - b.id),
    categories: db.categories,
    promos: db.promos.filter(
      (p) => p.active && ['', 'MARKET10'].includes(p.code || ''),
    ),
    orders: user
      ? db.orders
          .filter((o) => o.user === user.id)
          .map(({ internal, requestKey, register, ...o }) => o)
      : [],
    popular: [...sold]
      .sort((a, b) => b[1] - a[1] || a[0] - b[0])
      .slice(0, 24)
      .map(([id]) => id),
    demo: !['store', 'staging'].includes(space),
  }
}
export async function indexes() {
  const indexes = [
    ['users', 'email', true],
    ['orders', 'user'],
    ['products', 'cat'],
    ['history', 'product'],
    ['sessions', 'user'],
  ]
  for (const [table, key, unique] of indexes)
    await sql.query(
      `create ${unique ? 'unique' : ''} index if not exists ${tbl(table)}_${key} on ${tbl(table)} ((data->>'${key}'))`,
    )
}

// Operational records (push devices, sync state) live outside run() so they never
// reach the public catalog. The table is created on demand for existing databases.
let opsReady
async function createOps() {
  try {
    await sql.query(
      `create table if not exists ${tbl('ops')} (id text primary key, data jsonb not null)`,
    )
  } catch (e) {
    // Two instances may create it at the same moment.
    if (['23505', '42P07'].includes(e.code)) return
    opsReady = null
    throw e
  }
}
const ops = () => (opsReady ??= createOps())
export async function opsGet(id) {
  await ops()
  return (
    await sql.query(`select data from ${tbl('ops')} where id=$1`, [id])
  )[0]?.data
}
export async function opsList(prefix) {
  await ops()
  return sql.query(
    `select id,data from ${tbl('ops')} where starts_with(id,$1)`,
    [prefix],
  )
}
export async function opsPut(id, data, replace = true) {
  await ops()
  await sql.query(
    `insert into ${tbl('ops')} values($1,$2) on conflict(id) do ${replace ? 'update set data=excluded.data' : 'nothing'}`,
    [id, JSON.stringify(data)],
  )
}
export async function opsDelete(id) {
  await ops()
  await sql.query(`delete from ${tbl('ops')} where id=$1`, [id])
}
// Only one caller wins the lease until it expires.
export async function lease(id, ms, now = Date.now()) {
  await ops()
  const rows = await sql.query(
    `insert into ${tbl('ops')} as o values($1,$2) on conflict(id) do update set data=excluded.data where (o.data->>'until')::bigint<=$3 returning id`,
    [id, JSON.stringify({ until: now + ms }), now],
  )
  return rows.length === 1
}
export async function staffWithRole(roles) {
  const rows = await sql.query(
    `select id from ${tbl('users')} where data->>'role'=any($1::text[])`,
    [roles],
  )
  return new Set(rows.map((r) => r.id))
}
export async function missingImages(before, limit) {
  return sql.query(
    `select id,data->>'barcode' as barcode from ${tbl('products')} where coalesce(data->>'img','')='' and data->>'barcode' ~ '^[0-9]{8,14}$' and coalesce((data->>'imgTried')::bigint,0)<$1 order by id limit $2`,
    [before, limit],
  )
}

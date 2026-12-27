import { test, before } from 'node:test'
import assert from 'node:assert/strict'
import { gunzipSync } from 'node:zlib'
import './testing/local-db.js'
Object.assign(process.env, {
  AVIV_INVENTORY_URL: 'https://register.invalid/{branch}',
  AVIV_BRANCH_ID: '1',
  AVIV_AUTH_VALUE: 'fixture',
})
const db = await import('./db.js')
const other = await import('./db.js?second-instance')
const { default: handler } = await import('./api/shop.js')
const { fetchInventory } = await import('./integrations/aviv.js')
const { applyFeed } = await import('./integrations/auto.js')
const { reportSales } = await import('./integrations/sales.js')
const { reconcilePayments } = await import('./integrations/grow.js')
const env = { ...process.env }
const row = (barcode, more) => ({
  barcode,
  name: 'מוצר ' + barcode,
  price: 9.9,
  available: 5,
  ...more,
})
const feed = (items, extra) =>
  fetchInventory({ ...env, ...extra }, async () => Response.json({ items }))
before(async () => {
  await db.setup()
  await db.indexes()
})
test('odd register rows are skipped or normalised without stopping the rest', async () => {
  const f = await feed([
    row('1'),
    row('2', { available: -3 }),
    row('3', { available: 3.7 }),
    row('4', { available: null }),
    row(''),
    row('5'),
    row('5', { price: 1 }),
    row('6', { price: 0 }),
    row('7'),
    row('7'),
  ])
  assert.deepEqual(
    [...f],
    [
      ['1', 5],
      ['2', 0],
      ['3', 3],
      ['6', 5],
      ['7', 5],
    ],
  )
  assert.equal(f.skipped, 3)
  assert.equal(f.catalog.has('6'), false)
  await assert.rejects(
    feed([row('1'), row('', {}), row('', { price: 2 })]),
    /avivError/,
  )
})
test('field names, nesting, pages, POST bodies and Hebrew CSV are read', async () => {
  const seen = []
  const f = await fetchInventory(
    {
      ...env,
      AVIV_INVENTORY_URL: 'https://register.invalid/items?p={page}',
      AVIV_BODY: '{"store":"{branch}","page":{page}}',
    },
    async (url, o) => {
      const page = Number(url.searchParams.get('p'))
      seen.push([o.method, JSON.parse(o.body)])
      return Response.json({
        ok: 1,
        data: {
          list:
            page < 3
              ? [
                  {
                    ItemBarcode: '0' + page,
                    Item_Name: 'A',
                    Price: '3.50',
                    Qty: '4',
                  },
                ]
              : [],
        },
      })
    },
  )
  assert.deepEqual([...f.keys()], ['01', '02'])
  assert.equal(f.catalog.get('01').price, 3.5)
  assert.deepEqual(seen[1], ['POST', { store: '1', page: 2 }])
  const hebrew = (s) =>
    Uint8Array.from(s, (c) => {
      const n = c.charCodeAt(0)
      return n > 1000 ? n - 0x5d0 + 0xe0 : n
    })
  const csv = await fetchInventory(
    env,
    async () =>
      new Response(hebrew('ברקוד,שם,מחיר,מלאי\r\n0123,חלב,7.10,6\r\n')),
  )
  assert.deepEqual(csv.catalog.get('0123'), {
    barcode: '0123',
    name: 'חלב',
    price: 7.1,
    stock: 6,
  })
})
test('thousands of new products arrive in one run and reach shoppers compressed', async () => {
  const cat = await db.run((d) => d.categories[8].id)
  const f = await feed(
    Array.from({ length: 4000 }, (_, i) => row(String(7290000000000 + i))),
  )
  const r = await db.run((d) => applyFeed(d, f, { cat, publish: true }))
  assert.equal(r.created, 4000)
  const headers = {}
  let body
  await handler(
    {
      method: 'POST',
      headers: {
        'x-market': '1',
        'content-type': 'application/json',
        'accept-encoding': 'gzip, br',
      },
      socket: {},
      body: { action: 'init' },
    },
    { setHeader: (k, v) => (headers[k] = v), end: (b) => (body = b) },
  )
  assert.equal(headers['Content-Encoding'], 'gzip')
  assert.equal(JSON.parse(gunzipSync(body)).products.length, 4000)
})
test('a cached instance sees changes made by another instance', async () => {
  const id = (await db.storefront('')).products[0].id
  await other.run((d) => (d.products.find((p) => p.id === id).price = 77))
  assert.equal(
    (await db.storefront('')).products.find((p) => p.id === id).price,
    77,
  )
  await Promise.all(
    [db, other, db, other].map((x) =>
      x.run((d) => d.products.find((p) => p.id === id).stock++),
    ),
  )
  assert.equal(
    (await other.storefront('')).products.find((p) => p.id === id).stock,
    9,
  )
})
const addOrder = (o) =>
  db.run((d) => {
    const p = d.products[0]
    p.stock = 5
    d.orders.push({
      date: Date.now(),
      status: 0,
      total: 9.9,
      payment: 'pickup',
      items: [{ id: p.id, barcode: p.barcode, n: p.n, qty: 2, net: 9.9 }],
      ...o,
    })
    return p.id
  })
const order = (id) => db.run((d) => d.orders.find((o) => o.id === id))
test('web sales reach the register once, retry, and are cancelled', async () => {
  const sales = { ...env, AVIV_SALES_URL: 'https://register.invalid/sales' }
  assert.equal(await reportSales(env), null, 'off without an address')
  const sent = []
  let up = false
  const go = async () => {
    await db.opsDelete('salesLease')
    return reportSales(sales, async (_, o) => {
      sent.push(JSON.parse(o.body))
      assert.equal(o.headers['Idempotency-Key'], sent.at(-1).id)
      return new Response('', { status: up ? 200 : 500 })
    })
  }
  await addOrder({ id: 1, date: Date.now() - 86400000 })
  await go()
  assert.equal(sent.length, 0, 'older orders are not sent')
  await addOrder({ id: 2, date: Date.now() + 1000 })
  await addOrder({
    id: 3,
    date: Date.now() + 1000,
    payment: 'grow',
    paymentStatus: 'pending',
  })
  assert.equal((await go()).failed, 1)
  up = true
  assert.equal((await go()).sent, 1)
  await go()
  assert.deepEqual(
    sent.map((m) => m.id),
    ['web-2-sale', 'web-2-sale'],
  )
  assert.equal(sent[1].items[0].quantity, 2)
  await db.run((d) => (d.orders.find((o) => o.id === 2).status = 6))
  await go()
  await go()
  assert.deepEqual(
    sent.slice(2).map((m) => m.id),
    ['web-2-cancel'],
  )
})
test('lost payment callbacks are recovered and abandoned checkouts free stock', async () => {
  await db.run((d) => (d.orders.find((o) => o.id === 3).status = 6))
  const old = Date.now() - 3 * 3600000
  let product
  for (const id of [11, 12, 13]) {
    product = await addOrder({
      id,
      date: old,
      payment: 'grow',
      paymentStatus: 'pending',
    })
    await db.run((d) =>
      d.payments.push({ id: 'p' + id, secret: 's' + id, order: id }),
    )
  }
  const alerts = []
  const send = async (method, v) => {
    if (method === 'approveTransaction') return
    if (v.processId === 'p13') throw Error('growError')
    return {
      processId: v.processId,
      processToken: v.processToken,
      transactions:
        v.processId === 'p11'
          ? [
              {
                transactionId: '9',
                transactionToken: 'k',
                statusCode: '2',
                sum: '9.90',
              },
            ]
          : [],
    }
  }
  const alert = async (o) => alerts.push(o.id)
  assert.deepEqual(await reconcilePayments(send, undefined, alert), {
    paid: 1,
    expired: 1,
  })
  assert.equal((await order(11)).paymentStatus, 'paid')
  assert.deepEqual(
    [(await order(12)).status, (await order(12)).paymentStatus],
    [6, 'failed'],
  )
  assert.equal((await order(13)).paymentStatus, 'pending', 'unclear: untouched')
  assert.deepEqual(alerts, [11])
  assert.equal(
    await db.run((d) => d.products.find((p) => p.id === product).stock),
    7,
  )
  assert.equal((await reconcilePayments(send, undefined, alert)).paid, 0)
})

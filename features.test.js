import { test, before } from 'node:test'
import assert from 'node:assert/strict'
import './testing/local-db.js'
process.env.AVIV_INVENTORY_URL = 'https://register.invalid/{branch}'
process.env.AVIV_BRANCH_ID = '1'
process.env.AVIV_AUTH_VALUE = 'fixture'
process.env.AVIV_MAP_JSON = '{"name":"name","price":"price","category":"group"}'
const db = await import('./db.js')
const { default: handler } = await import('./api/shop.js')
const { tick } = await import('./integrations/auto.js')
const { findImage } = await import('./integrations/images.js')
const push = await import('./integrations/push.js')
const photo =
  'https://images.openfoodfacts.org/images/products/729/000/006/6318/front_he.29.400.jpg'
let items,
  lookups = 0,
  imagesDown = false
global.fetch = async (input) => {
  const url = new URL(input)
  if (url.hostname === 'register.invalid')
    return items ? Response.json({ items }) : new Response('', { status: 500 })
  lookups++
  if (imagesDown) return new Response('', { status: 503 })
  if (url.pathname.includes('7290000066318'))
    return Response.json({ product: { image_front_url: photo } })
  return new Response('{}', { status: 404 })
}
async function api(action, value, cookie = '', table) {
  let status = 200,
    data,
    set
  const res = {
    setHeader: (k, v) => k === 'Set-Cookie' && (set = v.split(';')[0]),
    status: (n) => ((status = n), res),
    json: (d) => (data = d),
  }
  await handler(
    {
      method: 'POST',
      headers: { 'x-market': '1', 'content-type': 'application/json', cookie },
      socket: { remoteAddress: 'test' },
      body: { action, value, table },
    },
    res,
  )
  return { status, data, cookie: set }
}
const products = () => db.run((d) => d.products)
const again = async () => (await db.opsDelete('tick'), tick())
const device = (name) => ({
  endpoint: 'https://fcm.googleapis.com/fcm/send/' + name,
  keys: { p256dh: 'B'.repeat(87), auth: 'a'.repeat(22) },
})
let owner, customer
before(async () => {
  await db.setup()
  await db.indexes()
  owner = (
    await api('login', {
      email: 'owner@shlomi.invalid',
      password: process.env.STORE_OWNER_PASSWORD,
    })
  ).cookie
  customer = (
    await api('register', {
      name: 'Dana',
      email: 'dana@example.invalid',
      password: 'customer-pass',
    })
  ).cookie
})
test('operations require the right role', async () => {
  for (const a of [
    'pushKey',
    'subscribe',
    'pushTest',
    'autoState',
    'autoConfig',
    'findImage',
    'findImages',
  ])
    for (const cookie of ['', customer])
      assert.equal((await api(a, {}, cookie)).status, 403, a)
  assert.equal(
    (
      await api(
        'autoConfig',
        { auto: true, publish: true, images: true, cat: 0 },
        owner,
      )
    ).status,
    400,
  )
})
test('sync is off until enabled', async () => {
  items = [{ barcode: '7290000066318', available: 8, name: 'במבה', price: 5.9 }]
  await again()
  assert.equal((await products()).length, 0)
})
test('new register product is published with stock, category and photo', async () => {
  const cat = await db.run((d) => d.categories[8].id)
  assert.equal(
    (
      await api(
        'autoConfig',
        { auto: true, publish: true, images: true, cat },
        owner,
      )
    ).status,
    200,
  )
  items = [
    { barcode: '7290000066318', available: 8, name: 'במבה', price: 5.9 },
    {
      barcode: '7290000000019',
      available: 2,
      name: 'חלב',
      price: 7,
      group: 'מוצרי חלב',
    },
  ]
  await again()
  const [a, b] = ['7290000066318', '7290000000019']
  const rows = await products()
  const bamba = rows.find((p) => p.barcode === a),
    milk = rows.find((p) => p.barcode === b)
  assert.deepEqual(
    [bamba.active, bamba.stock, bamba.price, bamba.img, bamba.cat],
    [true, 8, 5.9, photo, cat],
  )
  assert.equal(
    milk.cat,
    await db.run((d) => d.categories.find((c) => c.n[0] === 'מוצרי חלב').id),
  )
  assert.equal(milk.img, '')
  const n = lookups
  await again()
  assert.equal(lookups, n, 'a missing photo is not requested on every run')
  const shop = (await api('init')).data
  assert.equal(shop.products.length, 2)
  assert.ok(!JSON.stringify(shop).includes('privateKey'))
})
test('register changes update price, stock and name but keep shop translations', async () => {
  await db.run((d) => {
    const p = d.products.find((p) => p.barcode === '7290000066318')
    p.n[1] = 'Bamba'
    p.sale = 5
  })
  items = [
    { barcode: '7290000066318', available: 3, name: 'במבה אסם', price: 4.5 },
  ]
  await again()
  const rows = await products()
  const p = rows.find((p) => p.barcode === '7290000066318')
  assert.deepEqual(
    [p.stock, p.price, p.sale, p.n[0], p.n[1]],
    [3, 4.5, 0, 'במבה אסם', 'Bamba'],
  )
  assert.equal(
    rows.find((p) => p.barcode === '7290000000019').stock,
    2,
    'missing row untouched',
  )
})
test('only one concurrent run and failures are recorded', async () => {
  await db.opsDelete('tick')
  const runs = await Promise.all([tick(), tick(), tick()])
  assert.equal(runs.filter(Boolean).length, 1)
  items = null
  await again()
  assert.equal((await db.opsGet('sync')).error, 'avivError')
  assert.equal((await products()).length, 2)
})
test('image source outage and untrusted URLs', async () => {
  imagesDown = true
  await assert.rejects(findImage('7290000000019'))
  imagesDown = false
  assert.equal(
    await findImage('7290000000019', async () =>
      Response.json({
        product: { image_front_url: 'https://evil.invalid/a.jpg' },
      }),
    ),
    '',
  )
  assert.equal((await api('findImage', { barcode: '../x' }, owner)).status, 400)
})
test('push reaches only order staff and removes dead devices', async () => {
  for (const endpoint of [
    'http://fcm.googleapis.com/x',
    'https://localhost/x',
    'https://fcm.googleapis.com.evil.invalid/x',
  ])
    assert.equal(
      (await api('subscribe', { ...device('x'), endpoint }, owner)).status,
      400,
    )
  assert.equal(
    (await api('pushKey', {}, owner)).data,
    (await api('pushKey', {}, owner)).data,
  )
  assert.equal((await api('subscribe', device('good'), owner)).status, 200)
  await api('subscribe', device('gone'), owner)
  const cid = await db.run((d) => d.users.find((u) => u.role === 'customer').id)
  await push.subscribe(cid, device('customer'))
  const seen = []
  const send = async (s) => {
    seen.push(s.endpoint.split('/').pop())
    if (s.endpoint.endsWith('gone'))
      throw Object.assign(Error(), { statusCode: 410 })
  }
  assert.equal(await push.pushStaff({ title: 'x' }, { send }), 1)
  assert.deepEqual(seen.sort(), ['gone', 'good'])
  assert.equal((await db.opsList('push:')).length, 2)
})
test('a new cash order alerts once and survives a push failure', async () => {
  const p = (await products())[0]
  await db.run((d) =>
    Object.assign(d.settings, {
      accepting: true,
      phone: '0500000000',
      address: 'x',
      terms: 'x',
      cash: true,
    }),
  )
  const s = (await api('init')).data.settings
  const cart = { [p.id]: 1 }
  const total = (await api('quote', { cart, delivery: false })).data.total
  const value = {
    key: crypto.randomUUID(),
    agreed: 'on',
    revision: s.revision,
    cart,
    delivery: false,
    total,
    payment: 'pickup',
    name: 'Dana Test',
    phone: '0500000001',
    email: 'a@example.invalid',
  }
  const errors = []
  const log = console.error
  console.error = (...x) => errors.push(x)
  const r = await api('order', value)
  assert.equal(r.status, 200, JSON.stringify(r.data))
  const n = errors.length
  assert.equal(n, 1, 'one alert attempted on the invalid fixture device')
  assert.equal((await api('order', value)).data.id, r.data.id)
  console.error = log
  assert.equal(errors.length, n, 'a repeated request does not alert again')
  const text = JSON.stringify(push.orderMessage(r.data))
  assert.ok(!text.includes('Dana') && !text.includes('0500000001'))
})

import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
if (process.env.MARKET_SPACE !== 'staging') throw Error('Use staging only')
process.env.SITE_URL = 'https://example.invalid'
process.env.GROW_MODE = 'sandbox'
process.env.AVIV_INVENTORY_URL = 'https://example.invalid/{branch}'
process.env.AVIV_MAP_JSON = '{"name":"name","price":"price"}'
for (let k of [
  'GROW_USER_ID',
  'GROW_PAGE_CODE',
  'AVIV_AUTH_VALUE',
  'AVIV_BRANCH_ID',
])
  process.env[k] = randomUUID()
const { default: handler } = await import('./api/shop.js')
const { default: callback } = await import('./api/grow.js')
const original = global.fetch
let quantity = 9
const barcode = randomUUID(),
  tx = {
    processId: String(Date.now()),
    processToken: randomUUID(),
    transactionToken: randomUUID(),
    transactionId: String(Date.now()),
    sum: '15.50',
    statusCode: '2',
  }
let acks = 0
global.fetch = async (url, opts) => {
  if (String(url).startsWith('https://example.invalid/'))
    return Response.json({
      items: [
        { name: 'QA fixture', price: 15.5, available: quantity, barcode },
      ],
    })
  if (String(url).startsWith('https://sandbox.meshulam.co.il/')) {
    const action = String(url).split('/').pop()
    if (action === 'createPaymentProcess') {
      assert.equal(opts.body.get('sum'), tx.sum)
      return Response.json({
        status: 1,
        data: {
          processId: tx.processId,
          processToken: tx.processToken,
          url: 'https://sandbox.meshulam.co.il/far',
        },
      })
    }
    if (action === 'getPaymentProcessInfo')
      return Response.json({
        status: 1,
        data: {
          processId: tx.processId,
          processToken: tx.processToken,
          transactions: [tx],
        },
      })
    assert.equal(action, 'approveTransaction')
    acks++
    return Response.json({ status: 1 })
  }
  return original(url, opts)
}
let cookie = ''
async function request(action, value, table, expected = 200) {
  let response,
    code = 200
  const req = {
    headers: { 'content-type': 'application/json', 'x-market': '1', cookie },
    method: 'POST',
    body: { action, value, table },
    socket: { remoteAddress: 'localhost' },
  }
  await handler(req, {
    setHeader(k, v) {
      if (k === 'Set-Cookie') cookie = v.split(';')[0]
    },
    json(data) {
      response = data
    },
    status(n) {
      code = n
      return this
    },
  })
  assert.equal(code, expected, action + ' ' + response?.error)
  return response
}
await request('login', {
  staff: true,
  email: 'owner@shlomi.invalid',
  password: process.env.STORE_OWNER_PASSWORD,
})
const plan = await request('syncPreview')
assert.equal(plan.drafts.length, 1)
await request('importDrafts', { cat: 1, hash: plan.hash })
const p = (await request('admin')).products.find((x) => x.barcode === barcode)
assert(p && !p.active)
await request(
  'save',
  { ...p, active: true, previousStock: p.stock },
  'products',
)
const { settings } = await request('admin')
await request('settings', {
  ...settings,
  phone: '0500000000',
  address: 'QA',
  terms: 'QA TERMS',
  cash: true,
  accepting: true,
})
quantity = 8
const check = await request('syncPreview')
quantity = 7
await request('syncApply', { hash: check.hash }, null, 400)
const refreshed = await request('syncPreview')
await request('syncApply', { hash: refreshed.hash })
const catalog = await request('init')
assert.equal(catalog.products.find((x) => x.id === p.id).stock, 7)
const order = await request('order', {
  key: randomUUID(),
  cart: { [p.id]: 1 },
  name: 'Test Buyer',
  phone: '0500000000',
  email: 'test@example.invalid',
  delivery: false,
  total: 15.5,
  payment: 'grow',
  agreed: 'on',
  revision: catalog.settings.revision,
})
assert(order.redirect && !order.processToken)
assert.equal((await request('syncPreview')).blocked, 1)
assert.equal(
  (await request('admin')).orders.find((o) => o.id === order.id).paymentStatus,
  'pending',
)
for (const multipart of [true, false]) {
  let form = multipart ? new FormData() : new URLSearchParams()
  for (let [k, v] of Object.entries(tx)) form.set('data[' + k + ']', v)
  const r = new Response(form)
  const payload = Buffer.from(await r.arrayBuffer())
  const req = {
    headers: { 'content-type': r.headers.get('content-type') },
    method: 'POST',
    body: multipart ? undefined : form.toString(),
    async *[Symbol.asyncIterator]() {
      yield payload
    },
  }
  let status
  await callback(req, {
    setHeader() {},
    status(k) {
      status = k
      return this
    },
    json() {},
    end() {},
  })
  assert.equal(status, 200)
}
assert.equal(acks, 1)
assert.equal(
  (await request('admin')).orders.find((o) => o.id === order.id).paymentStatus,
  'paid',
)
console.log(
  'Staging passed: Aviv draft, conflict, stock, open reservation, Grow redirect, two callback encodings, one payment',
)

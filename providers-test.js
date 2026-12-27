import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
if (process.env.MARKET_SPACE !== 'staging') throw Error('Use staging only')
process.env.SITE_URL = 'https://example.invalid'
process.env.PAYPAL_MODE = 'sandbox'
process.env.AVIV_INVENTORY_URL = 'https://example.invalid/{branch}'
process.env.AVIV_MAP_JSON = '{"name":"name","price":"price"}'
for (let k of [
  'PAYPAL_CLIENT_ID',
  'PAYPAL_CLIENT_SECRET',
  'AVIV_AUTH_VALUE',
  'AVIV_BRANCH_ID',
])
  process.env[k] = randomUUID()
const { fakePaypal } = await import('./testing/fake-paypal.js')
const { default: handler } = await import('./api/shop.js')
const { default: callback } = await import('./api/paypal.js')
const original = global.fetch
let quantity = 9
const barcode = randomUUID()
const paypal = fakePaypal()
global.fetch = async (url, opts) => {
  if (String(url).startsWith('https://example.invalid/'))
    return Response.json({
      items: [
        { name: 'QA fixture', price: 15.5, available: quantity, barcode },
      ],
    })
  if (new URL(url).hostname === 'api-m.sandbox.paypal.com')
    return paypal.fetch(url, opts)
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
  payment: 'paypal',
  agreed: 'on',
  revision: catalog.settings.revision,
})
assert(new URL(order.redirect).hostname.endsWith('paypal.com'))
assert.equal((await request('syncPreview')).blocked, 1)
assert.equal(
  (await request('admin')).orders.find((o) => o.id === order.id).paymentStatus,
  'pending',
)
const [payment] = paypal.orders.values()
assert.equal(payment.purchase_units[0].amount.value, '15.50')
assert.equal(
  (await request('paymentState', { ref: order.ref })).paymentStatus,
  'pending',
)
payment.status = 'APPROVED'
for (const id of [payment.id, payment.id, 'UNKNOWN']) {
  let status
  const res = {
    setHeader() {},
    status: (n) => ((status = n), res),
    json() {},
    end() {},
  }
  await callback({ method: 'POST', body: { resource: { id } } }, res)
  assert.equal(status, 200)
}
assert.equal(paypal.captures, 1)
assert.equal(
  (await request('paymentState', { ref: order.ref })).paymentStatus,
  'paid',
)
assert.equal(
  (await request('admin')).orders.find((o) => o.id === order.id).paymentStatus,
  'paid',
)
await request('status', { id: order.id, status: 6 }, null, 400)
payment.purchase_units[0].payments.captures[0].status = 'REFUNDED'
await request('status', { id: order.id, status: 6 })
assert.equal(
  (await request('admin')).orders.find((o) => o.id === order.id).status,
  6,
)
console.log(
  'Staging passed: Aviv draft, conflict, stock, open reservation, PayPal redirect, one capture, refund before cancellation',
)

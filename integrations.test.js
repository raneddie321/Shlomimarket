import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fetchInventory, planInventory } from './integrations/aviv.js'
import {
  growReady,
  verifyPayment,
  receivePayment,
  createPayment,
} from './integrations/grow.js'
const env = {
  AVIV_INVENTORY_URL: 'https://example.invalid/{branch}/inventory',
  AVIV_BRANCH_ID: 'Q',
  AVIV_AUTH_VALUE: 'fixture',
  AVIV_MAP_JSON:
    '{"rows":"data.list","barcode":"ean","stock":"available","branch":"site"}',
}
const fetchRows = (items) =>
  fetchInventory(env, async (url, opts) => {
    assert.equal(url.pathname, '/Q/inventory')
    assert.equal(opts.headers.Authorization, 'fixture')
    return Response.json({ data: { list: items } })
  })
test('inventory maps barcodes retaining leading zero, filters branches, protects active orders', async () => {
  const feed = await fetchRows([
    { site: 'Q', ean: '012', available: 7 },
    { site: 'X', ean: '012', available: 9 },
    { site: 'Q', ean: '458', available: 5 },
  ])
  const d = {
    orders: [{ status: 0, items: [{ id: 2 }] }],
    products: [
      { id: 1, stock: 4, barcode: '012' },
      { id: 2, stock: 9, barcode: '458' },
    ],
  }
  const plan = planInventory(d, feed)
  assert.equal(plan.blocked, 1)
  assert.deepEqual(plan.changes, [{ id: 1, from: 4, to: 7, barcode: '012' }])
  d.products[0].stock = 3
  assert.notEqual(plan.hash, planInventory(d, feed).hash)
})
test('inventory rejects malformed, empty, ambiguous or fractional data', async () => {
  for (const rows of [
    [],
    [{ site: 'Q', ean: '1', available: 1.2 }],
    [{ site: 'Q', ean: '1', available: null }],
    [
      { site: 'Q', ean: '1', available: 1 },
      { site: 'Q', ean: '1', available: 9 },
    ],
  ]) {
    await assert.rejects(fetchRows(rows), /avivError/)
  }
})
const tx = {
  transactionId: '3',
  transactionToken: 'fixture',
  processId: '44',
  processToken: 'mock',
  sum: '42.50',
  statusCode: '2',
}
const db = {
  payments: [{ id: '44', order: 1, secret: 'mock' }],
  orders: [{ id: 1, payment: 'grow', total: 42.5, status: 0 }],
  notifications: [],
}
let count = 0
async function send(method, args) {
  if (method === 'approveTransaction') {
    assert.equal(args.processToken, tx.processToken)
    count++
    return
  }
  assert.equal(method, 'getPaymentProcessInfo')
  return { processId: '44', processToken: 'mock', transactions: [tx] }
}
test('Grow unavailable without credentials, prevents sandbox in store', () => {
  assert.equal(growReady({}), false)
  assert.equal(
    growReady({
      GROW_MODE: 'sandbox',
      MARKET_SPACE: 'store',
      GROW_USER_ID: 'test',
      GROW_PAGE_CODE: 'test',
      SITE_URL: 'https://example.invalid',
    }),
    false,
  )
})
test('hosted payment redirects only to provider', async () => {
  process.env.SITE_URL = 'https://example.invalid'
  const order = { id: 1, total: 42.5, phone: '0000000000' }
  await assert.rejects(
    createPayment(order, async () => ({
      ...tx,
      url: 'https://example.invalid',
    })),
    /growError/,
  )
  const record = await createPayment(order, async (m, b) => {
    assert.equal(b.sum, '42.50')
    assert.equal(b.notifyUrl, 'https://example.invalid/api/grow')
    return { ...tx, url: 'https://sandbox.meshulam.co.il/far' }
  })
  assert.equal(record.id, '44')
})
test('reject forged amount, status and transaction token', async () => {
  for (let change of [
    { transactionToken: 'bad' },
    { sum: 43 },
    { statusCode: '1' },
    { processToken: 'bad' },
  ])
    await assert.rejects(
      verifyPayment(db.payments[0], db.orders[0], { ...tx, ...change }, send),
      /denied/,
    )
})
test('duplicate callback has one payment and acknowledgment', async () => {
  await receivePayment(tx, send, (f) => f(db))
  await receivePayment(tx, send, (f) => f(db))
  assert.equal(db.notifications.length, 1)
  assert.equal(count, 1)
  assert.equal(db.orders[0].paymentStatus, 'paid')
})
test('Aviv initial import plan does not duplicate existing barcodes or accept missing prices', async () => {
  const f = await fetchInventory(
    { ...env, AVIV_MAP_JSON: '{"name":"name","price":"price"}' },
    async () =>
      Response.json({
        items: [
          { barcode: '007', available: 7, name: 'QA', price: '12.34' },
          { barcode: '008', available: 5, name: 'QA', price: null },
        ],
      }),
  )
  const plan = planInventory({ orders: [], products: [] }, f)
  assert.equal(plan.drafts[0].barcode, '007')
  assert.equal(plan.drafts.length, 1)
  assert.equal(
    planInventory(
      { orders: [], products: [{ id: 1, barcode: '007', stock: 7 }] },
      f,
    ).drafts.length,
    0,
  )
})

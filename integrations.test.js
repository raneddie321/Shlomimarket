import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fetchInventory, planInventory } from './integrations/aviv.js'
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
test('inventory rejects empty, malformed or entirely ambiguous data', async () => {
  for (const rows of [
    [],
    [{ site: 'Q', ean: '1', available: null }],
    [
      { site: 'Q', ean: '1', available: 1 },
      { site: 'Q', ean: '1', available: 9 },
    ],
  ]) {
    await assert.rejects(fetchRows(rows), /avivError/)
  }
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

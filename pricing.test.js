import { test } from 'node:test'
import assert from 'node:assert/strict'
import { quote } from './pricing.js'
import { products, categories } from './catalog.js'
import { existsSync } from 'node:fs'
const db = {
  settings: { minimum: 12, free: 50, fee: 10, zones: 'A,B' },
  products: [{ id: 1, price: 10, cat: 3, active: true, stock: 25 }],
  promos: [],
}
test('catalog completeness', () => {
  assert.equal(products.length, 250)
  assert.equal(new Set(products.map((p) => p.barcode)).size, 250)
  for (let p of [...products, ...categories]) {
    assert(existsSync('public' + p.img))
    assert(p.n.length === 4 && p.n.every(Boolean))
  }
})
for (const [kind, value, expected] of [
  ['percent', 10, 27],
  ['special', 7, 21],
  ['fixed', 3, 21],
  ['bundle', 1, 20],
]) {
  test(kind, () => {
    let d = { ...db, promos: [{ kind, value, active: true, x: 2, cat: 3 }] }
    assert.equal(quote(d, { 1: 3 }, false).total, expected)
  })
}
test('delivery constraints', () => {
  assert.equal(quote(db, { 1: 5 }, true, '', 'A', true).fee, 0)
  assert.equal(quote(db, { 1: 3 }, true, '', 'A', true).fee, 10)
  assert.throws(() => quote(db, { 1: 1 }, true, '', 'B', true), /minimum/)
  assert.throws(() => quote(db, { 1: 2 }, true, '', 'C', true), /zoneError/)
})
test('coupon validity and inventory', () => {
  for (const rule of [
    { end: '2020-01-01' },
    { start: '2099-12-31' },
    { used: 2, limit: 2 },
    { cat: 5 },
  ]) {
    let d = {
      ...db,
      promos: [
        { kind: 'percent', value: 10, active: true, code: 'DEAL', ...rule },
      ],
    }
    assert.throws(() => quote(d, { 1: 2 }, false, 'deal'), /badCode/)
  }
  for (const qty of [0, -2, 2.5, 26])
    assert.throws(() => quote(db, { 1: qty }, false), /stockError/)
})
test('delivery areas may be regions, towns or both', async () => {
  const { delivers } = await import('./zones.js')
  const z = 'המרכז, גוש דן, השרון, השפלה'
  for (const c of [
    'תל אביב',
    'תל-אביב יפו',
    'ת"א',
    'רמת גן',
    'קרית אונו',
    'פתח תקוה',
    'נתניה',
    'רחובות',
    'Tel Aviv',
  ])
    assert.equal(delivers(z, c), true, c)
  for (const c of ['אילת', 'חיפה', 'באר שבע', 'ירושלים', ''])
    assert.equal(delivers(z, c), c === '', c)
  assert.equal(delivers('השרון, חיפה', 'חיפה'), true)
  assert.equal(delivers('השרון', 'רחובות'), false)
  assert.equal(delivers('A,B', 'C'), false)
})

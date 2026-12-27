import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
const client = () => {
  let cookie = ''
  return async (action, value, table, err) => {
    const r = await fetch('http://127.0.0.1:3033/api/shop', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-market': 1, cookie },
      body: JSON.stringify({ action, value, table }),
    })
    if (r.headers.get('set-cookie'))
      cookie = r.headers.get('set-cookie').split(';')[0]
    const d = await r.json()
    assert.equal(d.error, err, action + ' ' + (d.error || 'ok'))
    return d
  }
}
const staff = client(),
  guest = client()
await staff('login', {
  staff: true,
  email: 'owner@shlomi.invalid',
  password: process.env.STORE_OWNER_PASSWORD,
})
const db = await staff('admin')
assert(db.products.length)
let p = db.products.at(-1)
const s = db.settings
const body = {
  key: randomUUID(),
  cart: { [p.id]: 1 },
  name: 'QA Test',
  phone: '0000000000',
  email: 'test@example.invalid',
  delivery: false,
  total: p.price,
  payment: 'pickup',
  agreed: 'on',
  revision: s.revision,
}
if (!s.accepting) await guest('order', body, null, 'closedStore')
await staff('settings', {
  ...s,
  phone: '0000000000',
  address: 'QA',
  terms: 'QA TERMS',
  cash: true,
  accepting: true,
})
body.revision++
await guest('order', { ...body, agreed: '' }, null, 'termsError')
await guest('order', { ...body, payment: 'paypal' }, null, 'invalid')
await guest('order', { ...body, total: 1 }, null, 'changed')
const [a, b] = await Promise.all([guest('order', body), guest('order', body)])
assert.equal(a.id, b.id)
assert(!a.requestKey)
assert.equal(
  (await staff('admin')).products.find((r) => r.id === p.id).stock,
  p.stock - 1,
)
await staff('stock', { id: p.id, before: p.stock, stock: 4 }, null, 'conflict')
await staff('status', { id: a.id, status: 6 })
await guest('syncPreview', {}, null, 'denied')
await staff('syncPreview', {}, null, 'notConfigured')
const fresh = await guest('init')
assert(fresh.settings.banners[0].title[0].includes('בדיקה'))
assert(fresh.products.some((p) => p.img.startsWith('/api/shop?id=')))
const media = await fetch('http://127.0.0.1:3033' + p.img)
assert.equal(media.headers.get('content-type'), 'image/webp')
assert.equal(
  Buffer.from(await media.arrayBuffer())
    .subarray(0, 4)
    .toString(),
  'RIFF',
)
console.log(
  'Store settings, terms, missing credentials, photo, banner, roles, concurrency, stock, duplicate checkout passed',
)

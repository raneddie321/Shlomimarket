import { test, before, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import './testing/local-db.js'
import { fakePaypal } from './testing/fake-paypal.js'
Object.assign(process.env, {
  PAYPAL_CLIENT_ID: 'id',
  PAYPAL_CLIENT_SECRET: 'secret',
  PAYPAL_MODE: 'sandbox',
  SITE_URL: 'https://shop.invalid/',
})
const db = await import('./db.js')
const pay = await import('./integrations/paypal.js')
let fake,
  alerts,
  number = 100
const send = (m, p, o) => pay.paypal(m, p, o, process.env, fake.fetch)
const onPaid = async (o) => alerts.push(o.paymentStatus)
const settle = (id) => pay.settlePayment(id, { send, onPaid })
const reconcile = () => pay.reconcilePayments({ send, onPaid })
const order = (id) => db.run((d) => d.orders.find((o) => o.id === id))
const stock = () => db.run((d) => d.products[0].stock)
async function checkout(age = 0) {
  const id = ++number
  await db.run((d) => {
    d.products[0].stock -= 2
    d.orders.push({
      id,
      date: Date.now() - age,
      status: 0,
      total: 42.5,
      payment: 'paypal',
      paymentStatus: 'pending',
      items: [{ id: 1, n: ['x'], qty: 2, net: 42.5 }],
    })
  })
  const rec = await pay.createPayment(await order(id), send)
  await db.run((d) => d.payments.push(rec))
  return { id, rec, remote: fake.orders.get(rec.id) }
}
before(async () => {
  await db.setup()
  await db.run((d) => {
    d.products.push({
      id: 1,
      n: ['x', 'x', 'x', 'x'],
      stock: 100,
      active: true,
    })
  })
})
beforeEach(async () => {
  fake = fakePaypal()
  alerts = []
  await db.run((d) => {
    d.orders = []
    d.payments = []
  })
})
test('needs both keys and never mixes live and sandbox', () => {
  const live = {
    PAYPAL_CLIENT_ID: 'a',
    PAYPAL_CLIENT_SECRET: 'b',
    VERCEL: '1',
    VERCEL_PROJECT_PRODUCTION_URL: 'shop.invalid',
  }
  assert.equal(pay.paypalReady({}), false)
  assert.equal(pay.paypalReady(live), true, 'two keys are enough on the shop')
  assert.equal(pay.paypalReady({ ...live, PAYPAL_CLIENT_SECRET: '' }), false)
  assert.equal(pay.paypalReady({ ...live, PAYPAL_MODE: 'sandbox' }), false)
  assert.equal(pay.paypalReady({ ...live, MARKET_SPACE: 'staging' }), false)
})
test('checkout asks for the exact shekel amount and returns to the shop', async () => {
  const { id, rec, remote } = await checkout()
  assert.deepEqual(remote.purchase_units[0].amount, {
    currency_code: 'ILS',
    value: '42.50',
  })
  assert.equal(remote.purchase_units[0].custom_id, String(id))
  assert.equal(
    remote.payment_source.paypal.experience_context.return_url,
    'https://shop.invalid/?returnPayment=' + rec.ref,
  )
  await assert.rejects(
    pay.createPayment({ id: 1, total: 1 }, async () => ({
      id: 'X',
      links: [{ rel: 'payer-action', href: 'https://paypal.com.evil.invalid' }],
    })),
    /paymentError/,
  )
})
test('an approved payment is captured once even when checked in parallel', async () => {
  const { id, rec, remote } = await checkout()
  assert.equal(await settle(rec.id), 'unpaid')
  assert.equal((await order(id)).paymentStatus, 'pending')
  remote.status = 'APPROVED'
  await Promise.all([settle(rec.id), settle(rec.id), settle(rec.id)])
  assert.equal((await order(id)).paymentStatus, 'paid')
  assert.deepEqual(alerts, ['paid'])
  await settle(rec.id)
  assert.deepEqual(alerts, ['paid'])
})
test('a changed amount, currency or order is refused before charging', async () => {
  for (const change of [
    (u) => (u.amount = { currency_code: 'ILS', value: '1.00' }),
    (u) => (u.amount = { currency_code: 'USD', value: '42.50' }),
    (u) => (u.custom_id = '7'),
  ]) {
    const { id, rec, remote } = await checkout()
    remote.status = 'APPROVED'
    change(remote.purchase_units[0])
    await assert.rejects(settle(rec.id), /denied/)
    assert.equal((await order(id)).paymentStatus, 'pending')
  }
  assert.equal(fake.captures, 0)
})
test('a declined card stays unpaid and may be tried again', async () => {
  const { id, rec, remote } = await checkout()
  remote.status = 'APPROVED'
  fake.outcome = 'DECLINE'
  assert.equal(await settle(rec.id), 'unpaid')
  assert.equal((await order(id)).paymentStatus, 'pending')
  fake.outcome = 'COMPLETED'
  assert.equal(await settle(rec.id), 'paid')
})
test('a cancelled order is never charged', async () => {
  const { id, rec, remote } = await checkout()
  await db.run((d) => (d.orders.find((o) => o.id === id).status = 6))
  remote.status = 'APPROVED'
  assert.equal(await settle(rec.id), 'canceled')
  assert.equal(fake.captures, 0)
})
test('a payment PayPal holds alerts once, keeps its stock and completes later', async () => {
  const { id, rec, remote } = await checkout(3 * 3600000)
  remote.status = 'APPROVED'
  fake.outcome = 'PENDING'
  await reconcile()
  await reconcile()
  assert.deepEqual(alerts, ['held'])
  assert.equal((await order(id)).status, 0)
  remote.purchase_units[0].payments.captures[0].status = 'COMPLETED'
  assert.equal((await reconcile()).paid, 1)
  assert.deepEqual(alerts, ['held', 'paid'])
  assert.equal(await settle(rec.id), 'paid')
})
test('the scheduler finishes closed pages and frees abandoned checkouts', async () => {
  const closed = await checkout(5 * 60000)
  const fresh = await checkout(5 * 60000)
  const abandoned = await checkout(3 * 3600000)
  const forgotten = await checkout(3 * 3600000)
  closed.remote.status = 'APPROVED'
  const before = await stock()
  fake.down = true
  assert.deepEqual(await reconcile(), { paid: 0, expired: 0 })
  fake.down = false
  fake.orders.delete(forgotten.rec.id)
  assert.deepEqual(await reconcile(), { paid: 1, expired: 2 })
  assert.equal(await stock(), before + 4)
  assert.equal((await order(closed.id)).paymentStatus, 'paid')
  assert.equal((await order(fresh.id)).paymentStatus, 'pending')
  assert.equal((await order(abandoned.id)).status, 6)
})
test('only a full refund confirmed by PayPal releases a paid order', async () => {
  const { id, rec, remote } = await checkout()
  remote.status = 'APPROVED'
  await settle(rec.id)
  const capture = remote.purchase_units[0].payments.captures[0]
  for (const status of ['COMPLETED', 'PARTIALLY_REFUNDED']) {
    capture.status = status
    assert.equal(await pay.confirmRefund(id, send), false)
  }
  capture.status = 'REFUNDED'
  assert.equal(await pay.confirmRefund(id, send), true)
  assert.equal((await order(id)).paymentStatus, 'refunded')
})
test('card and PayPal choices open the matching PayPal page', async () => {
  for (const [method, page] of [
    ['card', 'GUEST_CHECKOUT'],
    ['paypal', 'LOGIN'],
  ]) {
    const rec = await pay.createPayment({ id: 5, total: 9.9, method }, send)
    assert.equal(
      fake.orders.get(rec.id).payment_source.paypal.experience_context
        .landing_page,
      page,
    )
  }
})
test('a test payment is recorded once, never reaches PayPal or the register', async () => {
  const { dueSales } = await import('./integrations/sales.js')
  const o = { id: 9, date: Date.now(), status: 0, total: 5, payment: 'paypal' }
  await db.run((d) => {
    d.orders.push({ ...o, test: true, paymentStatus: 'pending', items: [] })
    d.payments.push(pay.testPayment(o))
  })
  const rec = await db.run((d) => d.payments[0])
  assert.equal(
    (await db.run((d) => pay.payTest(d, rec.ref))).paymentStatus,
    'paid',
  )
  assert.equal(await db.run((d) => pay.payTest(d, rec.ref)), null)
  assert.deepEqual(await db.run((d) => dueSales(d, 0)), [])
  assert.equal(fake.tokens + fake.orders.size, 0)
  const real = await checkout()
  await assert.rejects(
    db.run((d) => pay.payTest(d, real.rec.ref)),
    /notFound/,
  )
})

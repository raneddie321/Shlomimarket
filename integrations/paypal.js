// PayPal Orders v2. The shop opens a hosted PayPal page and takes the money only
// after re-checking the order, the amount and the currency with PayPal itself.
import { run, token } from '../db.js'
const base = (env) =>
  env.PAYPAL_MODE === 'sandbox'
    ? 'https://api-m.sandbox.paypal.com'
    : 'https://api-m.paypal.com'
export const siteOrigin = (env = process.env) => {
  const site =
    env.SITE_URL ||
    (env.VERCEL_PROJECT_PRODUCTION_URL &&
      'https://' + env.VERCEL_PROJECT_PRODUCTION_URL)
  return site?.startsWith('https://') ? new URL(site).origin : ''
}
// The live shop accepts only live credentials, and test spaces only sandbox ones.
export function paypalReady(env = process.env) {
  const live = (env.MARKET_SPACE || (env.VERCEL ? 'store' : 'demo')) === 'store'
  return Boolean(
    env.PAYPAL_CLIENT_ID &&
    env.PAYPAL_CLIENT_SECRET &&
    siteOrigin(env) &&
    ['live', 'sandbox', undefined, ''].includes(env.PAYPAL_MODE) &&
    (env.PAYPAL_MODE === 'sandbox') === !live,
  )
}
let access
async function accessToken(env, request) {
  const key = base(env) + env.PAYPAL_CLIENT_ID + env.PAYPAL_CLIENT_SECRET
  if (access?.key === key && access.until > Date.now()) return access.value
  const r = await request(base(env) + '/v1/oauth2/token', {
    method: 'POST',
    redirect: 'error',
    headers: {
      Authorization:
        'Basic ' +
        Buffer.from(
          env.PAYPAL_CLIENT_ID.trim() + ':' + env.PAYPAL_CLIENT_SECRET.trim(),
        ).toString('base64'),
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: 'grant_type=client_credentials',
    signal: AbortSignal.timeout(12000),
  })
  if (!r.ok) throw Error('paymentError')
  const data = await r.json()
  access = {
    key,
    value: data.access_token,
    until: Date.now() + (data.expires_in - 120) * 1000,
  }
  return access.value
}
export async function paypal(
  method,
  path,
  { body, key } = {},
  env = process.env,
  request = fetch,
) {
  if (!paypalReady(env)) throw Error('notConfigured')
  const r = await request(base(env) + path, {
    method,
    redirect: 'error',
    headers: {
      Authorization: 'Bearer ' + (await accessToken(env, request)),
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
      ...(key && { 'PayPal-Request-Id': key }),
    },
    ...(body && { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(20000),
  })
  if (r.status === 401) access = null
  if (!r.ok) throw Object.assign(Error('paymentError'), { status: r.status })
  return r.json()
}
export async function createPayment(order, send = paypal) {
  const site = siteOrigin()
  const ref = token()
  const data = await send('POST', '/v2/checkout/orders', {
    key: 'order-' + ref.slice(0, 32),
    body: {
      intent: 'CAPTURE',
      purchase_units: [
        {
          custom_id: String(order.id),
          invoice_id: 'SM-' + order.id,
          description: 'Shlomi Market ' + order.id,
          amount: { currency_code: 'ILS', value: order.total.toFixed(2) },
        },
      ],
      payment_source: {
        paypal: {
          experience_context: {
            brand_name: 'Shlomi Market',
            locale: 'he-IL',
            shipping_preference: 'NO_SHIPPING',
            // Both choices are paid at PayPal; this only picks the page it opens on.
            landing_page: order.method === 'card' ? 'GUEST_CHECKOUT' : 'LOGIN',
            user_action: 'PAY_NOW',
            payment_method_preference: 'IMMEDIATE_PAYMENT_REQUIRED',
            return_url: site + '/?returnPayment=' + ref,
            cancel_url: site + '/?cancelPayment=' + ref,
          },
        },
      },
    },
  })
  const link = data.links?.find((l) =>
    ['payer-action', 'approve'].includes(l.rel),
  )?.href
  const u = link && new URL(link)
  if (
    !/^[A-Z0-9-]{1,64}$/i.test(data.id || '') ||
    u?.protocol !== 'https:' ||
    !/^(www\.)?(sandbox\.)?paypal\.com$/.test(u.hostname)
  )
    throw Error('paymentError')
  return {
    id: data.id,
    order: order.id,
    url: u.href,
    ref,
    created: Date.now(),
  }
}
const matches = (amount, order) =>
  amount?.currency_code === 'ILS' &&
  order.total > 0 &&
  Number(amount.value) === order.total
const captureOf = (info) => info?.purchase_units?.[0]?.payments?.captures?.[0]
// Brings one payment up to date with PayPal and captures it once approved.
// Safe to call repeatedly: from the return page, the webhook and the scheduler.
export async function settlePayment(
  id,
  { send = paypal, transaction = run, onPaid = async () => {} } = {},
) {
  const find = () =>
    transaction((d) => {
      const rec = d.payments.find((x) => x.id === id)
      return [rec, d.orders.find((o) => o.id === rec?.order)]
    })
  let [rec, order] = await find()
  if (!rec || !order || order.payment !== 'paypal') throw Error('denied')
  if (rec.transactionId) return 'paid'
  const path = '/v2/checkout/orders/' + encodeURIComponent(id)
  let info
  try {
    info = await send('GET', path)
  } catch (e) {
    // PayPal forgets unpaid orders after a few hours.
    if (e.status === 404 && !rec.capturing) return 'unpaid'
    throw e
  }
  const unit = info.purchase_units?.[0]
  if (
    info.id !== id ||
    unit?.custom_id !== String(order.id) ||
    !matches(unit.amount, order)
  )
    throw Error('denied')
  let tried = !!rec.capturing
  if (info.status === 'APPROVED') {
    // A cancelled order is never charged.
    const allowed = await transaction((d) => {
      const o = d.orders.find((x) => x.id === order.id)
      if (o.status === 6 || o.paymentStatus !== 'pending') return false
      d.payments.find((x) => x.id === id).capturing = true
      return true
    })
    if (!allowed) return 'canceled'
    tried = true
    try {
      await send('POST', path + '/capture', { key: 'capture-' + id, body: {} })
    } catch (e) {
      // Declined, or already captured by a parallel request: PayPal decides below.
      if (e.status !== 422) throw e
    }
    info = await send('GET', path)
  }
  const capture = captureOf(info)
  if (!capture || ['DECLINED', 'FAILED'].includes(capture.status)) {
    if (tried)
      await transaction((d) => {
        delete d.payments.find((x) => x.id === id).capturing
      })
    return 'unpaid'
  }
  if (capture.status === 'PENDING') {
    const first = await transaction((d) => {
      const r = d.payments.find((x) => x.id === id)
      const o = d.orders.find((x) => x.id === order.id)
      if (r.held) return null
      r.held = capture.status_details?.reason || 'OTHER'
      return o
    })
    if (first) await onPaid({ ...first, paymentStatus: 'held' })
    return 'held'
  }
  if (capture.status !== 'COMPLETED' || !matches(capture.amount, order))
    throw Error('denied')
  const paid = await transaction((d) => {
    const r = d.payments.find((x) => x.id === id)
    const o = d.orders.find((x) => x.id === order.id)
    if (r.transactionId) return null
    if (d.payments.some((x) => x.transactionId === capture.id))
      throw Error('denied')
    r.transactionId = capture.id
    r.paidAt = Date.now()
    delete r.capturing
    delete r.held
    o.paymentStatus = o.status === 6 ? 'manualReview' : 'paid'
    d.notifications.push({
      id: token(),
      kind: o.paymentStatus,
      ref: o.id,
      date: Date.now(),
    })
    return o
  })
  if (paid) await onPaid(paid)
  return 'paid'
}
// A rehearsal of checkout for the shop's managers, before PayPal is connected.
// No money moves, and the order is marked as a test everywhere.
export const testPayment = (order) => ({
  id: 'TEST-' + token().slice(0, 24),
  order: order.id,
  ref: token(),
  test: true,
  created: Date.now(),
})
export function payTest(d, ref) {
  const rec = d.payments.find((p) => p.test && p.ref === ref)
  const o = rec && d.orders.find((x) => x.id === rec.order)
  if (!o?.test || o.status === 6) throw Error('notFound')
  if (rec.transactionId) return null
  rec.transactionId = rec.id
  rec.paidAt = Date.now()
  o.paymentStatus = 'paid'
  d.notifications.push({
    id: token(),
    kind: 'paid',
    ref: o.id,
    date: Date.now(),
  })
  return o
}
// True once PayPal confirms a full refund, so the paid order may be cancelled.
export async function confirmRefund(orderId, send = paypal, transaction = run) {
  const rec = await transaction((d) =>
    d.payments.find((p) => p.order === orderId && p.transactionId),
  )
  if (!rec) return false
  const capture = await send(
    'GET',
    '/v2/payments/captures/' + encodeURIComponent(rec.transactionId),
  )
  if (capture.id !== rec.transactionId || capture.status !== 'REFUNDED')
    return false
  await transaction((d) => {
    d.orders.find((o) => o.id === orderId).paymentStatus = 'refunded'
  })
  return true
}
// Returns an unpaid order's items and coupon, and cancels it.
export function release(d, o) {
  for (const row of o.items) {
    const p = d.products.find((x) => x.id === row.id)
    if (p) {
      const from = p.stock
      p.stock += row.qty
      d.history.push({
        id: token(),
        product: p.id,
        from,
        to: p.stock,
        by: 0,
        date: Date.now(),
      })
    }
  }
  const promo = o.code && d.promos.find((p) => p.code === o.code)
  if (promo?.used) promo.used--
  o.status = 6
}
// Finishes payments when the buyer closed the page, and frees stock held by
// checkouts that PayPal confirms were never paid.
export async function reconcilePayments(
  { send, transaction = run, onPaid } = {},
  now = Date.now(),
) {
  const pending = await transaction((d) =>
    d.orders
      .filter(
        (o) =>
          o.payment === 'paypal' &&
          o.paymentStatus === 'pending' &&
          o.status !== 6 &&
          o.date < now - 2 * 60000,
      )
      .sort((a, b) => a.date - b.date)
      .slice(0, 30)
      .map((o) => ({
        id: o.id,
        date: o.date,
        payment: !o.test && d.payments.find((p) => p.order === o.id)?.id,
      })),
  )
  const result = { paid: 0, expired: 0 }
  for (const { id, date, payment } of pending) {
    try {
      if (payment) {
        const state = await settlePayment(payment, {
          send,
          transaction,
          onPaid,
        })
        if (state === 'paid') result.paid++
        if (state !== 'unpaid') continue
      }
      if (date > now - 2 * 3600000) continue
      result.expired += await transaction((d) => {
        const o = d.orders.find((x) => x.id === id)
        if (o?.paymentStatus !== 'pending' || o.status === 6) return 0
        release(d, o)
        o.paymentStatus = 'failed'
        d.notifications.push({
          id: token(),
          kind: 'failed',
          date: now,
          ref: o.id,
        })
        return 1
      })
    } catch {
      // Without a clear answer from PayPal the order stays pending.
    }
  }
  return result
}

import { run, token } from '../db.js'
export function growReady(env = process.env) {
  return Boolean(
    env.GROW_USER_ID &&
    env.GROW_PAGE_CODE &&
    env.SITE_URL?.startsWith('https://') &&
    (env.MARKET_SPACE === 'store'
      ? env.GROW_MODE === 'live'
      : env.GROW_MODE === 'sandbox'),
  )
}
export async function grow(method, values, env = process.env, request = fetch) {
  if (!growReady(env)) throw Error('notConfigured')
  const host =
    env.GROW_MODE === 'live'
      ? 'secure.meshulam.co.il'
      : 'sandbox.meshulam.co.il'
  const body = new FormData()
  for (const [k, v] of Object.entries({
    ...values,
    pageCode: env.GROW_PAGE_CODE,
    apiKey: env.GROW_API_KEY,
  })) {
    if (v != null && v !== '') body.append(k, String(v))
  }
  const r = await request(
    'https://' + host + '/api/light/server/1.0/' + method,
    {
      method: 'POST',
      body,
      redirect: 'error',
      signal: AbortSignal.timeout(12000),
    },
  )
  if (!r.ok) throw Error('growError')
  const json = await r.json()
  if (String(json.status) !== '1') throw Error('growError')
  return json.data
}
export async function createPayment(order, send = grow) {
  const site = new URL(process.env.SITE_URL).origin
  const ref = token()
  const data = await send('createPaymentProcess', {
    userId: process.env.GROW_USER_ID,
    chargeType: 1,
    sum: order.total.toFixed(2),
    description: 'Shlomi Market ' + order.id,
    cField1: String(order.id),
    'pageField[fullName]': order.name,
    'pageField[email]': order.email,
    'pageField[phone]': order.phone.replace(/[- ]/g, '').replace(/^\+972/, '0'),
    notifyUrl: site + '/api/grow',
    successUrl: site + '/?returnPayment=' + ref,
    cancelUrl: site + '/?cancelPayment=' + ref,
  })
  const u = new URL(data.url)
  if (
    !data.processToken ||
    !data.processId ||
    u.protocol !== 'https:' ||
    !/(^|\.)(meshulam\.co\.il|grow\.business|grow\.link)$/.test(u.hostname)
  )
    throw Error('growError')
  return {
    id: String(data.processId),
    secret: data.processToken,
    order: order.id,
    url: u.href,
    ref,
    created: Date.now(),
  }
}
export async function verifyPayment(
  processRecord,
  order,
  callback,
  send = grow,
) {
  if (
    !processRecord ||
    !order ||
    order.payment !== 'grow' ||
    !callback.transactionId ||
    !callback.transactionToken ||
    processRecord.secret !== callback.processToken
  )
    throw Error('denied')
  const result = await send('getPaymentProcessInfo', {
    processId: processRecord.id,
    processToken: processRecord.secret,
  })
  const tx = result?.transactions?.find(
    (r) =>
      String(r.transactionId) === String(callback.transactionId) &&
      r.transactionToken === callback.transactionToken,
  )
  if (
    String(result.processId) !== processRecord.id ||
    result.processToken !== processRecord.secret ||
    !tx ||
    String(tx.statusCode) !== '2' ||
    String(callback.statusCode) !== '2' ||
    Number(tx.sum) !== order.total ||
    Number(callback.sum) !== order.total ||
    order.total <= 0
  )
    throw Error('denied')
  return tx
}
export async function receivePayment(
  input,
  send = grow,
  transaction = run,
  onPaid = async () => {},
) {
  let paid
  const [record, order] = await transaction((d) => {
    const rec = d.payments.find((x) => x.id === String(input.processId))
    return [rec, d.orders.find((o) => o.id === rec?.order)]
  })
  const tx = await verifyPayment(record, order, input, send)
  const transactionId = String(tx.transactionId)
  const acknowledged = await transaction((d) => {
    paid = null
    const rec = d.payments.find((x) => x.id === record.id)
    const o = d.orders.find((x) => x.id === record.order)
    if (
      !rec ||
      !o ||
      o.total !== order.total ||
      d.payments.some(
        (x) => x.id !== rec.id && x.transactionId === transactionId,
      )
    )
      throw Error('denied')
    if (rec.transactionId && rec.transactionId !== transactionId)
      throw Error('manualReview')
    if (!rec.transactionId) {
      rec.transactionId = transactionId
      rec.paidAt = Date.now()
      o.paymentStatus = o.status === 6 ? 'manualReview' : 'paid'
      d.notifications.push({
        id: token(),
        kind: o.paymentStatus,
        ref: o.id,
        date: Date.now(),
      })
      paid = o
    }
    return rec.acknowledged
  })
  if (paid) await onPaid(paid)
  if (!acknowledged) {
    const payload = { processId: record.id, processToken: record.secret }
    for (const k of [
      'transactionId',
      'transactionToken',
      'transactionTypeId',
      'paymentType',
      'sum',
      'firstPaymentSum',
      'periodicalPaymentSum',
      'paymentsNum',
      'allPaymentsNum',
      'paymentDate',
      'asmachta',
      'description',
      'fullName',
      'payerPhone',
      'payerEmail',
      'cardSuffix',
      'cardType',
      'cardTypeCode',
      'cardBrand',
      'cardBrandCode',
      'cardExp',
    ])
      payload[k] = tx[k] ?? input[k]
    await send('approveTransaction', payload)
    await transaction((d) => {
      d.payments.find((x) => x.id === record.id).acknowledged = true
    })
  }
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
// Recovers payments whose callback was lost, and frees stock held by checkouts
// that Grow confirms were never paid.
export async function reconcilePayments(
  send = grow,
  transaction = run,
  onPaid,
  now = Date.now(),
) {
  const pending = await transaction((d) =>
    d.orders
      .filter(
        (o) =>
          o.payment === 'grow' &&
          o.paymentStatus === 'pending' &&
          o.status !== 6 &&
          o.date < now - 10 * 60000,
      )
      .sort((a, b) => a.date - b.date)
      .slice(0, 20)
      .map((o) => ({
        id: o.id,
        date: o.date,
        rec: d.payments.find((p) => p.order === o.id),
      })),
  )
  const result = { paid: 0, expired: 0 }
  for (const { id, date, rec } of pending) {
    try {
      if (rec) {
        const info = await send('getPaymentProcessInfo', {
          processId: rec.id,
          processToken: rec.secret,
        })
        if (String(info?.processId) !== rec.id) continue
        const tx = info.transactions?.find((x) => String(x.statusCode) === '2')
        if (tx) {
          await receivePayment(
            { ...tx, processId: rec.id, processToken: rec.secret },
            send,
            transaction,
            onPaid,
          )
          result.paid++
          continue
        }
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
      // Without a clear answer from Grow the order stays pending.
    }
  }
  return result
}

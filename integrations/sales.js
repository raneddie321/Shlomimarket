// Reports paid or cash web orders, and later cancellations, to the register.
// The payload is this shop's own contract, not a claim about Aviv's API.
import { run, opsGet, opsPut, lease } from '../db.js'
export const salesReady = (env = process.env) =>
  !!(env.AVIV_SALES_URL && env.AVIV_AUTH_VALUE && env.AVIV_BRANCH_ID)
export function dueSales(d, since) {
  return d.orders.flatMap((o) => {
    if (o.test || o.date < since) return []
    if (o.status === 6) return o.register === 'sale' ? [[o, 'cancel']] : []
    return !o.register && (o.payment !== 'paypal' || o.paymentStatus === 'paid')
      ? [[o, 'sale']]
      : []
  })
}
export function saleMessage(d, o, type, branch) {
  const barcodes = new Map(d.products.map((p) => [p.id, p.barcode || '']))
  return {
    id: `web-${o.id}-${type}`,
    type,
    branch,
    order: o.id,
    date: new Date(o.date).toISOString(),
    payment: o.payment,
    total: o.total,
    items: o.items.map((i) => ({
      barcode: i.barcode || barcodes.get(i.id) || '',
      name: i.n[0],
      quantity: i.qty,
      total: i.net,
    })),
  }
}
export async function reportSales(env = process.env, request = fetch) {
  if (!salesReady(env)) return null
  if (!(await lease('salesLease', 60000))) return null
  // Orders placed before reporting was first enabled are never sent.
  await opsPut('salesSince', { at: Date.now() }, false)
  const { at } = await opsGet('salesSince')
  const messages = await run((d) =>
    dueSales(d, at)
      .slice(0, 20)
      .map(([o, type]) => saleMessage(d, o, type, env.AVIV_BRANCH_ID)),
  )
  let sent = 0
  for (const m of messages) {
    try {
      const url = new URL(
        env.AVIV_SALES_URL.replaceAll(
          '{branch}',
          encodeURIComponent(env.AVIV_BRANCH_ID),
        ),
      )
      if (url.protocol !== 'https:') throw Error()
      const r = await request(url, {
        method: 'POST',
        redirect: 'error',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': m.id,
          [env.AVIV_AUTH_HEADER || 'Authorization']: env.AVIV_AUTH_VALUE,
        },
        body: JSON.stringify(m),
        signal: AbortSignal.timeout(8000),
      })
      if (!r.ok) throw Error()
      await run((d) => {
        d.orders.find((o) => o.id === m.order).register = m.type
      })
      sent++
    } catch {
      // Left unmarked, so the next run retries it with the same key.
    }
  }
  const state = { at: Date.now(), sent, failed: messages.length - sent }
  if (messages.length) await opsPut('sales', state)
  return state
}

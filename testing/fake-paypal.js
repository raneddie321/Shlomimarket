// Imitates the parts of PayPal's Orders v2 API that the shop uses.
export function fakePaypal() {
  const orders = new Map()
  const fake = {
    orders,
    captures: 0,
    tokens: 0,
    outcome: 'COMPLETED',
    down: false,
    async fetch(input, { method = 'GET', body, headers } = {}) {
      const { pathname } = new URL(input)
      if (fake.down) return new Response('', { status: 503 })
      if (pathname === '/v1/oauth2/token') {
        fake.tokens++
        if (!headers.Authorization.startsWith('Basic '))
          return new Response('', { status: 401 })
        return Response.json({ access_token: 'T', expires_in: 32400 })
      }
      if (headers.Authorization !== 'Bearer T')
        return new Response('', { status: 401 })
      if (pathname === '/v2/checkout/orders' && method === 'POST') {
        const id = 'ORDER' + (orders.size + 1)
        const o = {
          ...JSON.parse(body),
          id,
          status: 'PAYER_ACTION_REQUIRED',
          links: [
            {
              rel: 'payer-action',
              href: 'https://www.sandbox.paypal.com/checkoutnow?token=' + id,
            },
          ],
        }
        orders.set(id, o)
        return Response.json(o)
      }
      const [, kind, id, action] =
        pathname.match(/\/(orders|captures)\/([^/]+)(\/capture)?$/) || []
      if (kind === 'captures') {
        for (const o of orders.values())
          for (const c of o.purchase_units[0].payments?.captures || [])
            if (c.id === id) return Response.json(c)
        return new Response('{}', { status: 404 })
      }
      const o = orders.get(id)
      if (!o) return new Response('{}', { status: 404 })
      if (action) {
        if (o.status !== 'APPROVED') return new Response('{}', { status: 422 })
        fake.captures++
        if (fake.outcome === 'DECLINE')
          return new Response('{}', { status: 422 })
        o.status = 'COMPLETED'
        o.purchase_units[0].payments = {
          captures: [
            {
              id: 'CAP-' + id,
              status: fake.outcome,
              amount: o.purchase_units[0].amount,
            },
          ],
        }
      }
      return Response.json(o)
    },
  }
  return fake
}

export const money = (n) => Math.round(n * 100) / 100
export function quote(
  db,
  cart,
  delivery,
  code = '',
  city = '',
  checkout = false,
) {
  let subtotal = 0,
    discount = 0,
    items = [],
    matched = !code
  const today = new Date().toISOString().slice(0, 10)
  for (const [id, qty] of Object.entries(cart)) {
    const p = db.products.find((p) => p.id == id && p.active)
    if (!p || !Number.isSafeInteger(qty) || qty < 1 || qty > p.stock)
      throw Error('stockError')
    let base = p.price * qty,
      net = (p.sale || p.price) * qty
    for (const r of db.promos) {
      if (
        !r.active ||
        (r.cat && r.cat !== p.cat) ||
        (r.product && r.product !== p.id) ||
        (r.start && today < r.start) ||
        (r.end && today > r.end) ||
        (r.limit && r.used >= r.limit) ||
        (r.code && r.code !== code.trim().toUpperCase())
      )
        continue
      if (r.code) matched = true
      if (r.kind === 'percent') net *= 1 - r.value / 100
      if (r.kind === 'fixed') net -= r.value * qty
      if (r.kind === 'special') net = Math.min(net, r.value * qty)
      if (r.kind === 'bundle')
        net -= Math.floor(qty / (r.x + r.value)) * r.value * (net / qty)
    }
    net = money(Math.max(0, net))
    subtotal += base
    discount += base - net
    items.push({
      id: p.id,
      barcode: p.barcode,
      n: p.n,
      qty,
      unit: p.unit,
      cat: p.cat,
      net,
    })
  }
  if (!matched) throw Error('badCode')
  let s = db.settings,
    amount = money(subtotal - discount),
    fee = delivery && (!s.free || amount < s.free) ? s.fee : 0
  if (checkout && (!items.length || (delivery && amount < s.minimum)))
    throw Error('minimum')
  if (
    checkout &&
    delivery &&
    s.zones &&
    !s.zones
      .split(',')
      .map((z) => z.trim())
      .includes(city.trim())
  )
    throw Error('zoneError')
  return {
    items,
    subtotal: money(subtotal),
    discount: money(discount),
    fee,
    total: money(amount + fee),
    delivery,
    code: code.trim().toUpperCase(),
  }
}

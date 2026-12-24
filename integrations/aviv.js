// The field paths below define the adapter contract, not a claim about Aviv's API.
import { createHash } from 'node:crypto'
const read = (row, path) =>
  path
    ? path
        .split('.')
        .reduce((x, k) => (x && Object.hasOwn(x, k) ? x[k] : undefined), row)
    : row
export function avivReady(env = process.env) {
  return !!(env.AVIV_INVENTORY_URL && env.AVIV_AUTH_VALUE && env.AVIV_BRANCH_ID)
}
export async function fetchInventory(env = process.env, request = fetch) {
  if (!avivReady(env)) throw Error('notConfigured')
  try {
    const url = new URL(
      env.AVIV_INVENTORY_URL.replaceAll(
        '{branch}',
        encodeURIComponent(env.AVIV_BRANCH_ID),
      ),
    )
    const header = env.AVIV_AUTH_HEADER || 'Authorization'
    if (
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      !/^[a-zA-Z][a-zA-Z0-9-]{0,60}$/.test(header)
    )
      throw Error()
    const r = await request(url, {
      redirect: 'error',
      headers: { Accept: 'application/json', [header]: env.AVIV_AUTH_VALUE },
      signal: AbortSignal.timeout(12000),
    })
    if (!r.ok || Number(r.headers.get('content-length')) > 8000000)
      throw Error()
    const map = {
      rows: 'items',
      barcode: 'barcode',
      stock: 'available',
      ...JSON.parse(env.AVIV_MAP_JSON || '{}'),
    }
    const body = await r.json()
    const rows = read(body, map.rows)
    if (!Array.isArray(rows) || !rows.length || rows.length > 50000)
      throw Error()
    const inventory = new Map()
    inventory.catalog = new Map()
    for (const row of rows) {
      if (map.branch && String(read(row, map.branch)) !== env.AVIV_BRANCH_ID)
        continue
      let raw = read(row, map.barcode),
        count = read(row, map.stock)
      if (typeof raw !== 'string' && !Number.isSafeInteger(raw)) throw Error()
      const barcode = String(raw).trim()
      if (
        !barcode ||
        barcode.length > 80 ||
        inventory.has(barcode) ||
        !['string', 'number'].includes(typeof count) ||
        !/^\d{1,7}$/.test(String(count)) ||
        +count > 1000000
      )
        throw Error()
      inventory.set(barcode, +count)
      if (map.name && map.price) {
        const name = read(row, map.name),
          price = read(row, map.price),
          category = map.category && read(row, map.category)
        if (
          typeof name === 'string' &&
          name.trim() &&
          /^\d{1,6}(\.\d{1,2})?$/.test(String(price)) &&
          +price > 0
        )
          inventory.catalog.set(barcode, {
            barcode,
            name: name.trim().slice(0, 160),
            price: +price,
            stock: +count,
            ...(typeof category === 'string' && { category: category.trim() }),
          })
      }
    }
    if (!inventory.size) throw Error()
    return inventory
  } catch {
    throw Error('avivError')
  }
}
export function planInventory(db, stock) {
  const pending = new Set(
    db.orders
      .filter((o) => o.status < 5)
      .flatMap((o) => o.items.map((i) => i.id)),
  )
  const seen = new Set(),
    changes = []
  let blocked = 0,
    matched = 0
  for (const p of db.products) {
    const barcode = p.barcode?.trim()
    if (!barcode || !stock.has(barcode)) continue
    if (seen.has(barcode)) throw Error('duplicateBarcode')
    seen.add(barcode)
    matched++
    if (pending.has(p.id)) {
      blocked++
      continue
    }
    const to = stock.get(barcode)
    if (p.stock !== to) changes.push({ id: p.id, barcode, from: p.stock, to })
  }
  changes.sort((a, b) => a.id - b.id)
  const drafts = Array.from(stock.catalog?.values() || [])
    .filter((x) => !seen.has(x.barcode))
    .sort((a, b) => a.barcode.localeCompare(b.barcode))
    .slice(0, 100)
  return {
    drafts,
    changes,
    matched,
    blocked,
    unknown: stock.size - matched,
    unmatched: db.products.length - matched,
    hash: createHash('sha256')
      .update(JSON.stringify({ changes, drafts }))
      .digest('hex'),
  }
}

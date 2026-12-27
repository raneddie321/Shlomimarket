// The field paths below define the adapter contract, not a claim about Aviv's API.
import { createHash } from 'node:crypto'
import Papa from 'papaparse'
const read = (row, path) =>
  path
    ? path
        .split('.')
        .reduce((x, k) => (x && Object.hasOwn(x, k) ? x[k] : undefined), row)
    : row
export function avivReady(env = process.env) {
  return !!(env.AVIV_INVENTORY_URL && env.AVIV_AUTH_VALUE && env.AVIV_BRANCH_ID)
}
// Used only for fields that AVIV_MAP_JSON does not name.
const aliases = {
  barcode: 'barcode bar_code ean gtin itembarcode productbarcode ברקוד',
  stock: 'available stock quantity qty inventory balance onhand מלאי כמות יתרה',
  name: 'name itemname productname description itemdescription שם תיאור',
  price: 'price saleprice consumerprice priceincvat unitprice מחיר',
  category: 'category categoryname group groupname department קטגוריה מחלקה',
  image: 'image imageurl picture pictureurl תמונה',
}
const plain = (s) => s.toLowerCase().replace(/[\s_"'״׳-]/g, '')
function findRows(body, depth = 0) {
  if (Array.isArray(body))
    return body.some((x) => x && typeof x === 'object') ? body : undefined
  if (!body || typeof body !== 'object' || depth > 3) return
  for (const v of Object.values(body)) {
    const rows = findRows(v, depth + 1)
    if (rows) return rows
  }
}
function fields(map, rows) {
  const keys = new Map()
  for (const row of rows.slice(0, 50))
    for (const k of Object.keys(row || {})) keys.set(plain(k), k)
  const out = { ...map }
  for (const [field, names] of Object.entries(aliases))
    if (out[field] === undefined)
      out[field] = names
        .split(' ')
        .map((n) => keys.get(plain(n)))
        .find(Boolean)
  return out
}
async function parse(r) {
  const bytes = new Uint8Array(await r.arrayBuffer())
  if (bytes.length > 40000000) throw Error()
  let text
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    text = new TextDecoder('windows-1255').decode(bytes)
  }
  if (/^\s*[[{]/.test(text)) return JSON.parse(text)
  if (/^\s*</.test(text)) throw Error()
  return Papa.parse(text.trim(), { header: true, skipEmptyLines: true }).data
}
const number = (x) =>
  typeof x === 'number' ||
  (typeof x === 'string' && /^-?\d+(\.\d+)?$/.test(x.trim()))
    ? Number(x)
    : NaN
// Unusable rows are skipped and counted. A feed that is mostly unusable is
// rejected, because that means the connection itself is configured wrongly.
export async function fetchInventory(env = process.env, request = fetch) {
  if (!avivReady(env)) throw Error('notConfigured')
  try {
    const header = env.AVIV_AUTH_HEADER || 'Authorization'
    if (!/^[a-zA-Z][a-zA-Z0-9-]{0,60}$/.test(header)) throw Error()
    const given = JSON.parse(env.AVIV_MAP_JSON || '{}')
    const load = async (page) => {
      const fill = (s) =>
        s
          .replaceAll('{branch}', encodeURIComponent(env.AVIV_BRANCH_ID))
          .replaceAll('{page}', page)
      const url = new URL(fill(env.AVIV_INVENTORY_URL))
      if (url.protocol !== 'https:' || url.username || url.password)
        throw Error()
      const r = await request(url, {
        redirect: 'error',
        headers: {
          Accept: 'application/json, text/csv',
          [header]: env.AVIV_AUTH_VALUE,
          ...(env.AVIV_BODY && { 'Content-Type': 'application/json' }),
        },
        ...(env.AVIV_BODY && {
          method: 'POST',
          body: env.AVIV_BODY.replaceAll(
            '{branch}',
            JSON.stringify(env.AVIV_BRANCH_ID).slice(1, -1),
          ).replaceAll('{page}', page),
        }),
        signal: AbortSignal.timeout(30000),
      })
      if (!r.ok) throw Error()
      const body = await parse(r)
      return given.rows === undefined ? findRows(body) : read(body, given.rows)
    }
    const paged = (env.AVIV_INVENTORY_URL + (env.AVIV_BODY || '')).includes(
      '{page}',
    )
    const rows = []
    let last
    for (let page = Number(env.AVIV_FIRST_PAGE || 1), n = 0; ; page++, n++) {
      if (n >= 500) throw Error()
      const part = await load(page)
      if (n && (!part || !part.length)) break
      if (!Array.isArray(part)) throw Error()
      const print = JSON.stringify(part)
      if (print === last) break
      last = print
      for (const row of part) rows.push(row)
      if (rows.length > 50000) throw Error()
      if (!paged) break
    }
    const map = fields(given, rows)
    if (!rows.length || !map.barcode || !map.stock) throw Error()
    const inventory = new Map()
    inventory.catalog = new Map()
    const conflicts = new Set()
    let considered = 0,
      bad = 0
    for (const row of rows) {
      if (map.branch && String(read(row, map.branch)) !== env.AVIV_BRANCH_ID)
        continue
      considered++
      const raw = read(row, map.barcode),
        exact = number(read(row, map.stock)),
        barcode =
          typeof raw === 'string' || Number.isSafeInteger(raw)
            ? String(raw).trim()
            : ''
      if (!barcode || barcode.length > 80 || !(Math.abs(exact) <= 1000000)) {
        bad++
        continue
      }
      // Oversold items count as zero; loose weight counts as whole units.
      const count = Math.max(0, Math.floor(exact))
      const name = map.name && read(row, map.name),
        price = map.price ? number(read(row, map.price)) : NaN,
        category = map.category && read(row, map.category),
        image = map.image && read(row, map.image)
      const item =
        typeof name === 'string' &&
        name.trim() &&
        price > 0 &&
        price <= 1000000 &&
        Math.round(price * 100) > 0
          ? {
              barcode,
              name: name.trim().slice(0, 160),
              price: Math.round(price * 100) / 100,
              stock: count,
              ...(typeof category === 'string' && {
                category: category.trim(),
              }),
              ...(typeof image === 'string' &&
                /^https:\/\/\S{1,480}$/.test(image) && { image }),
            }
          : undefined
      if (inventory.has(barcode)) {
        if (
          inventory.get(barcode) !== count ||
          JSON.stringify(inventory.catalog.get(barcode)) !==
            JSON.stringify(item)
        )
          conflicts.add(barcode)
        continue
      }
      inventory.set(barcode, count)
      if (item) inventory.catalog.set(barcode, item)
    }
    for (const barcode of conflicts) {
      inventory.delete(barcode)
      inventory.catalog.delete(barcode)
    }
    inventory.skipped = bad + conflicts.size
    if (!inventory.size || inventory.skipped > considered / 2) throw Error()
    return inventory
  } catch {
    throw Error('avivError')
  }
}
export function planInventory(db, stock, limit = 100) {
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
    .slice(0, limit)
  return {
    drafts,
    changes,
    matched,
    blocked,
    skipped: stock.skipped || 0,
    unknown: stock.size - matched,
    unmatched: db.products.length - matched,
    hash: createHash('sha256')
      .update(JSON.stringify({ changes, drafts }))
      .digest('hex'),
  }
}

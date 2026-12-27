import { randomInt, randomBytes } from 'node:crypto'
import { avivReady, fetchInventory, planInventory } from './aviv.js'
import { fillImages } from './images.js'
import { pushStaff, paidMessage } from './push.js'
import { reportSales } from './sales.js'
import { growReady, reconcilePayments } from './grow.js'
import { run, opsGet, opsPut, lease } from '../db.js'
export const defaults = { auto: false, publish: true, images: true, cat: 0 }
export const interval = 10 * 60000
const id = () => randomBytes(32).toString('hex')
export const getConfig = async () => ({
  ...defaults,
  ...(await opsGet('config')),
})
// Applies a full register feed. Items missing from the feed are left untouched.
export function applyFeed(d, feed, { cat, publish, now = Date.now() }) {
  const plan = planInventory(d, feed, 5000)
  const change = (p, to) => {
    d.history.push({
      id: id(),
      product: p.id,
      from: p.stock,
      to,
      by: 0,
      date: now,
    })
    p.stock = to
  }
  const touched = new Set()
  const byId = new Map(d.products.map((p) => [p.id, p]))
  for (const c of plan.changes) {
    change(byId.get(c.id), c.to)
    touched.add(c.id)
  }
  for (const p of d.products) {
    const row = feed.catalog?.get(p.barcode?.trim())
    if (!row) continue
    if (p.price !== row.price) {
      p.price = row.price
      if (p.sale >= p.price) p.sale = 0
      touched.add(p.id)
    }
    if (!p.img && row.image) {
      p.img = row.image
      touched.add(p.id)
    }
    // A name edited in the shop wins until the register itself changes the name.
    if (p.pos !== row.name) {
      if (p.pos !== undefined)
        p.n = p.n.map((x) => (x === p.pos ? row.name : x))
      p.pos = row.name
      touched.add(p.id)
    }
  }
  for (const key of touched) {
    const p = byId.get(key)
    p.version = (p.version || 1) + 1
  }
  const usable = d.categories.filter((c) => c.id !== 21)
  const fallback = usable.find((c) => c.id === cat)
  let created = 0
  for (const row of fallback ? plan.drafts : []) {
    let key
    do key = randomInt(100000, 999999999)
    while (byId.has(key))
    const p = {
      id: key,
      active: !!publish,
      version: 1,
      barcode: row.barcode,
      pos: row.name,
      n: Array(4).fill(row.name),
      price: row.price,
      cat: (usable.find((c) => c.n.includes(row.category)) || fallback).id,
      unit: '1',
      stock: 0,
      sale: 0,
      brand: '',
      img: row.image || '',
    }
    if (row.stock) change(p, row.stock)
    byId.set(key, p)
    d.products.push(p)
    created++
  }
  if (created)
    d.notifications.push({
      id: id(),
      kind: 'imported',
      date: now,
      ref: created,
    })
  if (touched.size)
    d.notifications.push({
      id: id(),
      kind: 'synced',
      date: now,
      ref: touched.size,
    })
  return {
    created,
    updated: touched.size,
    blocked: plan.blocked,
    skipped: plan.skipped,
  }
}
export async function tick() {
  if (!(await lease('tick', interval - 30000))) return null
  const config = await getConfig()
  const result = {}
  // One failing service must not hold back the others.
  const attempt = async (name, fn) => {
    try {
      result[name] = await fn()
    } catch (e) {
      console.error(name, e.code || e.name)
    }
  }
  if (growReady())
    await attempt('payments', () =>
      reconcilePayments(undefined, undefined, (o) => pushStaff(paidMessage(o))),
    )
  await attempt('sales', () => reportSales())
  if (config.auto && avivReady()) {
    const previous = await opsGet('sync')
    try {
      const feed = await fetchInventory()
      result.sync = {
        ok: true,
        at: Date.now(),
        ...(await run((d) => applyFeed(d, feed, config))),
      }
    } catch (e) {
      result.sync = {
        ok: false,
        at: Date.now(),
        error: ['avivError', 'duplicateBarcode'].includes(e.message)
          ? e.message
          : 'retry',
      }
      if (previous?.ok !== false)
        await pushStaff(
          {
            title: 'סנכרון הקופה נכשל',
            body: 'המלאי באתר לא התעדכן. בדקו את מסך החיבורים.',
            tag: 'sync',
            url: '/admin',
          },
          { roles: ['owner', 'manager'] },
        )
    }
    await opsPut('sync', result.sync)
  }
  if (config.images) await attempt('images', () => fillImages(40))
  return result
}

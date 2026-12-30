import {
  avivReady,
  fetchInventory,
  planInventory,
} from '../integrations/aviv.js'
import {
  paypalReady,
  createPayment,
  settlePayment,
  confirmRefund,
  testPayment,
  payTest,
  release,
} from '../integrations/paypal.js'
import { onPaid } from '../integrations/paid.js'
import { run, storefront, hash, token, digest, media } from '../db.js'
import { quote } from '../pricing.js'
import { randomInt } from 'node:crypto'
import { gzipSync } from 'node:zlib'
import { reportSales, salesReady } from '../integrations/sales.js'
import { waitUntil } from '@vercel/functions'
import { opsGet, opsPut } from '../db.js'
import { tick, getConfig } from '../integrations/auto.js'
import { findImage, fillImages, imageBarcode } from '../integrations/images.js'
import {
  publicKey,
  subscribe,
  unsubscribe,
  pushStaff,
  orderMessage,
} from '../integrations/push.js'
// Store traffic keeps the sync fresh between scheduler runs without delaying anyone.
let nextTick = 0
function background() {
  if (!process.env.VERCEL || Date.now() < nextTick) return
  nextTick = Date.now() + 60000
  waitUntil(tick().catch((e) => console.error('sync', e.code || e.name)))
}
// Sent compressed: a full catalog would otherwise exceed the response size limit.
function reply(req, res, data) {
  const text = JSON.stringify(data)
  if (
    text.length < 50000 ||
    !/\bgzip\b/.test(req.headers['accept-encoding'] || '')
  )
    return res.json(data)
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Content-Encoding', 'gzip')
  res.setHeader('Vary', 'Accept-Encoding')
  res.end(gzipSync(text))
}
const staffActions = ['pushKey', 'subscribe', 'unsubscribe', 'pushTest']
const managerActions = ['autoState', 'autoConfig', 'findImage', 'findImages']
async function operations(a, v, user) {
  if (a === 'pushKey') return publicKey()
  if (a === 'subscribe') return (await subscribe(user.id, v), true)
  if (a === 'unsubscribe') return (await unsubscribe(user.id, v.endpoint), true)
  if (a === 'pushTest')
    return pushStaff(
      {
        title: 'שלומי מרקט',
        body: 'ההתראות פועלות במכשיר הזה',
        tag: 'test',
        url: '/admin',
      },
      { roles: allowed, user: user.id },
    )
  if (a === 'autoState')
    return {
      config: await getConfig(),
      sync: await opsGet('sync'),
      sales: salesReady() ? (await opsGet('sales')) || {} : null,
    }
  if (a === 'autoConfig') {
    check(
      ['auto', 'publish', 'images'].every((k) => typeof v[k] === 'boolean') &&
        Number.isSafeInteger(v.cat) &&
        (!v.auto || v.cat),
    )
    const { auto, publish, images, cat } = v
    await opsPut('config', { auto, publish, images, cat })
    return true
  }
  if (a === 'findImage') {
    check(imageBarcode(v.barcode))
    return findImage(v.barcode)
  }
  return fillImages(20)
}
function check(test, msg = 'invalid') {
  if (!test) throw Error(msg)
}
const text = (s, max = 160) =>
  typeof s === 'string' ? s.trim().slice(0, max) : ''
const num = (x) => Number.isFinite(x) && x >= 0 && x <= 1e6
const emailOk = (s) => /^\S+@\S+\.\S+$/.test(s)
const phoneOk = (s) =>
  /^\+?[\d -]{8,18}$/.test(s) && s.replace(/\D/g, '').length >= 8
const allowed = ['owner', 'manager', 'worker', 'orders']
const safe = (u) => {
  if (u) {
    let { pass, ...rest } = u
    return rest
  }
}
const uniqueId = (rows, lo, hi) => {
  let id
  do {
    id = randomInt(lo, hi)
  } while (rows.some((x) => x.id === id))
  return id
}
const imageOk = (s) =>
  !s || (typeof s === 'string' && /^(https:\/\/|\/[^/])/.test(s))
const words = (a) =>
  Array.isArray(a) &&
  a.length <= 4 &&
  a.every((x) => !x || typeof x === 'string')
const attempts = new Map()
function sessionUser(d, id) {
  const session = d.sessions.find((x) => x.id === id && x.until > Date.now())
  return session && d.users.find((x) => x.id === session.user)
}
function publicOrder(o) {
  const { internal, requestKey, register, ...safe } = o
  return safe
}
function openStore(s) {
  return (
    s.accepting === true &&
    s.phone &&
    s.address &&
    s.terms?.trim() &&
    (s.cash || paypalReady())
  )
}
export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'private,no-store')
  try {
    if (req.method === 'GET') {
      const m = await media(req.query.id)
      check(m)
      res.setHeader('Content-Type', 'image/webp')
      res.setHeader('Cache-Control', 'public,max-age=31536000,immutable')
      return res.end(Buffer.from(m.src, 'base64'))
    }
    check(
      req.method === 'POST' &&
        req.headers['x-market'] === '1' &&
        req.headers['content-type']?.startsWith('application/json'),
    )
    const b = req.body,
      a = b.action,
      v = b.value || {},
      sid = digest(
        req.headers.cookie?.match(/(?:^|; *)sm=([a-f\d]{64})/)?.[1] || '',
      )
    if (['login', 'register', 'track', 'order'].includes(a)) {
      let key = req.headers['x-real-ip'] || req.socket.remoteAddress,
        now = Date.now(),
        r = attempts.get(key)
      if (!r || r.until < now)
        attempts.set(key, (r = { count: 0, until: now + 60000 }))
      check(++r.count < 35, 'retry')
    }
    if (a === 'init') {
      const data = await storefront(sid)
      background()
      return reply(req, res, {
        ...data,
        online: paypalReady(),
        accepting: data.demo || Boolean(openStore(data.settings)),
      })
    }
    if (staffActions.includes(a) || managerActions.includes(a)) {
      const user = await run((d) => sessionUser(d, sid))
      check(
        (staffActions.includes(a) ? allowed : ['owner', 'manager']).includes(
          user?.role,
        ),
        'denied',
      )
      return res.json(await operations(a, v, user))
    }
    // The buyer is back from PayPal, or staff refunded there: ask PayPal first.
    if (a === 'testPay') {
      const paid = await run((d) => {
        check(
          ['owner', 'manager'].includes(sessionUser(d, sid)?.role),
          'denied',
        )
        check(!paypalReady() && typeof v.ref === 'string')
        return payTest(d, v.ref)
      })
      if (paid) await onPaid(paid)
      return res.json({ paymentStatus: 'paid' })
    }
    if (a === 'paymentState' && paypalReady() && typeof v.ref === 'string') {
      const id = await run(
        (d) =>
          d.payments.find((x) => x.ref === v.ref && !x.transactionId && !x.test)
            ?.id,
      )
      if (id)
        await settlePayment(id, { onPaid }).catch((e) =>
          console.error('paypal', e.message),
        )
    }
    if (a === 'status' && v.status === 6 && paypalReady()) {
      const refundable = await run(
        (d) =>
          ['owner', 'manager', 'orders'].includes(sessionUser(d, sid)?.role) &&
          d.orders.some(
            (o) =>
              o.id === v.id &&
              !o.test &&
              o.payment === 'paypal' &&
              o.paymentStatus === 'paid',
          ),
      )
      if (refundable) await confirmRefund(v.id).catch(() => {})
    }
    let feed
    if (['syncPreview', 'syncApply', 'importDrafts'].includes(a)) {
      const permitted = await run((d) =>
        ['owner', 'manager'].includes(sessionUser(d, sid)?.role),
      )
      check(permitted, 'denied')
      feed = await fetchInventory()
    }
    let cookie
    const result = await run((d) => {
      let now = Date.now(),
        session = d.sessions.find((x) => x.id === sid && x.until > now),
        u = session && d.users.find((x) => x.id === session.user),
        admin = allowed.includes(u?.role),
        manage = ['owner', 'manager'].includes(u?.role),
        inventory = manage || u?.role === 'worker',
        orders = manage || u?.role === 'orders'
      const auth = (t) => check(t, 'denied')
      function notify(kind, id) {
        d.notifications.push({ kind, id: token(), ref: id, date: now })
      }
      function stock(p, n) {
        check(num(n) && Number.isInteger(n), 'stockError')
        if (p.stock === n) return
        d.history.push({
          id: token(),
          product: p.id,
          from: p.stock,
          to: n,
          by: u?.id || 0,
          date: now,
        })
        p.stock = n
        if (n <= 5) notify(n ? 'low' : 'out', p.id)
      }
      if (a === 'staff') return admin ? safe(u) : null
      if (['syncPreview', 'syncApply', 'importDrafts'].includes(a)) {
        auth(manage)
        const plan = planInventory(d, feed)
        if (a === 'syncPreview')
          return {
            ...plan,
            changes: plan.changes.slice(0, 150),
            count: plan.changes.length,
          }
        check(v.hash === plan.hash, 'conflict')
        if (a === 'importDrafts') {
          const cat = d.categories.find((c) => c.id === v.cat && c.id !== 21)
          check(cat && plan.drafts.length, 'invalid')
          for (const row of plan.drafts) {
            const product = {
              id: uniqueId(d.products, 100000, 999999999),
              active: false,
              version: 1,
              barcode: row.barcode,
              n: Array(4).fill(row.name),
              price: row.price,
              cat: cat.id,
              unit: '1',
              stock: 0,
              sale: 0,
              brand: '',
              img: '',
            }
            stock(product, row.stock)
            d.products.push(product)
          }
          d.notifications.push({
            id: token(),
            kind: 'imported',
            date: now,
            ref: plan.drafts.length,
          })
          return plan.drafts.length
        }
        for (const row of plan.changes)
          stock(
            d.products.find((p) => p.id === row.id),
            row.to,
          )
        d.notifications.push({
          id: token(),
          kind: 'synced',
          date: now,
          ref: plan.changes.length,
        })
        return plan.changes.length
      }
      if (a === 'changePassword') {
        auth(admin)
        check(
          typeof v.current === 'string' &&
            hash(v.current, u.pass.split(':')[0]) === u.pass &&
            typeof v.password === 'string' &&
            v.password.length >= 12 &&
            v.password.length <= 128,
          'credentials',
        )
        u.pass = hash(v.password)
        d.sessions = d.sessions.filter((x) => x.user !== u.id || x.id === sid)
        return true
      }
      if (a === 'paymentState') {
        check(typeof v.ref === 'string' && v.ref.length === 64)
        const rec = d.payments.find((x) => x.ref === v.ref)
        const o = rec && d.orders.find((x) => x.id === rec.order)
        check(o, 'notFound')
        return { id: o.id, paymentStatus: o.paymentStatus }
      }
      if (a === 'register' || a === 'login') {
        let email = text(v.email).toLowerCase()
        check(
          emailOk(email) &&
            typeof v.password === 'string' &&
            v.password.length >= 8 &&
            v.password.length <= 128,
          'credentials',
        )
        let person = d.users.find((x) => x.email === email)
        if (a === 'register') {
          check(!person && text(v.name), 'credentials')
          person = {
            id: uniqueId(d.users, 100000, 999999999),
            name: text(v.name),
            email,
            pass: hash(v.password),
            role: 'customer',
            date: now,
          }
          d.users.push(person)
        } else
          check(
            person &&
              hash(v.password, person.pass.split(':')[0]) === person.pass,
            'credentials',
          )
        if (v.staff) auth(allowed.includes(person.role))
        cookie = token()
        d.sessions = d.sessions.filter((x) => x.until > now && x.id !== sid)
        d.sessions.push({
          id: digest(cookie),
          user: person.id,
          until: now + 604800000,
        })
        return safe(person)
      }
      if (a === 'logout') {
        cookie = ''
        d.sessions = d.sessions.filter((x) => x.id !== sid)
        return true
      }
      if (a === 'profile') {
        auth(u)
        if (v.name) {
          u.name = text(v.name)
          u.phone = text(v.phone)
          u.addresses = text(v.addresses, 1500)
        }
        if (v.saved) {
          check(
            JSON.stringify(v.saved).length < 30000 &&
              Array.isArray(v.saved.fav) &&
              Array.isArray(v.saved.lists) &&
              v.saved.lists.every(
                (l) => typeof l.name === 'string' && Array.isArray(l.ids),
              ),
          )
          u.saved = v.saved
        }
        return safe(u)
      }
      if (a === 'track') {
        const o = d.orders.find(
          (o) => o.id === Number(v.id) && o.phone && o.phone === text(v.phone),
        )
        check(o, 'notFound')
        return {
          id: o.id,
          status: o.status,
          date: o.date,
          delivery: o.delivery,
        }
      }
      if (a === 'quote' || a === 'order') {
        check(
          v.cart &&
            Object.keys(v.cart).every((id) => /^[1-9][0-9]*$/.test(id)) &&
            typeof v.delivery === 'boolean',
        )
        // Managers may rehearse a paid order until PayPal is connected.
        const test =
          v.test === true &&
          !paypalReady() &&
          ['owner', 'manager'].includes(u?.role)
        let requestKey
        if (a === 'order' && !d.demo) {
          check(
            typeof v.key === 'string' && /^[a-f0-9-]{36}$/.test(v.key),
            'invalid',
          )
          requestKey = digest(v.key)
          const previous = d.orders.find((o) => o.requestKey === requestKey)
          if (previous) {
            check(
              previous.user === (u?.id || 0) &&
                previous.email === text(v.email) &&
                previous.total === v.total,
              'conflict',
            )
            const rec = d.payments.find((x) => x.order === previous.id)
            if (previous.status === 6 || previous.paymentStatus === 'failed')
              throw Error('paymentError')
            if (previous.paymentStatus === 'pending' && !rec)
              throw Error('retry')
            return {
              ...publicOrder(previous),
              redirect:
                previous.paymentStatus === 'pending' ? rec?.url : undefined,
              ref: previous.paymentStatus === 'pending' ? rec?.ref : undefined,
            }
          }
          check(test || openStore(d.settings), 'closedStore')
          check(
            v.agreed === 'on' && v.revision === d.settings.revision,
            'termsError',
          )
        }
        const q = quote(
          d,
          v.cart,
          !!v.delivery,
          text(v.code),
          text(v.city),
          a === 'order',
        )
        if (a === 'quote') return q
        let o = {
          ...q,
          user: u?.id || 0,
          id: uniqueId(d.orders, 10000000, 99999999),
          date: now,
          status: 0,
        }
        for (let k of [
          'name',
          'email',
          'phone',
          'city',
          'street',
          'house',
          'apt',
          'floor',
          'notes',
          'instructions',
          'payment',
        ])
          o[k] = text(v[k], 500)
        if (['card', 'paypal'].includes(o.payment)) {
          o.method = o.payment
          o.payment = 'paypal'
          if (test) o.test = true
        }
        check(
          o.name &&
            phoneOk(o.phone) &&
            emailOk(o.email) &&
            (!o.delivery || (o.city && o.street && o.house)) &&
            ((o.payment === 'paypal' &&
              (test || paypalReady()) &&
              q.total > 0) ||
              (d.demo && o.payment === 'later') ||
              ((d.demo || d.settings.cash) &&
                o.payment === (o.delivery ? 'courier' : 'pickup'))),
        )
        check(v.total === q.total, 'changed')
        for (let row of q.items) {
          let p = d.products.find((p) => p.id === row.id)
          stock(p, p.stock - row.qty)
        }
        if (q.code) d.promos.find((p) => p.code === q.code).used++
        o.requestKey = requestKey
        o.termsRevision = d.settings.revision
        if (o.payment === 'paypal') o.paymentStatus = 'pending'
        d.orders.push(o)
        notify('received', o.id)
        return { ...publicOrder(o), startPayment: o.payment === 'paypal' }
      }
      auth(admin)
      if (a === 'admin')
        return {
          connections: manage
            ? {
                paypal: paypalReady(),
                aviv: avivReady(),
                sandbox: process.env.PAYPAL_MODE === 'sandbox',
              }
            : null,
          products: inventory ? d.products : [],
          categories: d.categories,
          orders: orders ? d.orders.map(({ requestKey, ...o }) => o) : [],
          users: manage
            ? d.users.map(({ id, name, email, role, date, phone }) => ({
                id,
                name,
                email,
                role,
                date,
                phone,
              }))
            : [],
          promos: manage ? d.promos : [],
          settings: d.settings,
          history: inventory ? d.history : [],
          notifications: d.notifications,
        }
      if (a === 'status') {
        auth(orders)
        let o = d.orders.find((x) => x.id === v.id)
        check(o && Number.isInteger(v.status) && v.status >= 0 && v.status <= 6)
        if (o.status !== v.status) {
          check(o.status !== 6)
          if (o.payment === 'paypal') {
            check(o.paymentStatus === 'paid' || v.status === 6, 'pending')
            check(
              v.status !== 6 || o.test || o.paymentStatus !== 'paid',
              'refundFirst',
            )
          }
          if (v.status === 6) {
            for (let item of o.items) {
              let p = d.products.find((p) => p.id === item.id)
              if (p) stock(p, p.stock + item.qty)
            }
            const promo = o.code && d.promos.find((p) => p.code === o.code)
            if (promo?.used) promo.used--
            notify('canceled', o.id)
          }
          if (v.status === 5) notify('completed', o.id)
          o.status = v.status
        }
        o.internal = text(v.internal, 1000)
        return true
      }
      if (a === 'role') {
        auth(u.role === 'owner')
        let x = d.users.find((x) => x.id === v.id)
        check(x && x.id !== u.id && [...allowed, 'customer'].includes(v.role))
        x.role = v.role
        d.sessions = d.sessions.filter((s) => s.user !== x.id)
        return true
      }
      if (a === 'stock') {
        auth(inventory)
        const p = d.products.find((x) => x.id === v.id)
        check(p && (d.demo || v.before === p.stock), 'conflict')
        stock(p, v.stock)
        return true
      }
      auth(manage)
      if (a === 'upload') {
        check(
          typeof v.src === 'string' &&
            v.src.startsWith('UklGR') &&
            v.src.length < 900000,
        )
        let id = token()
        d.media.push({ id, src: v.src })
        return '/api/shop?id=' + id
      }
      if (a === 'settings') {
        check(!v.terms || typeof v.terms === 'string')
        check(
          [v.minimum, v.free, v.fee].every(num) &&
            (!v.phone || phoneOk(v.phone)) &&
            (!v.email || emailOk(v.email)) &&
            (!v.whatsapp || phoneOk(v.whatsapp)) &&
            (!v.deliveryHours || typeof v.deliveryHours === 'string') &&
            Array.isArray(v.banners) &&
            JSON.stringify(v).length < 30000,
        )
        for (let k of [
          'zones',
          'phone',
          'email',
          'whatsapp',
          'hours',
          'address',
          'about',
        ])
          check(typeof v[k] === 'string')
        check(
          imageOk(v.logo) &&
            v.banners.length <= 4 &&
            v.banners.every(
              (b) =>
                !b ||
                (imageOk(b.img) &&
                  (!b.title || words(b.title)) &&
                  (!b.sub || words(b.sub))),
            ),
        )
        if (!d.demo) {
          check(v.revision === d.settings.revision, 'conflict')
          check(
            typeof v.terms === 'string' &&
              typeof v.cash === 'boolean' &&
              typeof v.accepting === 'boolean',
          )
          if (v.accepting)
            check(
              openStore(v) && d.products.some((p) => p.active && p.stock),
              'setupRequired',
            )
          v.revision = d.settings.revision + 1
        }
        d.settings = v
        return true
      }
      let table = b.table
      check(['products', 'categories', 'promos'].includes(table))
      let rows = d[table]
      if (a === 'delete') {
        check(
          !(
            table === 'categories' &&
            (v.id === 21 ||
              d.products.some((p) => p.cat === v.id) ||
              rows.some((c) => c.parent === v.id))
          ),
          'inUse',
        )
        if (table === 'products')
          check(
            !d.orders.some(
              (o) => o.status < 5 && o.items.some((i) => i.id === v.id),
            ),
            'conflict',
          )
        d[table] = rows.filter((r) => r.id !== v.id)
        return true
      }
      check(a === 'save')
      for (let item of Array.isArray(v) ? v : [v]) {
        check(
          item && typeof item === 'object' && !Object.hasOwn(item, '__proto__'),
        )
        let old = rows.find((r) => r.id === item.id),
          id = old?.id || uniqueId(rows, 100000, 999999999)
        if (table !== 'promos')
          check(
            item.n?.length === 4 &&
              item.n.every((x) => text(x)) &&
              (!item.img || /^(https:\/\/|\/[^/])/.test(item.img)),
          )
        if (table === 'products') {
          check(
            ['brand', 'barcode', 'unit'].every(
              (k) => item[k] === undefined || typeof item[k] === 'string',
            ) &&
              (!item.description || words(item.description)),
          )
          item.id = id
          item.barcode = text(item.barcode)
          check(
            !item.barcode ||
              !rows.some((p) => p.id !== id && p.barcode === item.barcode),
            'duplicateBarcode',
          )
          if (!d.demo && old)
            check(
              item.version === (old.version || 1) &&
                item.previousStock === old.stock,
              'conflict',
            )
          item.version = (old?.version || 0) + 1
          delete item.previousStock
          check(
            num(item.price) &&
              item.price > 0 &&
              num(item.sale) &&
              item.sale < item.price &&
              d.categories.some((c) => c.id === item.cat),
          )
          let qty = item.stock
          item.stock = old?.stock || 0
          stock(item, qty)
        } else if (table === 'promos') {
          item.code = text(item.code).toUpperCase()
          check(
            !item.code ||
              !rows.some((r) => r.id !== id && r.code === item.code),
          )
          check(
            num(item.value) &&
              item.value > 0 &&
              num(item.limit) &&
              ['special', 'percent', 'bundle', 'fixed'].includes(item.kind) &&
              (item.kind !== 'percent' || item.value <= 100) &&
              (item.kind !== 'bundle' ||
                (Number.isInteger(item.x) &&
                  item.x > 0 &&
                  Number.isInteger(item.value))),
          )
          check(!item.start || !item.end || item.start <= item.end)
          check(!item.limit || item.code)
          item.used = old?.used || 0
        } else
          check(
            num(item.rank) &&
              (!item.parent ||
                (item.parent !== id &&
                  rows.some((c) => c.id === item.parent && !c.parent))),
          )
        if (old) Object.assign(old, item)
        else rows.push({ ...item, id })
      }
      return true
    })
    if (cookie !== undefined)
      res.setHeader(
        'Set-Cookie',
        'sm=' +
          cookie +
          '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' +
          (cookie ? 604800 : 0) +
          (process.env.VERCEL ? '; Secure' : ''),
      )
    if (a === 'order' && result.startPayment) {
      const order = result
      let payment
      try {
        payment = order.test ? testPayment(order) : await createPayment(order)
      } catch {
        await run((d) => {
          const o = d.orders.find((x) => x.id === order.id)
          if (o?.paymentStatus === 'pending' && o.status !== 6) {
            release(d, o)
            o.paymentStatus = 'failed'
            d.notifications.push({
              id: token(),
              kind: 'failed',
              date: Date.now(),
              ref: o.id,
            })
          }
        })
        throw Error('paymentError')
      }
      await run((d) => {
        const o = d.orders.find((x) => x.id === order.id)
        check(
          o?.status !== 6 &&
            !d.payments.some(
              (p) => p.order === order.id || p.id === payment.id,
            ),
          'conflict',
        )
        d.payments.push(payment)
      })
      return res.json({
        id: order.id,
        redirect: payment.url,
        ref: payment.ref,
        test: order.test,
      })
    }
    // startPayment is false only for a newly stored order that needs no online payment.
    if (a === 'order' && result.startPayment === false)
      await pushStaff(orderMessage(result))
    if (
      salesReady() &&
      ((a === 'order' && result.startPayment === false) ||
        (a === 'status' && v.status === 6))
    )
      await reportSales().catch((e) => console.error('sales', e.name))
    if (a === 'admin') background()
    reply(req, res, result)
  } catch (e) {
    let error = [
      'stockError',
      'notConfigured',
      'conflict',
      'avivError',
      'duplicateBarcode',
      'closedStore',
      'termsError',
      'paymentError',
      'pending',
      'refundFirst',
      'setupRequired',
      'badCode',
      'minimum',
      'zoneError',
      'invalid',
      'credentials',
      'notFound',
      'denied',
      'retry',
      'changed',
      'inUse',
    ].includes(e.message)
      ? e.message
      : 'retry'
    if (error === 'retry') console.error(e.code, e.name)
    res.status(error === 'denied' ? 403 : 400).json({ error })
  }
}

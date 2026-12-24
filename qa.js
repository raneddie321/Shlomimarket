import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { randomUUID } from 'node:crypto'
const url = 'http://localhost:3021'
const b = await chromium.launch({
  executablePath: process.env.CHROME || '/usr/bin/chromium',
  args: ['--no-sandbox'],
})
try {
  const page = await b.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const client = () => {
    let cookie = ''
    return async (action, value = {}, table, reason) => {
      const r = await fetch(url + '/api/shop', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-market': '1',
          cookie,
        },
        body: JSON.stringify({ action, value, table }),
      })
      if (r.headers.get('set-cookie'))
        cookie = r.headers.get('set-cookie').split(';')[0]
      const res = await r.json()
      assert.equal(res.error, reason, action + ' ' + (res.error || 'ok'))
      return res
    }
  }
  const admin = client(),
    guest = client(),
    customer = client()
  let data = await guest('init')
  assert.equal(data.products.length, 250)
  assert.equal(data.categories.length, 21)
  for (let p of data.products) assert(p.n.length === 4 && p.n.every(Boolean))
  await guest('admin', {}, null, 'denied')
  await admin('login', {
    email: 'owner@example.invalid',
    password: process.env.ADMIN_PASSWORD,
  })
  let uuid = randomUUID(),
    creds = {
      name: 'QA',
      email: uuid + '@example.invalid',
      password: randomUUID(),
    }
  const user = await customer('register', creds)
  await customer('logout')
  await customer('login', creds)
  await customer('admin', {}, null, 'denied')
  console.log('catalog, guest, authentication and authorization passed')
  let prod = {
    n: ['בדיקה', 'Test', 'اختبار', 'Тест'],
    cat: 1,
    active: true,
    price: 23,
    sale: 0,
    stock: 4,
    barcode: uuid,
  }
  await admin('save', prod, 'products')
  prod = (await admin('admin')).products.find((p) => p.barcode === uuid)
  assert(prod.id)
  await admin('save', { ...prod, price: 20 }, 'products')
  await admin('stock', { id: prod.id, stock: 2 })
  await admin(
    'save',
    { kind: 'percent', code: uuid, value: 25, limit: 1, active: true },
    'promos',
  )
  const order = {
    ...creds,
    phone: '0000000000',
    cart: { [prod.id]: 1 },
    price: 0.01,
    delivery: false,
    payment: 'pickup',
    code: uuid,
    total: 15,
  }
  let bill = await guest('quote', order)
  assert.equal(bill.total, 15)
  await guest('order', { ...order, total: 0.01 }, null, 'changed')
  await guest('order', { ...order, cart: { [prod.id]: 3 } }, null, 'stockError')
  const o = await guest('order', order)
  assert.equal(o.total, 15)
  await guest('order', order, null, 'badCode')
  await guest('track', { ...o, phone: '123456789' }, null, 'notFound')
  await admin('status', { id: o.id, status: 2, internal: 'QA' })
  let tracked = await guest('track', o)
  assert.equal(tracked.status, 2)
  assert(!tracked.internal)
  let authOrder = {
    ...order,
    delivery: true,
    payment: 'courier',
    city: 'QA',
    house: '1',
    street: 'Test',
    code: '',
    total: 40,
  }
  const outcomes = await Promise.allSettled([
    customer('order', authOrder),
    customer('order', authOrder),
  ])
  assert.equal(outcomes.filter((r) => r.status === 'fulfilled').length, 1)
  assert.equal((await customer('init')).orders.length, 1)
  let state = await admin('admin')
  assert.equal(state.products.find((p) => p.id === prod.id).stock, 0)
  assert(state.orders.some((x) => x.id === o.id))
  await admin('status', { id: o.id, status: 6 })
  assert.equal(
    (await admin('admin')).products.find((p) => p.id === prod.id).stock,
    1,
  )
  await admin('delete', prod, 'products', 'conflict')
  const open = state.orders.find(
    (x) => x.id !== o.id && x.items.some((i) => i.id === prod.id),
  )
  await admin('status', { id: open.id, status: 6 })
  await admin('delete', prod, 'products')
  await admin(
    'delete',
    state.promos.find((p) => p.code === uuid.toUpperCase()),
    'promos',
  )
  assert(!(await admin('admin')).products.some((p) => p.barcode === uuid))
  console.log(
    'product CRUD, stock, coupon, tamper protection, order, concurrency, history, status, tracking, cancellation passed',
  )
  await page.goto(url)
  page.setDefaultTimeout(16000)
  let el = (s) => page.locator(s).first(),
    click = (s) => el(s).click()
  await el('.hero').waitFor()
  await click('.category')
  await el('.grid article').waitFor()
  await el('.search input').fill('Cucumber')
  await el('.search input').press('Enter')
  await click('article .product')
  await el('dialog .detail').waitFor()
  await click('dialog .detail .primary')
  await click('dialog .modalTitle button')
  await page.reload()
  await click('.basket')
  assert((await el('.cartRow').innerText()).includes('מלפפונים'))
  await click('.cartRow .step button')
  assert.equal(await el('.cartRow .step').innerText(), '2')
  await click('.cartRow button[aria-label="מחיקה"]')
  await el('.empty').waitFor()
  await click('dialog .empty button')
  console.log(
    'home, category, search, detail, add, refresh, quantity and removal passed',
  )
  for (const [i, dir] of ['rtl', 'ltr', 'rtl', 'ltr'].entries()) {
    await page.locator('.language select').selectOption(String(i))
    for (let width of [320, 390, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 920 })
      await page.waitForTimeout(130)
      assert.equal(await page.locator('html').getAttribute('dir'), dir)
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - innerWidth,
      )
      if (overflow > 1)
        errors.push('overflow ' + i + ' ' + width + ' ' + overflow)
    }
  }
  await page.locator('.language select').selectOption('0')
  await click('.basket')
  await click('.modalTitle button')
  await click('.login')
  await el('[name=email]').fill('owner@example.invalid')
  await el('[name=password]').fill(process.env.ADMIN_PASSWORD)
  await click('dialog .primary')
  await el('.stats').waitFor()
  await page.screenshot({ path: '/tmp/dashboard.png' })
  await click('.admin aside button:nth-of-type(3)')
  await el('td').waitFor()
  assert.deepEqual(errors, [])
  console.log(
    'four languages, RTL/LTR, responsive layout and admin browser login passed',
  )
} finally {
  await b.close()
}

// Start testing/dev.js first (PORT=3044). Saves screenshots to the folder in SHOTS.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
const origin = 'http://localhost:' + (process.env.PORT || 3044)
const shots = process.env.SHOTS
const browser = await chromium.launch({
  channel: process.env.CHANNEL || undefined,
})
const context = await browser.newContext({
  viewport: { width: 412, height: 860 },
  permissions: ['notifications'],
})
const page = await context.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
page.setDefaultTimeout(12000)
const shot = (n) => shots && page.screenshot({ path: `${shots}/${n}.png` })
await page.goto(origin + '/admin')
await page.fill('[name=email]', 'owner@shlomi.invalid')
await page.fill('[name=password]', 'local-test-owner')
await page.click('form button.primary')
await page.locator('.staffTabs').waitFor()
const open = async (name) => {
  await page.locator('.staffTabs button').last().click()
  await page.locator('aside button', { hasText: name }).click()
}
await open('חיבורים')
const auto = page.getByLabel('עדכון מלאי, מחיר ושם מהקופה')
await auto.check()
const saveButton = page.getByRole('button', { name: 'שמירה', exact: true })
assert.ok(await saveButton.isDisabled(), 'a category is required')
await page.getByLabel('קטגוריה למוצרים חדשים').selectOption({ index: 2 })
await shot('connections')
await saveButton.click()
await page.waitForTimeout(600)
await open('התראות')
await shot('alerts')
assert.ok(await page.getByText('הפעלת התראות במכשיר הזה').count())
const cdp = await context.newCDPSession(page)
await cdp.send('ServiceWorker.enable')
const versions = new Promise((ok) =>
  cdp.on('ServiceWorker.workerRegistrationUpdated', (e) => {
    const r = e.registrations.find((r) => !r.isDeleted)
    if (r) ok(r.registrationId)
  }),
)
await page.evaluate(async () => {
  await navigator.serviceWorker.register('/sw.js')
  await navigator.serviceWorker.ready
})
await cdp.send('ServiceWorker.deliverPushMessage', {
  origin,
  registrationId: await versions,
  data: JSON.stringify({ title: 'הזמנה חדשה #1', body: 'x', tag: 'order-1' }),
})
await page.waitForTimeout(800)
const shown = await page.evaluate(async () =>
  (await (await navigator.serviceWorker.ready).getNotifications()).map(
    (n) => n.title,
  ),
)
assert.deepEqual(shown, ['הזמנה חדשה #1'])
await open('מוצרים')
await page.getByRole('button', { name: 'יצירה' }).first().click()
await page.getByLabel('ברקוד', { exact: true }).fill('7290000066318')
await page.getByRole('button', { name: 'חיפוש תמונה לפי ברקוד' }).click()
await page.locator('.editor img[src*="openfoodfacts"]').first().waitFor()
await page.waitForTimeout(1500)
await shot('product')
assert.deepEqual(errors, [])
console.log('browser checks passed')
await browser.close()

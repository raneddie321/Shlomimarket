import { chromium } from 'playwright'
const b = await chromium.launch({
  executablePath: '/usr/bin/chromium',
  args: ['--no-sandbox'],
})
const p = await b.newPage({ viewport: { width: 390, height: 844 } })
p.setDefaultTimeout(14000)
p.on('pageerror', (e) => console.error(e.message))
try {
  await p.goto('http://127.0.0.1:3033')
  await p.locator('article .add').first().click()
  await p.locator('.basket').click()
  await p.locator('dialog .primary.wide').click()
  await p.locator('dialog .switch button').last().click()
  for (let [k, v] of Object.entries({
    name: 'QA Buyer',
    email: 'qa@example.invalid',
    phone: '0000000000',
  }))
    await p.locator('dialog [name=' + k + ']').fill(v)
  await p.locator('[name=agreed]').check()
  await p.locator('dialog form button.primary').click()
  await p.locator('dialog h3').filter({ hasText: '#' }).waitFor()
  console.log('Staging checkout with real-mode terms and pickup passed')
} catch (e) {
  await p.screenshot({ path: '/tmp/checkoutFail.png' })
  throw e
} finally {
  await b.close()
}

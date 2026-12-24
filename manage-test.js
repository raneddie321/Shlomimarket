import { chromium } from 'playwright'
import assert from 'node:assert/strict'
const browser = await chromium.launch({
  executablePath: '/usr/bin/chromium',
  args: ['--no-sandbox'],
})
const p = await browser.newPage({ viewport: { width: 390, height: 844 } })
const base = process.argv[2] || 'http://127.0.0.1:3033'
const errors = []
p.on('pageerror', (e) => errors.push(e.message))
p.on('console', (e) => {
  if (e.type() === 'error') console.log(e.text().slice(0, 90))
})
p.setDefaultTimeout(12000)
const el = (s) => p.locator(s).first(),
  click = (s) => el(s).click()
try {
  await p.goto(base + '/admin')
  await el('.access input[name=email]').fill('owner@shlomi.invalid')
  await el('.access input[name=password]').fill(
    process.env.STORE_OWNER_PASSWORD,
  )
  await el('.access button.primary:enabled').waitFor()
  await p.screenshot({ path: '/tmp/login.png' })
  await click('.access button.primary')
  await el('.quickGrid').waitFor()
  await p.evaluate(() => document.fonts.ready)
  for (let width of [390, 820, 1280, 320]) {
    await p.setViewportSize({ width, height: 870 })
    await p.waitForTimeout(180)
    console.log(
      width,
      await p.evaluate(() => document.documentElement.scrollWidth - innerWidth),
    )
    await p.screenshot({ path: '/tmp/mg' + width + '.png' })
  }
  await p.setViewportSize({ width: 390, height: 844 })
  await click('.quickGrid button:nth-child(1)')
  await el('.editor').waitFor()
  await p.screenshot({ path: '/tmp/editor.png' })
  if (!process.argv[2]) {
    const tag = 'מוצר QA ' + Date.now()
    await el('.editor .formgrid input').fill(tag)
    await p.locator('.editor input[type=number]').nth(0).fill('12')
    await p.locator('.editor input[type=number]').nth(2).fill('9')
    await el('.editor input[type=file]').setInputFiles('public/p2.webp')
    await el('.editor .inline img[src^="/api/"]').waitFor()
    await click('.editor > .actions:last-of-type button')
    await el('.inventoryCards').waitFor()
    console.log('product upload + save')
    await click('.staffTabs button:nth-child(3)')
    await p.getByText(tag, { exact: false }).last().click()
    await click('.qtyEditor button:last-child')
    await click('.editor > .actions:last-of-type button')
    await el('.inventoryCards').waitFor()
    console.log('stock updated')
    await click('.staffTabs button:first-child')
    await click('.quickGrid button:nth-child(3)')
    await el('details input[type=file]').setInputFiles('public/hero.webp')
    await el('details .inline img[src^="/api/"]').waitFor()
    await el('details .formgrid input').fill('באנר בדיקה')
    await click('.editor > .actions:last-of-type button')
    await el('[role=status]').waitFor()
    console.log('banners')
  }
  await click('.staffTabs button:first-child')
  await click('.quickGrid button:nth-child(4)')
  await el('.connection').waitFor()
  await p.screenshot({ path: '/tmp/link.png' })
  assert.equal(
    await p.getByRole('button', { name: 'תצוגה מקדימה' }).isDisabled(),
    true,
  )
  await click('main > .line .actions button:last-child')
  await el('.staffLogin').waitFor()
  assert.deepEqual(errors, [])
  console.log('staff login + device sizes + logout passed')
} catch (e) {
  console.log(errors)
  await p.screenshot({ path: '/tmp/mgf.png' })
  throw e
} finally {
  await browser.close()
}

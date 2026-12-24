import { chromium } from 'playwright'
import assert from 'node:assert/strict'
const b = await chromium.launch({
  executablePath: '/usr/bin/chromium',
  args: ['--no-sandbox'],
})
try {
  let p = await b.newPage({ viewport: { width: 390, height: 850 } })
  p.setDefaultTimeout(18000)
  p.on('pageerror', (e) => console.error(e.message))
  await p.goto('http://localhost:3021')
  const el = (x) => p.locator(x).first(),
    click = (x) => el(x).click(),
    fill = (name, v) => el('dialog [name=' + name + ']').fill(v)
  await click('article .add')
  await click('.basket')
  await el('.inline input').fill('MARKET10')
  await click('.inline button')
  await el('.inline button:nth-of-type(2)').waitFor()
  await click('dialog .wide.primary')
  await click('.switch button:nth-child(2)')
  await fill('name', 'בדיקה')
  await fill('email', 'qa@example.invalid')
  await fill('phone', '0000000000')
  await click('dialog form .primary')
  await el('dialog .summary').waitFor()
  const order = (await el('dialog h3').innerText()).match(/#(\d+)/)[1]
  console.log('Order confirmed', order)
  await click('.modalTitle button')
  await click('footer button:nth-of-type(3)')
  await fill('id', order)
  await fill('phone', '0000000000')
  await click('dialog form .primary')
  await el('dialog .empty').waitFor()
  assert.match(await el('dialog .empty').innerText(), /התקבלה/)
  console.log('Guest checkout and tracking passed')
} finally {
  await b.close()
}

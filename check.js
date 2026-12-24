import { chromium } from 'playwright'
const b = await chromium.launch({
  executablePath: '/usr/bin/chromium',
  args: ['--no-sandbox'],
})
const p = await b.newPage()
p.on('pageerror', (e) => console.log(e.message))
await p.goto(process.argv[2] || 'http://localhost:3000')
await p.waitForSelector('article')
await p.evaluate(() => document.fonts.ready)
for (const width of [1440, 390]) {
  await p.setViewportSize({ width, height: 1000 })
  await p.waitForTimeout(350)
  await p.screenshot({ path: '/tmp/' + width + '.png' })
}
await b.close()

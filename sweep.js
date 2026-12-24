import { chromium } from 'playwright'
const b = await chromium.launch({
  executablePath: '/usr/bin/chromium',
  args: ['--no-sandbox'],
})
const p = await b.newPage()
await p.goto(process.argv[2] || 'http://localhost:3000')
await p.waitForSelector('.hero')
for (let i = 0; i < 4; i++) {
  await p.locator('.language select').selectOption(String(i))
  for (let width of [
    320, 375, 390, 750, 751, 768, 800, 980, 981, 1024, 1200, 1366, 1440,
  ]) {
    await p.setViewportSize({ width, height: 840 })
    let result = await p.evaluate(() => [
      document.documentElement.scrollWidth - innerWidth,
      ...[...document.querySelectorAll('body *')]
        .filter(
          (e) =>
            e.getBoundingClientRect().right > innerWidth + 1 ||
            e.getBoundingClientRect().left < -1,
        )
        .map((e) => e.className.baseVal || e.className || e.tagName)
        .slice(0, 5),
    ])
    if (result[0] > 1) console.log(i, width, result)
    if (width === 768 || width === 390)
      await p.screenshot({ path: '/tmp/t' + width + i + '.png' })
  }
}
await b.close()

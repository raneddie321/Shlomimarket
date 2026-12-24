import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
const html = readFileSync('dist/index.html', 'utf8')
  .replace('/manifest.webmanifest', '/admin.webmanifest')
  .replace(
    /<title>.*?<\/title>/,
    '<title>שלומי מרקט | ניהול</title><meta name="robots" content="noindex">',
  )
writeFileSync('dist/admin.html', html)

// The installers are not stored in Git. On Vercel, carry them over from the live
// site and fail the build unless they are exactly the released files.
const installers = {
  'ShlomiMarket.apk':
    '3fef1214cbfe0ccce044236f82ba5d6b3446200df018c2b910011dfd5e41715a',
  'ShlomiAdmin.apk':
    '0e85a220adb80446265621b945a41ae20e268cb22d76462b5e2b931c09ee6d9f',
}
if (process.env.VERCEL)
  for (const [name, expected] of Object.entries(installers)) {
    if (existsSync('dist/' + name)) continue
    const r = await fetch('https://shlomi-market-il.vercel.app/' + name)
    const file = Buffer.from(await r.arrayBuffer())
    const actual = createHash('sha256').update(file).digest('hex')
    if (!r.ok || actual !== expected) throw Error('Installer mismatch: ' + name)
    writeFileSync('dist/' + name, file)
  }

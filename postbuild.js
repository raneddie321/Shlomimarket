import { readFileSync, writeFileSync } from 'node:fs'
const html = readFileSync('dist/index.html', 'utf8')
  .replace('/manifest.webmanifest', '/admin.webmanifest')
  .replace(
    /<title>.*?<\/title>/,
    '<title>שלומי מרקט | ניהול</title><meta name="robots" content="noindex">',
  )
writeFileSync('dist/admin.html', html)

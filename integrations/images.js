// Product photos come from the Open Food Facts family of open databases, matched by
// exact barcode. Photos are CC BY-SA; attribution is in public/credits.html.
import { run, missingImages } from '../db.js'
const sources = ['openfoodfacts', 'openbeautyfacts', 'openproductsfacts']
const retryAfter = 30 * 86400000
export const imageBarcode = (s) => /^\d{8,14}$/.test(s || '')
// Returns a URL, '' when no source has a photo, and throws if a source is unavailable.
export async function findImage(barcode, request = fetch) {
  if (!imageBarcode(barcode)) return ''
  for (const source of sources) {
    const r = await request(
      `https://world.${source}.org/api/v2/product/${barcode}.json?fields=code,image_front_url`,
      {
        headers: { 'User-Agent': 'GroceryCatalog/1.0' },
        signal: AbortSignal.timeout(8000),
      },
    )
    if (r.status === 404) continue
    if (!r.ok) throw Error('retry')
    const url = (await r.json()).product?.image_front_url
    if (
      typeof url === 'string' &&
      url.length < 400 &&
      /^https:\/\/images\.open(food|beauty|products)facts\.org\/[\w./-]+$/.test(
        url,
      )
    )
      return url
  }
  return ''
}
export async function fillImages(limit = 10, request = fetch) {
  const now = Date.now()
  const rows = await missingImages(now - retryAfter, limit)
  const found = new Map()
  const lookup = async ({ id, barcode }) => {
    try {
      found.set(id, { barcode, url: await findImage(barcode, request) })
    } catch {}
  }
  for (let i = 0; i < rows.length; i += 8)
    await Promise.all(rows.slice(i, i + 8).map(lookup))
  if (!found.size) return { checked: 0, found: 0 }
  const added = await run((d) => {
    let n = 0
    for (const p of d.products) {
      const hit = found.get(String(p.id))
      if (!hit || p.img || p.barcode !== hit.barcode) continue
      p.imgTried = now
      if (hit.url) {
        p.img = hit.url
        p.version = (p.version || 1) + 1
        n++
      }
    }
    return n
  })
  return { checked: found.size, found: added }
}

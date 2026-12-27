import { growReady, receivePayment } from '../integrations/grow.js'
import { pushStaff, paidMessage } from '../integrations/push.js'
import { reportSales } from '../integrations/sales.js'
export default async function callback(req, res) {
  res.setHeader('Cache-Control', 'no-store')
  if (req.method !== 'POST' || !growReady()) return res.status(404).end()
  try {
    const type = req.headers['content-type'] || ''
    let form
    if (type.startsWith('multipart/form-data')) {
      const parts = []
      let bytes = 0
      for await (const chunk of req) {
        bytes += chunk.length
        if (bytes > 128000) throw Error()
        parts.push(chunk)
      }
      form = Object.fromEntries(
        await new Response(Buffer.concat(parts), {
          headers: { 'content-type': type },
        }).formData(),
      )
    } else if (type.startsWith('application/x-www-form-urlencoded'))
      form =
        typeof req.body === 'object'
          ? req.body
          : Object.fromEntries(new URLSearchParams(req.body))
    else return res.status(415).end()
    const input = {}
    for (const [k, v] of Object.entries(form)) {
      const m = k.match(/^data\[([A-Za-z0-9]+)\]$/)
      if (m) input[m[1]] = v
    }
    if (!input.processId || !input.processToken) return res.status(400).end()
    await receivePayment(input, undefined, undefined, async (o) => {
      await pushStaff(paidMessage(o))
      await reportSales().catch((e) => console.error('sales', e.name))
    })
    return res.status(200).json({ status: 1 })
  } catch (e) {
    return res.status(e.message === 'denied' ? 403 : 503).end()
  }
}

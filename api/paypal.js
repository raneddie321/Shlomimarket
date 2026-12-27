import { paypalReady, settlePayment } from '../integrations/paypal.js'
import { onPaid } from '../integrations/paid.js'
import { run } from '../db.js'
// Optional webhook. The message is only a hint: nothing in it is trusted, and the
// payment is looked up again at PayPal with the shop's own credentials.
export default async function webhook(req, res) {
  res.setHeader('Cache-Control', 'no-store')
  if (req.method !== 'POST' || !paypalReady()) return res.status(404).end()
  try {
    const r = req.body?.resource
    const id = r?.supplementary_data?.related_ids?.order_id || r?.id
    const known =
      typeof id === 'string' &&
      (await run((d) =>
        d.payments.some((p) => p.id === id && !p.transactionId),
      ))
    if (known) await settlePayment(id, { onPaid })
    return res.status(200).json({ ok: true })
  } catch (e) {
    console.error('paypal', e.message)
    return res.status(503).end()
  }
}

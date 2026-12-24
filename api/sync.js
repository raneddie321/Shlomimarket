import { tick } from '../integrations/auto.js'
// Called by a scheduler. The database lease limits work to one run per interval,
// and the response reveals nothing about the store.
export default async function sync(req, res) {
  res.setHeader('Cache-Control', 'no-store')
  const secret = process.env.CRON_SECRET
  if (secret && req.headers.authorization !== 'Bearer ' + secret)
    return res.status(401).end()
  try {
    await tick()
    return res.status(200).json({ ok: true })
  } catch (e) {
    console.error('sync', e.code || e.name)
    return res.status(503).json({ ok: false })
  }
}

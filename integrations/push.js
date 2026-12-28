import { generateVAPIDKeys, sendNotification } from 'web-push'
import { createHash } from 'node:crypto'
import { opsGet, opsPut, opsList, opsDelete, staffWithRole } from '../db.js'
const hosts =
  /(^|\.)(fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com|push\.apple\.com)$/
const orderRoles = ['owner', 'manager', 'orders']
const key = (endpoint) =>
  'push:' + createHash('sha256').update(endpoint).digest('hex')
async function vapid() {
  let keys = await opsGet('vapid')
  if (!keys) {
    await opsPut('vapid', generateVAPIDKeys(), false)
    keys = await opsGet('vapid')
  }
  return keys
}
export const publicKey = async () => (await vapid()).publicKey
export function validSubscription(s) {
  try {
    const u = new URL(s.endpoint)
    return (
      u.protocol === 'https:' &&
      !u.port &&
      hosts.test(u.hostname) &&
      s.endpoint.length < 1000 &&
      /^[\w-]{80,100}={0,2}$/.test(s.keys.p256dh) &&
      /^[\w-]{20,30}={0,2}$/.test(s.keys.auth)
    )
  } catch {
    return false
  }
}
export async function subscribe(user, s) {
  if (!validSubscription(s)) throw Error('invalid')
  await opsPut(key(s.endpoint), {
    user,
    endpoint: s.endpoint,
    keys: { p256dh: s.keys.p256dh, auth: s.keys.auth },
  })
}
export async function unsubscribe(user, endpoint) {
  if (typeof endpoint !== 'string') throw Error('invalid')
  const saved = await opsGet(key(endpoint))
  if (saved?.user === user) await opsDelete(key(endpoint))
}
// Never let a notification problem fail the order that caused it.
export async function pushStaff(
  message,
  { roles = orderRoles, user, send = sendNotification } = {},
) {
  try {
    const devices = await opsList('push:')
    if (!devices.length) return 0
    const staff = await staffWithRole(roles)
    const keys = await vapid()
    const results = await Promise.all(
      devices
        .filter(
          ({ data }) =>
            staff.has(String(data.user)) && (!user || data.user === user),
        )
        .map(async ({ id, data }) => {
          try {
            await send(
              { endpoint: data.endpoint, keys: data.keys },
              JSON.stringify(message),
              {
                vapidDetails: {
                  subject:
                    process.env.SITE_URL ||
                    'https://shlomi-market-il.vercel.app',
                  ...keys,
                },
                TTL: 86400,
                urgency: 'high',
                timeout: 5000,
              },
            )
            return 1
          } catch (e) {
            if ([404, 410].includes(e.statusCode)) await opsDelete(id)
            else console.error('push', e.statusCode || e.code)
            return 0
          }
        }),
    )
    return results.reduce((a, b) => a + b, 0)
  } catch (e) {
    console.error('push', e.code || e.name)
    return 0
  }
}
export const orderMessage = (o) => ({
  title: (o.test ? 'הזמנת בדיקה #' : 'הזמנה חדשה #') + o.id,
  body:
    '₪' +
    o.total.toFixed(2) +
    ' · ' +
    (o.delivery ? 'משלוח' : 'איסוף עצמי') +
    ' · ' +
    o.items.length +
    ' פריטים',
  tag: 'order-' + o.id,
  url: '/admin',
})
export const paidMessage = (o) =>
  o.paymentStatus === 'paid'
    ? orderMessage(o)
    : {
        title: 'תשלום דורש בדיקה',
        body:
          (o.paymentStatus === 'held'
            ? 'PayPal מעכבת את התשלום. היכנסו לחשבון PayPal לאישור. הזמנה #'
            : 'התקבל תשלום להזמנה שבוטלה #') + o.id,
        tag: 'order-' + o.id,
        url: '/admin',
      }

import React, { useEffect, useState } from 'react'
import { Bell, BellOff } from 'lucide-react'
import { call } from './common'
const supported = () =>
  'serviceWorker' in navigator &&
  'PushManager' in window &&
  'Notification' in window
async function current() {
  if (!supported()) return null
  const reg = await navigator.serviceWorker.getRegistration('/')
  return reg?.pushManager.getSubscription()
}
export async function stopAlerts() {
  const sub = await current()
  if (!sub) return
  await call('unsubscribe', { endpoint: sub.endpoint })
  await sub.unsubscribe()
}
export function Alerts({ t, task, busy, toast }) {
  const [on, set] = useState(null)
  useEffect(() => {
    current().then(
      (s) => set(!!s),
      () => set(false),
    )
  }, [])
  if (!supported()) return <div className="noticeBox">{t('alertsBrowser')}</div>
  const enable = () =>
    task(async () => {
      if ((await Notification.requestPermission()) !== 'granted')
        throw Error('alertsBlocked')
      await navigator.serviceWorker.register('/sw.js')
      const reg = await navigator.serviceWorker.ready
      const applicationServerKey = await call('pushKey')
      const sub =
        (await reg.pushManager.getSubscription()) ||
        (await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey,
        }))
      await call('subscribe', sub.toJSON())
      set(true)
      toast('alertsOn')
    })
  return (
    <div className="noticeBox">
      <p>{t(on ? 'alertsOn' : 'alertsExplain')}</p>
      <div className="actions">
        {on ? (
          <>
            <button
              className="primary"
              disabled={busy}
              onClick={() =>
                task(async () => {
                  if (!(await call('pushTest'))) throw Error('alertsFailed')
                  toast('alertsSent')
                })
              }
            >
              <Bell size={18} /> {t('alertsTest')}
            </button>
            <button
              disabled={busy}
              onClick={() =>
                task(async () => {
                  await stopAlerts()
                  set(false)
                })
              }
            >
              <BellOff size={18} /> {t('alertsStop')}
            </button>
          </>
        ) : (
          <button
            className="primary"
            disabled={busy || on === null}
            onClick={enable}
          >
            <Bell size={18} /> {t('alertsEnable')}
          </button>
        )}
      </div>
    </div>
  )
}

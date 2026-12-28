import React from 'react'
import { statuses } from './i18n'
export const cash = (n) => <bdi dir="ltr">₪{Number(n).toFixed(2)}</bdi>
export const sum = (a, f = (x) => x) => a.reduce((s, x) => s + f(x), 0)
export const date = (d) =>
  new Date(d).toLocaleDateString(document.documentElement.lang)
export async function call(action, value, table) {
  const r = await fetch('/api/shop', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-market': '1' },
    body: JSON.stringify({ action, value, table }),
  })
  const data = await r.json()
  if (!r.ok) throw Error(data.error)
  return data
}
export function Picture({ p, ...props }) {
  return (
    <img
      src={p?.img || '/small.png'}
      alt=""
      loading="lazy"
      onError={(e) => (e.target.src = '/small.png')}
      {...props}
    />
  )
}
export function Summary({ t, o }) {
  return (
    <div className="summary">
      {['subtotal', 'discount', 'fee', 'total'].map((k) => (
        <div className="line" key={k}>
          <span>{t(k)}</span>
          {cash(k === 'discount' ? -o[k] : o[k])}
        </div>
      ))}
    </div>
  )
}
export function Receipt({ o, t, l }) {
  return (
    <>
      <h3>
        #{o.id} · {t(statuses[o.status])}
      </h3>
      <p>
        {date(o.date)} · {t(o.delivery ? 'delivery' : 'pickup')} ·{' '}
        {t(o.payment === 'pickup' ? 'collect' : o.method || o.payment)}
      </p>
      {o.test && <div className="noticeBox">{t('testOrder')}</div>}
      {o.paymentStatus && <b>{t(o.paymentStatus)}</b>}
      <p>
        {o.name} · {o.phone} · {o.email}
      </p>
      {o.delivery && (
        <p>
          {[
            o.city,
            o.street,
            o.house,
            o.apt && t('apt') + ' ' + o.apt,
            o.floor && t('floor') + ' ' + o.floor,
            o.instructions,
          ]
            .filter(Boolean)
            .join(', ')}
        </p>
      )}
      <p>{o.notes}</p>
      {o.items.map((i) => (
        <div key={i.id} className="line">
          <span>
            {i.qty} × {i.n[l]} <bdi>{i.unit}</bdi>
          </span>
          {cash(i.net)}
        </div>
      ))}
      <Summary t={t} o={o} />
    </>
  )
}

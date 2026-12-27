import React, { useState, useEffect } from 'react'
import {
  Eye,
  EyeOff,
  LockKeyhole,
  ArrowLeft,
  Globe2,
  RefreshCw,
  Database,
  ShieldCheck,
} from 'lucide-react'
import { dict, langs, codes } from './i18n'
import { call } from './common'
import Admin from './Admin'
import { stopAlerts } from './Alerts'
import { AutoSync } from './AutoSync'
export default function Management() {
  const [l, language] = useState(
      Number(localStorage.getItem('managerLang') || 0),
    ),
    [user, login] = useState(null),
    [busy, working] = useState(true),
    [error, fail] = useState(''),
    [msg, notify] = useState(''),
    [visible, show] = useState(false)
  const t = (k) => dict[k]?.[l] || k
  useEffect(() => {
    document.documentElement.lang = codes[l]
    document.documentElement.dir = l % 2 ? 'ltr' : 'rtl'
    document.title = t('admin') + ' · ' + t('shop')
    localStorage.setItem('managerLang', l)
  }, [l])
  useEffect(() => {
    call('staff')
      .then(login)
      .catch((e) => {
        if (e.message !== 'denied') fail('retry')
      })
      .finally(() => working(false))
  }, [])
  useEffect(() => {
    if (msg) {
      let id = setTimeout(() => notify(''), 3200)
      return () => clearTimeout(id)
    }
  }, [msg])
  async function task(fn) {
    if (busy) return
    fail('')
    working(true)
    try {
      await fn()
    } catch (e) {
      const key = dict[e.message] ? e.message : 'retry'
      fail(key)
      if (user) notify(key)
      if (e.message === 'denied' && user) login(null)
    } finally {
      working(false)
    }
  }
  const langSelect = (
    <label className="language">
      <Globe2 size={18} />
      {langs[l]}
      <select
        aria-label="Language"
        value={l}
        onChange={(e) => language(+e.target.value)}
      >
        {langs.map((n, i) => (
          <option key={n} value={i}>
            {n}
          </option>
        ))}
      </select>
    </label>
  )
  if (user)
    return (
      <>
        <Admin
          {...{
            t,
            l,
            task,
            user,
            langSelect,
            busy,
            formError: error,
            toast: notify,
            standalone: true,
          }}
          exit={() =>
            task(async () => {
              await stopAlerts().catch(() => {})
              await call('logout')
              login(null)
            })
          }
        />
        {msg && <div role="status">{t(msg)}</div>}
      </>
    )
  return (
    <main className="staffLogin">
      <div className="access">
        <div className="staffBrand">
          <img src="/small.png" width="112" alt={t('shop')} />
          <h1>{t('admin')}</h1>
          <p>{t('staffOnly')}</p>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            const v = Object.fromEntries(new FormData(e.currentTarget))
            task(async () => login(await call('login', { ...v, staff: true })))
          }}
        >
          <div className="line">
            <h2>{t('login')}</h2>
            {langSelect}
          </div>
          <label>
            {t('email')}
            <input
              type="email"
              name="email"
              dir="ltr"
              required
              autoComplete="username"
            />
          </label>
          <label>
            {t('password')}
            <div className="pass">
              <input
                dir="ltr"
                name="password"
                required
                autoComplete="current-password"
                type={visible ? 'text' : 'password'}
              />
              <button
                type="button"
                aria-label={t('password')}
                onClick={() => show(!visible)}
              >
                {visible ? <EyeOff /> : <Eye />}
              </button>
            </div>
          </label>
          {error && <p role="alert">{t(error)}</p>}
          <button disabled={busy} className="primary wide">
            {busy ? <RefreshCw className="spin" /> : <LockKeyhole size={18} />}
            {t('login')}
            <ArrowLeft size={19} />
          </button>
        </form>
      </div>
    </main>
  )
}
export function Connections({ db, task, load, t, l, toast, busy }) {
  const [plan, preview] = useState(null),
    [category, choose] = useState('')
  return (
    <div className="connection">
      <AutoSync {...{ db, task, load, t, l, toast, busy }} />
      <section>
        <h3>
          <Database /> {t('aviv')}
        </h3>
        <span className="pill">
          {t(db.connections.aviv ? 'configured' : 'notConfigured')}
        </span>
        <p>{t('syncExplanation')}</p>
        <button
          className="primary"
          disabled={!db.connections.aviv || busy}
          onClick={() =>
            task(async () => {
              preview(null)
              preview(await call('syncPreview'))
            })
          }
        >
          {t('preview')}
        </button>
        {plan && (
          <>
            <div className="syncSummary">
              {[
                'matched',
                'blocked',
                'skipped',
                'unknown',
                'unmatched',
                'count',
              ].map((k) => (
                <div key={k}>
                  {t(k)} <b>{plan[k]}</b>
                </div>
              ))}
            </div>
            {!!plan.drafts.length && (
              <details>
                <summary>
                  {t('drafts')} · {plan.drafts.length}
                </summary>
                <p>{t('draftExplanation')}</p>
                {plan.drafts.map((r) => (
                  <div className="line delta" key={r.barcode}>
                    <div>
                      {r.name}
                      <small>{r.barcode}</small>
                    </div>
                    <bdi>
                      ₪{r.price.toFixed(2)} × {r.stock}
                    </bdi>
                  </div>
                ))}
                <label>
                  {t('cat')}
                  <select
                    value={category}
                    onChange={(e) => choose(e.target.value)}
                  >
                    <option value="">—</option>
                    {db.categories
                      .filter((c) => c.id !== 21)
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.n[l]}
                        </option>
                      ))}
                  </select>
                </label>
                <button
                  disabled={!category || busy}
                  className="primary"
                  onClick={() =>
                    task(async () => {
                      if (confirm(t('confirm') + ' ' + plan.drafts.length)) {
                        await call('importDrafts', {
                          hash: plan.hash,
                          cat: Number(category),
                        })
                        preview(null)
                        await load()
                        toast('imported')
                      }
                    })
                  }
                >
                  {t('drafts')}
                </button>
              </details>
            )}
            {plan.changes.map((c) => (
              <div key={c.id} className="line delta">
                <div>
                  {db.products.find((p) => p.id === c.id)?.n[l]}
                  <small>{c.barcode}</small>
                </div>
                <bdi dir="ltr">
                  {c.from} → {c.to}
                </bdi>
              </div>
            ))}
            {plan.count > 150 && <p>{t('partial')}</p>}
            {!!plan.count && (
              <button
                className="primary wide"
                disabled={busy}
                onClick={() =>
                  task(async () => {
                    if (confirm(t('confirm') + ' ' + plan.count)) {
                      await call('syncApply', { hash: plan.hash })
                      preview(null)
                      await load()
                      toast('synced')
                    }
                  })
                }
              >
                {t('syncNow')}
              </button>
            )}
          </>
        )}
      </section>
      <section>
        <h3>
          <ShieldCheck /> PayPal
        </h3>
        <span className="pill">
          {t(
            db.connections.paypal
              ? db.connections.sandbox
                ? 'sample'
                : 'configured'
              : 'notConfigured',
          )}
        </span>
        <p>{t('serverKeys')}</p>
      </section>
    </div>
  )
}

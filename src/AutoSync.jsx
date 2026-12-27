import React, { useEffect, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { call } from './common'
export function AutoSync({ db, task, load, t, l, toast, busy }) {
  const [data, set] = useState(null)
  useEffect(() => {
    call('autoState').then(set, () => toast('retry'))
  }, [])
  if (!data) return null
  const { config, sync, sales } = data
  const put = (k, v) => set({ ...data, config: { ...config, [k]: v } })
  return (
    <section>
      <h3>
        <RefreshCw /> {t('autoTitle')}
      </h3>
      <p>{t('autoExplain')}</p>
      {['auto', 'publish', 'images'].map((k) => (
        <label key={k} className="check">
          <input
            type="checkbox"
            checked={config[k]}
            onChange={(e) => put(k, e.target.checked)}
          />
          {t('auto_' + k)}
        </label>
      ))}
      <label>
        {t('autoCat')}
        <select
          value={config.cat}
          onChange={(e) => put('cat', Number(e.target.value))}
        >
          <option value={0}>—</option>
          {db.categories
            .filter((c) => c.id !== 21)
            .map((c) => (
              <option key={c.id} value={c.id}>
                {c.n[l]}
              </option>
            ))}
        </select>
      </label>
      {sync && (
        <p role="status">
          {new Date(sync.at).toLocaleString()} ·{' '}
          {sync.ok
            ? `${t('new')} ${sync.created} · ${t('autoUpdated')} ${sync.updated} · ${t('skipped')} ${sync.skipped ?? 0}`
            : t(sync.error)}
        </p>
      )}
      <p>
        {t('salesReport')}:{' '}
        {t(sales ? (sales.failed ? 'retry' : 'configured') : 'notConfigured')}
      </p>
      <div className="actions">
        <button
          className="primary"
          disabled={busy || (config.auto && !config.cat)}
          onClick={() =>
            task(async () => {
              await call('autoConfig', config)
              toast('saved')
            })
          }
        >
          {t('save')}
        </button>
        <button
          disabled={busy}
          onClick={() =>
            task(async () => {
              const r = await call('findImages')
              await load()
              toast(r.found ? 'imagesFound' : 'imagesNone')
            })
          }
        >
          {t('findImages')}
        </button>
      </div>
    </section>
  )
}

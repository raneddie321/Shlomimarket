import React, { useEffect, useState } from 'react'
import { Connections } from './Management'
import { Alerts } from './Alerts'
import Papa from 'papaparse'
import {
  ChartNoAxesCombined,
  ShoppingBag,
  Boxes,
  LayoutGrid,
  Users,
  Tags,
  Bell,
  Settings,
  Warehouse,
  History,
  ArrowRight,
  LogOut,
  Image,
  Plug,
  Menu,
  Minus,
  LockKeyhole,
  X,
  RotateCw,
  Plus,
  Trash2,
  Printer,
  Upload,
  Download,
  Search,
} from 'lucide-react'
import { langs, statuses, dict } from './i18n'
import { call, sum, cash, Picture, Receipt, ContactBuyer, date } from './common'
import './admin.css'
const sections = {
  dashboard: ChartNoAxesCombined,
  orders: ShoppingBag,
  products: Boxes,
  categories: LayoutGrid,
  stock: Warehouse,
  history: History,
  users: Users,
  promos: Tags,
  notifications: Bell,
  banners: Image,
  connections: Plug,
  settings: Settings,
  changePassword: LockKeyhole,
}
const sort = (a) => [...a].sort((a, b) => b.date - a.date)
async function upload(file) {
  if (!file?.type.startsWith('image/') || file.size > 20000000)
    throw Error('invalid')
  const picture = await createImageBitmap(file)
  const scale = Math.min(1, 1700 / Math.max(picture.width, picture.height))
  const canvas = document.createElement('canvas')
  canvas.width = picture.width * scale
  canvas.height = picture.height * scale
  canvas.getContext('2d').drawImage(picture, 0, 0, canvas.width, canvas.height)
  picture.close()
  for (const quality of [0.9, 0.8, 0.7, 0.6, 0.48]) {
    const data = canvas.toDataURL('image/webp', quality)
    if (data.startsWith('data:image/webp;') && data.length < 890000)
      return call('upload', { src: data.split(',')[1] })
  }
  throw Error('invalid')
}
function Chart({ data, title, format = cash }) {
  const max = Math.max(1, ...data.map((x) => x[1]))
  return (
    <section>
      <h3>{title}</h3>
      <div className="bars">
        {data.map(([k, v]) => (
          <div key={k}>
            <small>{format(v)}</small>
            <i style={{ height: Math.max(2, (125 * v) / max) }} />
            <b>{k}</b>
          </div>
        ))}
      </div>
    </section>
  )
}
export default function Admin({
  t,
  l,
  user,
  langSelect,
  task,
  toast,
  exit,
  demo,
  busy,
  formError,
  standalone,
}) {
  const [drawer, toggle] = useState(false),
    [db, set] = useState(null),
    [page, go] = useState(
      user.role === 'worker'
        ? 'stock'
        : user.role === 'orders'
          ? 'orders'
          : 'dashboard',
    ),
    [row, edit] = useState(null),
    [q, setQuery] = useState(''),
    [shown, show] = useState(60),
    [status, filter] = useState(''),
    [delivery, ship] = useState('')
  const search = (text) => {
    setQuery(text)
    show(60)
  }
  const load = async () => {
    let next = await call('admin')
    set(next)
    return next
  }
  useEffect(() => {
    load().catch(() => toast('retry'))
    const id = setInterval(() => {
      if (!document.hidden)
        load().catch((e) => {
          if (e.message === 'denied') location.reload()
        })
    }, 45000)
    return () => clearInterval(id)
  }, [])
  if (!db)
    return (
      <div className="splash">
        <button
          disabled={busy}
          onClick={exit}
          aria-label={t(standalone ? 'logout' : 'home')}
        >
          {standalone ? <LogOut size={19} /> : t('home')}
        </button>
        <i />
      </div>
    )
  const {
    products,
    categories,
    orders,
    users,
    promos,
    history,
    notifications,
    settings,
  } = db
  const sectionsAllowed =
    user.role === 'worker'
      ? ['stock', 'history', 'notifications', 'changePassword']
      : user.role === 'orders'
        ? ['orders', 'notifications', 'changePassword']
        : Object.keys(sections)
  const current = orders.filter(
      (o) =>
        !o.test &&
        o.status !== 6 &&
        (o.payment !== 'paypal' || o.paymentStatus === 'paid'),
    ),
    sales = sum(current, (o) => o.total),
    low = products.filter((p) => p.stock <= 5),
    customers = new Map(
      users.map((u) => [u.email, { ...u, orders: 0, total: 0 }]),
    )
  for (const o of sort(orders).filter((x) => !x.test)) {
    let u = customers.get(o.email) || {
      email: o.email,
      name: o.name,
      phone: o.phone,
      role: 'customer',
      date: o.date,
      orders: 0,
      total: 0,
    }
    u.orders++
    u.date = Math.min(o.date, u.date)
    if (o.status !== 6) u.total += o.total
    customers.set(o.email, u)
  }
  function change(k) {
    if (busy) return
    toggle(false)
    window.scrollTo(0, 0)
    go(k)
    edit(['settings', 'banners'].includes(k) ? settings : null)
    search('')
    filter('')
    ship('')
  }
  const name = (p) => p?.n?.[l] || '—',
    product = (id) => products.find((p) => p.id === id),
    cat = (id) => categories.find((c) => c.id === id)
  const newProduct = () => {
    change('products')
    edit({
      stock: 0,
      price: 0,
      sale: 0,
      active: true,
      cat: categories.find((c) => c.id !== 21)?.id,
      unit: '1',
      n: ['', '', '', ''],
    })
  }
  const nav = (
    <aside className={drawer ? 'revealed' : ''}>
      <button
        className="dismissMenu"
        aria-label={t('close')}
        onClick={() => toggle(false)}
      >
        <X />
      </button>
      <img src={settings.logo || '/small.png'} width="84" />
      <h3>{t('admin')}</h3>
      {sectionsAllowed.map((k) => {
        const I = sections[k]
        return (
          <button
            key={k}
            className={k === page ? 'chosen' : ''}
            disabled={busy}
            onClick={() => change(k)}
          >
            <I size={20} />
            {t(k)}
          </button>
        )
      })}
      <button disabled={busy} onClick={exit}>
        {standalone ? <LogOut /> : <ArrowRight />}
        {t(standalone ? 'logout' : 'home')}
      </button>
    </aside>
  )
  function save(a, v, table = page) {
    task(async () => {
      if (table === 'products' && a === 'save' && v.id)
        v = { ...v, previousStock: v.previousStock ?? v.stock }
      if (table === 'products' && a === 'save' && v.n?.[0])
        v = { ...v, n: langs.map((_, i) => v.n[i]?.trim() || v.n[0]) }
      if (table === 'categories' && a === 'save' && v.n?.[0])
        v = { ...v, n: langs.map((_, i) => v.n[i]?.trim() || v.n[0]) }
      await call(a, v, table)
      let updated = await load()
      edit(['settings', 'banners'].includes(page) ? updated.settings : null)
      toast('saved')
    })
  }
  const query = (x) => JSON.stringify(x).toLowerCase().includes(q.toLowerCase())
  const field = (
    k,
    type = 'text',
    obj = row,
    put = (v) => edit({ ...row, [k]: v }),
    caption = t(k),
  ) => (
    <label key={k} className={type === 'checkbox' ? 'check' : ''}>
      {caption}
      {type === 'textarea' ? (
        <textarea value={obj[k] || ''} onChange={(e) => put(e.target.value)} />
      ) : (
        <input
          type={type}
          step={type === 'number' ? 'any' : undefined}
          min={type === 'number' ? 0 : undefined}
          checked={type === 'checkbox' ? !!obj[k] : undefined}
          value={obj[k] ?? ''}
          onChange={(e) =>
            put(
              type === 'number'
                ? Number(e.target.value)
                : type === 'checkbox'
                  ? e.target.checked
                  : e.target.value,
            )
          }
        />
      )}
    </label>
  )
  const select = (key, options, label = t(key)) => (
    <label>
      {label}
      <select
        value={row[key] ?? 0}
        onChange={(e) =>
          edit({ ...row, [key]: options[e.target.selectedIndex][0] })
        }
      >
        {options.map(([v, s]) => (
          <option key={v} value={v}>
            {s}
          </option>
        ))}
      </select>
    </label>
  )
  const showMore = (total) =>
    total > shown && (
      <button className="wide" onClick={() => show(shown + 60)}>
        {t('moreRows')} · {shown} / {total}
      </button>
    )
  const table = (keys, rows, render, click) => (
    <div className="scroll">
      <table>
        <thead>
          <tr>
            {keys.split(' ').map((k) => (
              <th key={k}>{t(k)}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.slice(0, shown).map((r, i) => (
            <tr
              key={r.id || r.email || i}
              tabIndex={click ? 0 : undefined}
              onKeyDown={(e) => {
                if (e.key === 'Enter') click?.(r)
              }}
              onClick={() => click?.(r)}
            >
              {render(r).map((v, j) => (
                <td key={j}>{v}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {!rows.length && <p>{t('empty')}</p>}
      {showMore(rows.length)}
    </div>
  )
  const orderTable = (rows) =>
    table(
      'id name phone date total delivery status',
      rows,
      (o) => [
        '#' + o.id + (o.test ? ' · ' + t('testShort') : ''),
        o.name,
        o.phone,
        date(o.date),
        cash(o.total),
        t(o.delivery ? 'delivery' : 'pickup'),
        <span className={'pill s' + o.status}>{t(statuses[o.status])}</span>,
      ],
      (o) => {
        change('orders')
        edit(o)
      },
    )
  function dashboard() {
    let best = {},
      dist = {}
    current.forEach((o) =>
      o.items.forEach((i) => {
        best[i.id] = (best[i.id] || 0) + i.qty
        dist[i.cat] = (dist[i.cat] || 0) + i.qty
      }),
    )
    const chart = (monthly) =>
      Array.from({ length: monthly ? 6 : 7 }, (_, i) => {
        let d = new Date()
        if (monthly) {
          d.setDate(1)
          d.setMonth(d.getMonth() + i - 5)
        } else d.setDate(d.getDate() + i - 6)
        let key = (d) => new Date(d).toISOString().slice(0, monthly ? 7 : 10)
        return [
          key(d).slice(5),
          sum(
            current.filter((o) => key(o.date) === key(d)),
            (o) => o.total,
          ),
        ]
      })
    const top = (data, fn) =>
      Object.entries(data)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6)
        .map(([id, n]) => (
          <div className="metric" key={id}>
            <span>{name(fn(+id))}</span>
            <progress max={Math.max(...Object.values(data))} value={n} />
            <b>{n}</b>
          </div>
        ))
    return (
      <>
        <div className="summaryTop">
          <div>
            <small>{t('sales')}</small>
            <strong>{cash(sales)}</strong>
            <span>
              {t('average')} · {cash(sales / (current.length || 1))}
            </span>
          </div>
          <button onClick={() => change('orders')}>
            <ShoppingBag />
            {t('orders')}
            <b>{orders.length}</b>
          </button>
          <button
            onClick={() => {
              change('stock')
              filter('low')
            }}
          >
            <Warehouse />
            {t('low')}
            <b>{low.length}</b>
          </button>
        </div>
        <h3>{t('quick')}</h3>
        <div className="quickGrid">
          {[
            [Plus, 'newProduct', newProduct],
            [Boxes, 'stock', () => change('stock')],
            [Image, 'banners', () => change('banners')],
            [Plug, 'connections', () => change('connections')],
          ].map(([I, k, fn]) => (
            <button key={k} onClick={fn}>
              <I />
              {t(k)}
            </button>
          ))}
        </div>
        {!demo && !settings.accepting && (
          <button className="storeState" onClick={() => change('settings')}>
            <Settings size={18} />
            {t('closedStore')} · {t('settings')}
          </button>
        )}
        <div className="stats">
          {Object.entries({
            products: products.length,
            users: [...customers.values()].filter((c) => c.role === 'customer')
              .length,

            received: orders.filter((o) => !o.status).length,
            open: current.filter((o) => o.status < 5).length,
          }).map(([k, v]) => (
            <button
              key={k}
              onClick={() => {
                change(['products', 'users'].includes(k) ? k : 'orders')
                if (k === 'open') filter('active')
                if (k === 'received') filter('0')
              }}
            >
              <small>{t(k)}</small>
              <strong>{v}</strong>
            </button>
          ))}
        </div>
        {!orders.length && !demo ? (
          <section className="checklist">
            <h3>{t('checklist')}</h3>
            {[
              [
                'stockReady',
                products.some((p) => p.active && p.stock),
                'products',
              ],
              ['storeInfo', settings.phone && settings.address, 'settings'],
              ['terms', settings.terms?.trim(), 'settings'],
              ['payment', settings.cash || db.connections.paypal, 'settings'],
              ['accepting', settings.accepting, 'settings'],
            ].map(([label, ok, to]) => (
              <button key={label} onClick={() => change(to)}>
                <b className={ok ? 'done' : ''}>{ok ? '✓' : ''}</b>
                {t(label)}
              </button>
            ))}
          </section>
        ) : (
          <>
            <div className="charts">
              <Chart title={t('daily')} data={chart(false)} />
              <Chart title={t('monthly')} data={chart(true)} />
            </div>
            <section>
              <h3>{t('orders')}</h3>
              {orderTable(sort(orders).slice(0, 5))}
            </section>
            <div className="charts">
              <section>
                <h3>{t('popular')}</h3>
                {top(best, product)}
              </section>
              <section>
                <h3>{t('categories')}</h3>
                {top(dist, cat)}
              </section>
            </div>
          </>
        )}
      </>
    )
  }
  const file = (fn, accept = 'image/*') => (
    <label className="upload">
      <Upload size={18} />
      {t(accept === 'image/*' ? 'img' : 'import')}
      <input
        type="file"
        accept={accept}
        onChange={(e) => {
          let f = e.target.files?.[0]
          if (f) task(() => fn(f))
          e.target.value = ''
        }}
      />
    </label>
  )
  const image = (src, put) => (
    <div className="inline">
      <Picture p={{ img: src }} width="60" />
      <input
        aria-label={t('img')}
        value={src || ''}
        onChange={(e) => put(e.target.value)}
      />
      {file(async (f) => put(await upload(f)))}
    </div>
  )
  const translated = (k, values = [], put) =>
    langs.map((v, i) => (
      <label key={k + i}>
        {v} · {k}
        <input
          dir={i % 2 ? 'ltr' : 'rtl'}
          value={values?.[i] || ''}
          onChange={(e) => {
            let a = values.slice()
            a[i] = e.target.value
            put(a)
          }}
        />
      </label>
    ))
  function editor() {
    const cats = [
      [0, t('allCats')],
      ...categories.filter((c) => c.id !== 21).map((c) => [c.id, name(c)]),
    ]
    const update = (k, v) => edit({ ...row, [k]: v })
    const kind =
      page === 'orders'
        ? 'status'
        : page === 'stock'
          ? 'stock'
          : page === 'users'
            ? 'role'
            : ['settings', 'banners'].includes(page)
              ? 'settings'
              : 'save'
    return (
      <section className="editor">
        <div className="line">
          <h3>{name(row) === '—' ? row.name || t(page) : name(row)}</h3>
          {(!['settings', 'banners'].includes(page) || standalone) && (
            <button
              onClick={() =>
                ['settings', 'banners'].includes(page)
                  ? change('dashboard')
                  : edit(null)
              }
            >
              {t('close')} ×
            </button>
          )}
        </div>
        {['products', 'categories'].includes(page) && (
          <>
            {image(row.img, (v) => update('img', v))}
            <div className="formgrid">
              {translated(t(page), row.n, (v) => update('n', v))[0]}
              {page === 'products' &&
                translated(t('description'), row.description, (v) =>
                  update('description', v),
                )[0]}
            </div>
            <details>
              <summary>{t('translations')}</summary>
              <div className="formgrid">
                {translated(t(page), row.n, (v) => update('n', v)).slice(1)}
              </div>
              {page === 'products' && (
                <div className="formgrid">
                  {translated(t('description'), row.description, (v) =>
                    update('description', v),
                  ).slice(1)}
                </div>
              )}
            </details>
          </>
        )}
        {page === 'products' && (
          <>
            <div className="formgrid">
              {select('cat', cats.slice(1))}
              {['brand', 'barcode', 'unit'].map((k) => field(k))}
              {['price', 'sale', 'stock'].map((k) => field(k, 'number'))}
            </div>
            <button
              disabled={busy || !/^\d{8,14}$/.test(row.barcode || '')}
              onClick={() =>
                task(async () => {
                  const img = await call('findImage', { barcode: row.barcode })
                  if (img) edit({ ...row, img })
                  toast(img ? 'imagesFound' : 'imagesNone')
                })
              }
            >
              <Image size={18} /> {t('findImage')}
            </button>
            <div className="actions">
              {['fresh', 'featured', 'active'].map((k) => field(k, 'checkbox'))}
            </div>
          </>
        )}
        {page === 'categories' && (
          <div className="formgrid">
            {field('rank', 'number')}
            {select(
              'parent',
              cats.filter(([id]) => id !== row.id),
            )}
          </div>
        )}
        {page === 'orders' && (
          <>
            <Receipt t={t} l={l} o={row} />
            {select(
              'status',
              statuses.map((k, i) => [i, t(k)]),
            )}
            {row.phone && <ContactBuyer o={row} t={t} />}
            {field('internal', 'textarea')}
            <button onClick={() => window.print()}>
              <Printer />
              {t('print')}
            </button>
          </>
        )}
        {page === 'users' &&
          select(
            'account',
            ['owner', 'manager', 'orders', 'worker', 'customer'].map((k) => [
              k,
              t(k),
            ]),
          )}
        {page === 'stock' && (
          <div className="qtyEditor">
            <Picture p={row} />
            <bdi>{row.barcode}</bdi>
            <div>
              <button
                onClick={() => update('stock', Math.max(0, row.stock - 1))}
              >
                <Minus />
              </button>
              {field('stock', 'number')}
              <button onClick={() => update('stock', row.stock + 1)}>
                <Plus />
              </button>
            </div>
          </div>
        )}
        {page === 'promos' && (
          <div className="formgrid">
            {field('code')}
            {select(
              'kind',
              ['percent', 'fixed', 'special', 'bundle'].map((k) => [k, t(k)]),
              t('promos'),
            )}
            {select('cat', cats)}
            {select(
              'product',
              [
                [0, t('all')],
                ...products.map((p) => [p.id, name(p) + ' ' + p.unit]),
              ],
              t('products'),
            )}
            {field('value', 'number')}
            {row.kind === 'bundle' && field('x', 'number')}
            {field('limit', 'number')}
            {field('start', 'date')}
            {field('end', 'date')}
            {field('active', 'checkbox')}
          </div>
        )}
        {page === 'settings' && (
          <>
            {!demo && (
              <>
                <div className="actions">
                  {field('accepting', 'checkbox')}
                  {field('cash', 'checkbox')}
                </div>
                <small>{t('setupRequired')}</small>
                {field('terms', 'textarea')}
              </>
            )}
            <h3>{t('delivery')}</h3>
            <div className="formgrid">
              {['fee', 'minimum', 'free'].map((k) => field(k, 'number'))}
              {field('zones')}
              {field('deliveryHours')}
            </div>
            <h3>{t('contact')}</h3>
            <div className="formgrid">
              {['address', 'hours', 'phone', 'whatsapp', 'email'].map((k) =>
                field(k),
              )}
            </div>
            {field('about', 'textarea')}
          </>
        )}
        {page === 'banners' && (
          <>
            <h3>{t('shop')}</h3>
            {image(row.logo, (v) => update('logo', v))}
            {[0, 1, 2, 3].map((i) => {
              let b = row.banners[i] || {}
              function put(k, v) {
                let banners = row.banners.slice()
                banners[i] = { ...b, [k]: v }
                update('banners', banners)
              }
              return (
                <details key={i} open={i === 0}>
                  <summary>{b.title?.[l] || t('hero' + i)}</summary>
                  <div
                    className="bannerPreview"
                    style={{
                      backgroundImage: 'url("' + (b.img || '/hero.webp') + '")',
                    }}
                  >
                    <b>{b.title?.[l] || t('hero' + i)}</b>
                    <small>{b.sub?.[l] || t('sub' + i)}</small>
                  </div>
                  {image(b.img || '/hero.webp', (v) => put('img', v))}
                  <div className="formgrid">
                    {translated(
                      t('hero' + i),
                      b.title || dict['hero' + i],
                      (v) => put('title', v),
                    )}
                    {translated(
                      t('description'),
                      b.sub || dict['sub' + i],
                      (v) => put('sub', v),
                    )}
                  </div>
                </details>
              )
            })}
          </>
        )}
        <div className="actions">
          <button
            disabled={busy}
            onClick={() => {
              if (
                (page === 'users' || (page === 'orders' && row.status === 6)) &&
                !confirm(t('confirm'))
              )
                return
              save(
                kind,
                page === 'users' ? { id: row.id, role: row.account } : row,
              )
            }}
          >
            {t('save')}
          </button>
          {row.id && kind === 'save' && (
            <button
              onClick={() =>
                confirm(t('confirm')) && save('delete', { id: row.id })
              }
            >
              <Trash2 size={18} />
              {t('delete')}
            </button>
          )}
        </div>
        {formError && <p role="alert">{t(formError)}</p>}
      </section>
    )
  }
  function download() {
    let a = document.createElement('a')
    a.href = URL.createObjectURL(
      new Blob(
        [
          '\uFEFF',
          Papa.unparse(
            products.map(({ n, description, ...r }) => ({
              previousStock: r.stock,
              ...r,
              he: n[0],
              en: n[1],
              ar: n[2],
              ru: n[3],
              description: JSON.stringify(description || []),
            })),
            {
              escapeFormulae: true,
              columns: [
                'id',
                'version',
                'previousStock',
                'barcode',
                'he',
                'en',
                'ar',
                'ru',
                'cat',
                'price',
                'sale',
                'unit',
                'stock',
                'active',
                'brand',
                'img',
                'fresh',
                'featured',
                'description',
              ],
            },
          ),
        ],
        { type: 'text/csv;charset=utf-8' },
      ),
    )
    a.download = 'products.csv'
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 5000)
  }
  async function csv(f) {
    let result = Papa.parse(await f.text(), {
      header: true,
      skipEmptyLines: true,
    })
    if (result.errors.length) throw Error('invalid')
    let data = result.data.map(({ he, en, ar, ru, description, ...r }) => {
      for (let k of [
        'stock',
        'sale',
        'price',
        'cat',
        'id',
        'previousStock',
        'version',
      ])
        r[k] = Number(r[k] || 0)
      for (let k of ['featured', 'fresh', 'active'])
        r[k] = r[k]?.toLowerCase() === 'true'
      return {
        ...r,
        n: [he, en || he, ar || he, ru || he],
        description: JSON.parse(description || '[]'),
      }
    })
    if (confirm(t('confirm') + ' ' + data.length)) {
      await call('save', data, 'products')
      await load()
      toast('saved')
    }
  }
  function content() {
    if (page === 'connections')
      return <Connections {...{ db, task, load, t, l, toast, busy }} />
    if (page === 'changePassword')
      return (
        <section>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              const f = e.currentTarget
              task(async () => {
                await call(
                  'changePassword',
                  Object.fromEntries(new FormData(f)),
                )
                f.reset()
                toast('saved')
              })
            }}
          >
            <label>
              {t('current')}
              <input
                type="password"
                name="current"
                required
                autoComplete="current-password"
              />
            </label>
            <label>
              {t('newPass')}
              <input
                type="password"
                name="password"
                required
                minLength={12}
                autoComplete="new-password"
              />
            </label>
            <button disabled={busy} className="primary">
              {t('save')}
            </button>
          </form>
        </section>
      )
    if (page === 'dashboard') return dashboard()
    if (row) return editor()
    const blank = {
      products: {
        stock: 0,
        price: 0,
        sale: 0,
        active: true,
        cat: categories[0]?.id,
      },
      categories: { rank: categories.length },
      promos: {
        code: '',
        kind: 'percent',
        value: 10,
        x: 1,
        limit: 0,
        active: true,
      },
    }
    return (
      <section>
        <div className="actions">
          <Search size={18} />
          <input
            type="search"
            placeholder={t(
              ['products', 'stock'].includes(page) ? 'stockHint' : 'search',
            )}
            value={q}
            onChange={(e) => search(e.target.value)}
          />
          {blank[page] && (
            <button
              onClick={() =>
                page === 'products' ? newProduct() : edit(blank[page])
              }
            >
              <Plus size={16} />
              {t('new')}
            </button>
          )}
          {page === 'orders' && (
            <>
              <select value={status} onChange={(e) => filter(e.target.value)}>
                <option value="">{t('status')}</option>
                <option value="active">{t('open')}</option>
                {statuses.map((k, i) => (
                  <option value={i} key={k}>
                    {t(k)}
                  </option>
                ))}
              </select>
              <select value={delivery} onChange={(e) => ship(e.target.value)}>
                <option value="">{t('all')}</option>
                <option value="true">{t('delivery')}</option>
                <option value="false">{t('pickup')}</option>
              </select>
            </>
          )}
          {page === 'products' && (
            <>
              <button onClick={download}>
                <Download size={17} />
                CSV · {t('export')}
              </button>
              {file(csv, '.csv')}
            </>
          )}
          {page === 'stock' && (
            <button onClick={() => filter(status ? '' : 'low')}>
              {status ? t('all') : t('low')}
            </button>
          )}
        </div>
        {page === 'orders' &&
          orderTable(
            sort(orders).filter(
              (o) =>
                query(o) &&
                (status === '' ||
                  o.status == status ||
                  (status === 'active' && o.status < 5)) &&
                (!delivery || String(o.delivery) === delivery),
            ),
          )}
        {['products', 'stock'].includes(page) && (
          <div className="inventoryCards">
            {products
              .filter((p) => query(p) && (!status || p.stock <= 5))
              .slice(0, shown)
              .map((p) => (
                <button
                  key={p.id}
                  onClick={() =>
                    edit(
                      page === 'stock'
                        ? { ...p, before: p.stock }
                        : { ...p, previousStock: p.stock },
                    )
                  }
                >
                  <Picture p={p} />
                  <span>
                    <b>
                      {name(p)} {p.unit}{' '}
                      {!p.active && <small>{t('draft')}</small>}
                    </b>
                    <small>
                      {name(cat(p.cat))} · <bdi>{p.barcode}</bdi>
                    </small>
                  </span>
                  <strong>{cash(p.sale || p.price)}</strong>
                  <em className={p.stock <= 5 ? 'scarce' : ''}>
                    {t('stock')} {p.stock}
                  </em>
                </button>
              ))}
            {showMore(
              products.filter((p) => query(p) && (!status || p.stock <= 5))
                .length,
            )}
            {!products.some((p) => query(p) && (!status || p.stock <= 5)) && (
              <div className="staffEmpty">
                <Boxes />
                <h3>{t('empty')}</h3>
                {page === 'stock' && sectionsAllowed.includes('products') && (
                  <button className="primary" onClick={newProduct}>
                    {t('newProduct')}
                  </button>
                )}
              </div>
            )}
          </div>
        )}
        {page === 'categories' &&
          table(
            'img categories parent rank',
            categories.filter(query).sort((a, b) => a.rank - b.rank),
            (c) => [
              <Picture p={c} width="46" />,
              name(c),
              name(cat(c.parent)),
              c.rank,
            ],
            edit,
          )}
        {page === 'users' &&
          table(
            'name phone email orders total date account',
            [...customers.values()].filter(query),
            (u) => [
              u.name,
              u.phone,
              u.email,
              u.orders,
              cash(u.total),
              date(u.date),
              t(u.role),
            ],
            (u) => {
              if (user.role === 'owner' && u.id && u.id !== user.id)
                edit({ ...u, account: u.role })
            },
          )}
        {page === 'promos' &&
          table(
            'code promos value cat products limit active',
            promos.filter(query),
            (p) => [
              p.code,
              t(p.kind),
              p.value,
              name(cat(p.cat)),
              name(product(p.product)),
              p.used + ' / ' + (p.limit || '∞'),
              p.active ? '✓' : '—',
            ],
            edit,
          )}
        {page === 'history' &&
          table(
            'date products stock account',
            sort(history).filter(query),
            (h) => [
              new Date(h.date).toLocaleString(),
              name(product(h.product)),
              <bdi>
                {h.from} → {h.to}
              </bdi>,
              users.find((u) => u.id === h.by)?.name || h.by || '—',
            ],
          )}
        {page === 'notifications' && (
          <>
            <Alerts {...{ t, task, busy, toast }} />
            {table(
              'date notifications id',
              sort(notifications).filter(query),
              (n) => [new Date(n.date).toLocaleString(), t(n.kind), n.ref],
            )}
          </>
        )}
      </section>
    )
  }
  return (
    <div
      className={'admin ' + (standalone ? 'standalone' : '')}
      aria-busy={busy}
    >
      {drawer && (
        <button
          className="curtain"
          aria-label={t('close')}
          onClick={() => toggle(false)}
        />
      )}
      {nav}
      <main>
        <div className="line">
          <h2>
            <button
              className="dismissMenu"
              disabled={busy}
              onClick={() => toggle(true)}
              aria-label={t('moreMenu')}
            >
              <Menu />
            </button>
            {t(page)}
          </h2>
          <div className="actions">
            {demo && <span className="pill">{t('sample')}</span>}
            {langSelect}
            <button onClick={() => task(load)}>
              <RotateCw size={19} />
            </button>
            <button
              disabled={busy}
              onClick={exit}
              aria-label={t(standalone ? 'logout' : 'home')}
            >
              {standalone ? <LogOut size={19} /> : t('home')}
            </button>
          </div>
        </div>
        {content()}
      </main>
      <div className="staffTabs">
        {[
          'dashboard',
          'products',
          'stock',
          'orders',
          'history',
          'notifications',
        ]
          .filter((k) => sectionsAllowed.includes(k))
          .slice(0, 4)
          .map((k) => {
            const I = sections[k]
            return (
              <button
                key={k}
                className={page === k ? 'picked' : ''}
                disabled={busy}
                onClick={() => change(k)}
              >
                <I />
                {t(k)}
              </button>
            )
          })}
        <button disabled={busy} onClick={() => toggle(true)}>
          <Menu />
          {t('moreMenu')}
        </button>
      </div>
    </div>
  )
}

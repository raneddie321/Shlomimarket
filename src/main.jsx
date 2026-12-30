import { lazy as lazyModule } from 'react'
const Management = lazyModule(() => import('./Management'))
import { description } from './descriptions'
import React, {
  useState as state,
  useEffect as effect,
  useRef,
  lazy,
  Suspense,
} from 'react'
import { createRoot } from 'react-dom/client'
import {
  Search,
  Heart,
  UserRound,
  ShoppingCart,
  Globe2,
  ChevronDown,
  Truck,
  Menu,
  ClipboardList,
  ChevronLeft,
  ChevronRight,
  ArrowLeft,
  ArrowRight,
  BadgePercent,
  Leaf,
  House,
  LayoutGrid,
  List,
  X,
  Plus,
  Minus,
  Trash2,
  Store,
  CheckCircle2,
  Headphones,
  ShoppingBasket,
  Flame,
  Sparkles,
  Star,
  PackageSearch,
  SlidersHorizontal,
} from 'lucide-react'
import { langs, codes, dict, statuses } from './i18n'
import {
  Summary,
  Receipt,
  Picture,
  cash,
  call,
  sum,
  date,
  whatsapp,
} from './common'
import { quote } from '../pricing'
import '@fontsource/assistant/400.css'
import '@fontsource/assistant/600.css'
import '@fontsource/assistant/700.css'
import '@fontsource/assistant/800.css'
import './style.css'
const Admin = lazy(() => import('./Admin'))
const get = (k, f) =>
  JSON.parse(localStorage.getItem('sm2-' + k) || 'null') ?? f
const put = (k, v) => localStorage.setItem('sm2-' + k, JSON.stringify(v))
const empty = { fav: [], lists: [] }
function Modal({ title, children, close, side, t }) {
  let ref = useRef()
  effect(() => {
    let d = ref.current
    d.showModal()
    document.body.style.overflow = 'hidden'
    return () => {
      d.close()
      document.body.style.overflow = ''
    }
  }, [])
  return (
    <dialog
      className={side ? 'drawer' : ''}
      ref={ref}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div className="inside">
        <div className="line modalTitle">
          <h2>{title}</h2>
          <button aria-label={t('close')} onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}
function App() {
  const [l, lang] = state(get('lang', 0)),
    [db, set] = state(null),
    [page, go] = state('home'),
    [modal, open] = state(''),
    [q, query] = state(''),
    [cat, category] = state(0),
    [filters, filter] = state({}),
    [list, view] = state(false),
    [limit, more] = state(30),
    [slide, show] = state(0),
    [cart, update] = state(get('cart', {})),
    [saved, remember] = state(get('saved', empty)),
    [message, msg] = state(''),
    [delivery, ship] = state(true),
    [code, coupon] = state(''),
    [receipt, order] = state(null),
    [focused, focus] = state(false),
    [busy, wait] = state(false),
    [details, form] = state({}),
    [failed, fail] = state(false),
    [offset, move] = state(0),
    [formError, err] = state(''),
    [remote, quoted] = state(null)
  const timer = useRef(),
    input = useRef(),
    rtl = [0, 2].includes(l),
    Arrow = rtl ? ArrowLeft : ArrowRight,
    Next = rtl ? ChevronLeft : ChevronRight,
    Prev = rtl ? ChevronRight : ChevronLeft
  const t = (k) => dict[k]?.[l] ?? k
  function toast(k) {
    clearTimeout(timer.current)
    msg(k)
    timer.current = setTimeout(() => msg(''), 2600)
  }
  async function task(fn) {
    if (busy) return
    wait(true)
    err('')
    try {
      await fn()
    } catch (e) {
      if (e.message === 'paymentError') sessionStorage.removeItem('checkoutKey')
      let k = dict[e.message] ? e.message : 'retry'
      toast(k)
      err(k)
    } finally {
      wait(false)
    }
  }
  async function refresh(initial = false) {
    let data = await call('init')
    set(data)
    fail(false)
    if (initial) {
      remember(data.user?.saved || get('saved', empty))
      if (new URLSearchParams(location.search).has('terms')) open('terms')
      const route = location.pathname.split('/')
      if (route[1] === 'product' && data.products.some((p) => p.id == route[2]))
        open(+route[2])
      if (route[1] === 'admin')
        data.user && data.user.role !== 'customer' ? go('admin') : open('login')
    }
  }
  effect(() => {
    refresh(true).catch(() => fail(true))
    const qs = new URLSearchParams(location.search)
    const ref = qs.get('returnPayment') || qs.get('cancelPayment')
    if (ref) {
      let attempts = 0
      async function returned() {
        try {
          const r = await call('paymentState', { ref })
          order({ ...r, ref })
          open('paymentState')
          if (r.paymentStatus === 'paid') {
            update({})
            coupon('')
            sessionStorage.removeItem('checkoutKey')
            history.replaceState({}, '', '/')
          } else if (
            r.paymentStatus === 'pending' &&
            attempts++ < 5 &&
            !qs.get('cancelPayment')
          )
            setTimeout(returned, 2800)
        } catch {
          toast('retry')
        }
      }
      returned()
    }
    const back = () => {
      open('')
      go('home')
      query('')
      category(0)
      refresh(true)
    }
    addEventListener('popstate', back)
    return () => removeEventListener('popstate', back)
  }, [])
  effect(() => {
    put('lang', l)
    document.documentElement.lang = codes[l]
    document.documentElement.dir = rtl ? 'rtl' : 'ltr'
  }, [l])
  effect(() => {
    put('cart', cart)
  }, [cart])
  effect(() => {
    err('')
  }, [modal])
  effect(() => {
    let alive = true
    quoted(null)
    if ((modal === 'cart' || modal === 'checkout') && Object.keys(cart).length)
      call('quote', { cart, delivery, code })
        .then((r) => {
          if (alive) quoted(r)
        })
        .catch((e) => {
          if (alive) err(e.message)
        })
    return () => (alive = false)
  }, [cart, delivery, code, modal])
  let selected = db?.products.find((p) => p.id === modal)
  effect(() => {
    document.title = (selected ? selected.n[l] : t(page)) + ' | ' + t('shop')
    let tag = document.querySelector('meta[name=description]')
    tag.content = selected
      ? [selected.n[l], selected.unit, selected.brand, t('shop')].join(' ')
      : t('shop') + ' · ' + t('sub0') + ' · ' + t('delivery')
  }, [modal, l, page, db])
  if (!db)
    return (
      <div className="splash">
        <img src="/small.png" width="110" />
        {failed ? (
          <button className="primary" onClick={() => location.reload()}>
            {t('retry')}
          </button>
        ) : (
          <>
            <i />
            <i />
          </>
        )}
      </div>
    )
  const { products, user, settings: s, demo } = db,
    cats = db.categories.slice().sort((a, b) => a.rank - b.rank),
    find = (id) => products.find((x) => x.id === Number(id)),
    group = (id) => cats.find((x) => x.id === Number(id)),
    name = (x) => x?.n?.[l] || '',
    title = (k) => (typeof k === 'number' ? name(group(k)) : t(k))
  function close() {
    if (selected || (location.pathname === '/admin' && page !== 'admin'))
      history.replaceState({}, '', '/')
    open('')
  }
  function detail(id) {
    history.pushState({}, '', '/product/' + id)
    open(id)
    focus(false)
  }
  function navigate(key = 'home', id = 0, word = '') {
    if (key === 'admin') {
      location.assign('/admin')
      return
    }
    history.pushState({}, '', '/')
    open('')
    go(key)
    category(id)
    query(word)
    filter({})
    focus(false)
    more(30)
    window.scrollTo(0, 0)
  }
  function account() {
    if (user) refresh().catch(() => toast('retry'))
    open(user ? 'account' : 'login')
  }
  const isAdmin = user && user.role !== 'customer'
  function persist(next) {
    remember(next)
    if (user) call('profile', { saved: next }).catch(() => toast('retry'))
    else put('saved', next)
  }
  const toggle = (a, id) =>
    a.includes(id) ? a.filter((i) => i !== id) : [...a, id]
  const heart = (p) => (
    <button
      className={'heart ' + (saved.fav.includes(p.id) ? 'liked' : '')}
      aria-label={t('favorites')}
      onClick={() => persist({ ...saved, fav: toggle(saved.fav, p.id) })}
    >
      <Heart size={21} />
    </button>
  )
  function change(id, n) {
    if (n > (find(id)?.stock || 0)) return toast('stockError')
    err('')
    const next = { ...cart }
    if (n) next[id] = n
    else delete next[id]
    update(next)
    toast(!n ? 'removed' : cart[id] ? 'updated' : 'added')
  }
  function bulk(rows) {
    let next = { ...cart }
    for (let { id, qty } of rows) {
      next[id] = (next[id] || 0) + qty
      if (!find(id) || next[id] > find(id).stock) return toast('stockError')
    }
    update(next)
    open('cart')
  }
  const count = sum(Object.values(cart))
  let localTotal = sum(
    Object.entries(cart),
    ([id, n]) => n * (find(id)?.sale || find(id)?.price || 0),
  )
  try {
    localTotal = quote(db, cart, false, code).total
  } catch {}
  function add(p, full = false) {
    let n = cart[p.id] || 0
    return n ? (
      <div className="step">
        <button aria-label="+" onClick={() => change(p.id, n + 1)}>
          <Plus size={18} />
        </button>
        {n}
        <button aria-label="−" onClick={() => change(p.id, n - 1)}>
          <Minus size={18} />
        </button>
      </div>
    ) : (
      <button
        className={full ? 'primary' : 'add'}
        disabled={!p.stock}
        aria-label={t('add')}
        onClick={() => change(p.id, 1)}
      >
        {!p.stock ? (
          t('out')
        ) : (
          <>
            <Plus />
            {full && t('add')}
          </>
        )}
      </button>
    )
  }
  const price = (p) => (
    <div className="price">
      {cash(p.sale || p.price)} {p.sale > 0 && <del>{cash(p.price)}</del>}
    </div>
  )
  function card(p) {
    return (
      <article key={p.id}>
        {heart(p)}
        {p.sale > 0 ? (
          <span className="badge">
            -{Math.round(100 - (p.sale / p.price) * 100)}%
          </span>
        ) : p.fresh ? (
          <span className="badge green">{t('fresh')}</span>
        ) : null}
        <button className="product" onClick={() => detail(p.id)}>
          <Picture p={p} />
          <strong>{name(p)}</strong>
          <small>
            <bdi>{p.unit}</bdi> {p.brand && ' · ' + p.brand}
          </small>
        </button>
        <div className="line buy">
          {price(p)}
          {add(p)}
        </div>
      </article>
    )
  }
  const displayProducts = products.map((p) => {
    if (!p.stock || !db.promos.some((r) => !r.code)) return p
    const amount = quote(db, { [p.id]: 1 }, false).total
    return amount > 0 && amount < p.price ? { ...p, sale: amount } : p
  })
  const priority = [1, 21, 56, 16, 5, 36, 52, 3, 6]
  const rank = (p) =>
    priority.includes(p.id) ? priority.indexOf(p.id) : p.id + 10
  const sorted = displayProducts.slice().sort((a, b) => rank(a) - rank(b))
  const matches = (p, word) =>
    [...p.n, p.brand, p.barcode, ...(group(p.cat)?.n || [])]
      .join(' ')
      .toLowerCase()
      .includes(word.toLowerCase().trim())
  const groups = {
    deals: sorted.filter((p) => p.sale),
    popular: (db.popular || [])
      .map((id) => displayProducts.find((p) => p.id === id))
      .filter(Boolean),
    featured: sorted.filter((p) => p.featured),
    fresh: sorted.filter((p) => p.fresh),
    favorites: sorted.filter((p) => saved.fav.includes(p.id)),
  }
  const results = (groups[page] || sorted).filter(
    (p) =>
      (!cat ||
        cat === p.cat ||
        group(p.cat)?.parent === cat ||
        (cat === 21 && p.sale)) &&
      (!q || matches(p, q)) &&
      (!filters.brand || p.brand === filters.brand) &&
      (!filters.stock || p.stock) &&
      (!filters.sale || p.sale) &&
      (!filters.max || (p.sale || p.price) <= filters.max),
  )
  const langSelect = (
    <label className="language">
      <Globe2 size={19} />
      <span>{langs[l]}</span>
      <ChevronDown size={15} />
      <select
        aria-label="Language"
        value={l}
        onChange={(e) => lang(+e.target.value)}
      >
        {langs.map((x, i) => (
          <option key={x} value={i}>
            {x}
          </option>
        ))}
      </select>
    </label>
  )
  const logo = (
    <button className="logo" onClick={() => navigate()}>
      <img src={s.logo || '/small.png'} alt={t('shop')} />
    </button>
  )
  const search = () => {
    navigate('search', 0, q)
    setTimeout(() => input.current?.focus(), 100)
  }
  const header = (
    <header>
      <div className="wrap top">
        {logo}
        <div className="search">
          <form
            onSubmit={(e) => {
              e.preventDefault()
              navigate('search', 0, q)
              input.current.blur()
            }}
          >
            <Search size={23} />
            <input
              type="search"
              placeholder={t('hint')}
              ref={input}
              value={q}
              onChange={(e) => {
                query(e.target.value)
                focus(true)
              }}
              onFocus={() => focus(true)}
              onBlur={() => setTimeout(() => focus(false), 200)}
            />
            <button aria-label={t('search')}>
              <Arrow size={21} />
            </button>
          </form>
          {focused && q && (
            <div className="suggest">
              {sorted
                .filter((p) => matches(p, q))
                .slice(0, 5)
                .map((p) => (
                  <button
                    key={p.id}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => detail(p.id)}
                  >
                    <Picture p={p} />
                    {name(p)} <bdi>{p.unit}</bdi>
                    {price(p)}
                  </button>
                ))}
              {!products.some((p) => matches(p, q)) && t('notFound')}
            </div>
          )}
        </div>
        {langSelect}
        <button className="login" onClick={account}>
          <UserRound />
          {user ? user.name.split(' ')[0] : t('login')}
        </button>
        <button
          aria-label={t('favorites')}
          onClick={() => navigate('favorites')}
        >
          <Heart />
        </button>
        <button
          className="primary basket"
          aria-label={t('cart')}
          onClick={() => open('cart')}
        >
          <span>
            <ShoppingCart />
            <i>{count}</i>
          </span>
          {cash(localTotal)}
        </button>
      </div>
      <nav>
        <div className="wrap">
          <button className="menu" onClick={() => navigate('categories')}>
            <Menu />
            {t('allCats')}
            <ChevronDown size={16} />
          </button>
          <button className="saleNav" onClick={() => navigate('deals')}>
            <BadgePercent />
            {t('deals')}
          </button>
          <button onClick={() => navigate('popular')}>{t('popular')}</button>
          <button onClick={() => navigate('fresh')}>{t('fresh')}</button>
          <button onClick={() => open('lists')}>
            <ClipboardList />
            {t('lists')}
          </button>
          <button className="push" onClick={() => open('track')}>
            <Truck />
            {t('track')}
          </button>
          <button onClick={() => open('contact')}>
            <Headphones />
            {t('contact')}
          </button>
        </div>
      </nav>
    </header>
  )
  function catCard(c) {
    return (
      <button
        key={c.id}
        className="category"
        style={{
          background: [
            '#edf7e8',
            '#fff2de',
            '#e8f4ff',
            '#fff6d9',
            '#ffebeb',
            '#e6f5fa',
            '#f0edff',
            '#fff0e9',
            '#fff5dd',
            '#eaf5f0',
          ][c.rank % 10],
        }}
        onClick={() =>
          navigate(c.id === 21 ? 'deals' : 'products', c.id === 21 ? 0 : c.id)
        }
      >
        <Picture p={c} />
        <b>{name(c)}</b>
      </button>
    )
  }
  const heading = (k, Icon, link, label = 'all') => (
    <div className="line heading">
      <h2>
        {Icon && <Icon />}
        {t(k)}
      </h2>
      <button onClick={link}>
        {t(label)}
        <Next size={18} />
      </button>
    </div>
  )
  let banner = s.banners?.[slide] || {},
    categoryOrder = cats.slice()
  // Until PayPal is connected, a signed-in manager can rehearse a paid order.
  const rehearsal =
    !demo && !db.online && ['owner', 'manager'].includes(user?.role)
  const closed = !db.accepting && !rehearsal
  const waiting = !products.length && !demo
  const home = (
    <>
      <section
        className="hero"
        style={{
          backgroundImage: 'url("' + (banner.img || '/hero.webp') + '")',
        }}
      >
        <div className="copy" key={slide}>
          <h1>{banner.title?.[l] || t(waiting ? 'shop' : 'hero' + slide)}</h1>
          <p>{banner.sub?.[l] || t(waiting ? 'opening' : 'sub' + slide)}</p>
          <button
            className="primary"
            onClick={() =>
              waiting
                ? open('contact')
                : navigate(
                    ['deals', 'products', 'products', 'products'][slide],
                    slide === 1 ? 1 : 0,
                  )
            }
          >
            {t(waiting ? 'contact' : slide ? 'continue' : 'cta')}
            <Arrow size={21} />
          </button>
        </div>
        {(!waiting || s.banners.length > 1) && (
          <>
            {' '}
            <button
              className="round prev"
              aria-label="‹"
              onClick={() => show((slide + 3) % 4)}
            >
              <Prev />
            </button>
            <button
              className="round next"
              aria-label="›"
              onClick={() => show((slide + 1) % 4)}
            >
              <Next />
            </button>
            <div className="dots">
              {[0, 1, 2, 3].map((i) => (
                <button
                  aria-label={t('hero' + i)}
                  key={i}
                  className={slide === i ? 'on' : ''}
                  onClick={() => show(i)}
                />
              ))}
            </div>
          </>
        )}
      </section>
      {closed && (
        <div
          className="noticeBox"
          style={{ marginTop: 22, textAlign: 'center' }}
        >
          {t('closedStore')}
        </div>
      )}
      {!waiting && (
        <>
          {heading('byCat', null, () => navigate('categories'), 'allCats')}
          <section className="rail">
            <div className="cats">
              {Array.from({ length: Math.min(8, cats.length) }, (_, i) =>
                catCard(categoryOrder[(i + offset) % cats.length]),
              )}
            </div>
            {!!offset && (
              <button
                className="round prev"
                onClick={() => move(Math.max(0, offset - 4))}
              >
                <Prev />
              </button>
            )}
            {cats.length > 8 && (
              <button
                className="round next"
                aria-label={t('more')}
                onClick={() => move((offset + 4) % cats.length)}
              >
                <Next />
              </button>
            )}
          </section>
          {['products', 'deals', 'popular', 'fresh', 'featured'].map((k, i) =>
            k === 'products' ? (
              demo ? null : (
                <section key={k}>
                  {heading('products', ShoppingBasket, () =>
                    navigate('products'),
                  )}
                  <div className="grid homeGrid">
                    {sorted.slice(0, 6).map(card)}
                  </div>
                </section>
              )
            ) : !groups[k].length &&
              (k !== 'deals' || !db.promos.length) ? null : (
              <section key={k} className={k}>
                {heading(
                  i > 1 ? k : 'weekly',
                  [BadgePercent, Flame, Sparkles, Star][i - 1],
                  () => navigate(k),
                  i > 1 ? 'all' : 'cta',
                )}
                {demo && i === 1 && (
                  <small className="notice">{t('demo')}</small>
                )}
                <div className="grid homeGrid">
                  {groups[k].slice(0, 6).map(card)}
                </div>
                {i === 1 &&
                  db.promos
                    .filter(
                      (p) =>
                        (!p.start ||
                          p.start <= new Date().toISOString().slice(0, 10)) &&
                        (!p.end ||
                          p.end >= new Date().toISOString().slice(0, 10)) &&
                        (!p.limit || p.used < p.limit),
                    )
                    .map((p) => (
                      <button
                        className="coupon"
                        key={p.id}
                        onClick={() => {
                          if (p.code) {
                            coupon(p.code)
                            open('cart')
                          } else if (p.product && find(p.product))
                            detail(p.product)
                          else navigate('products', p.cat || 0)
                        }}
                      >
                        <BadgePercent />
                        {p.code ? t('code') : t('deals')}{' '}
                        <b>
                          {p.code ||
                            name(group(p.cat)) ||
                            name(find(p.product))}
                        </b>{' '}
                        · {t(p.kind)} {p.kind === 'bundle' ? p.x + ' + ' : ''}
                        {p.value}
                      </button>
                    ))}
              </section>
            ),
          )}
        </>
      )}
      <div className="benefits">
        {[Truck, Store, Leaf].map((I, i) => (
          <div key={i}>
            <I />
            {t(['delivery', 'pickup', 'benefit'][i])}
          </div>
        ))}
      </div>
    </>
  )
  const nothing = (
    <div className="empty">
      <ShoppingBasket size={54} />
      <h3>{t(page === 'search' && !modal ? 'notFound' : 'empty')}</h3>
      <button className="primary" onClick={() => navigate()}>
        {t('continue')}
      </button>
    </div>
  )
  const catalog = (
    <>
      <div className="crumb">
        <button onClick={() => navigate()}>{t('home')}</button> /{' '}
        {title(cat || page)}
      </div>
      <div className="line">
        <h2>{title(cat || page)}</h2>
        {demo && <small>{t('demo')}</small>}
      </div>
      {page === 'categories' ? (
        <div className="cats allCats">{cats.map(catCard)}</div>
      ) : (
        <>
          <div className="filters">
            <SlidersHorizontal />
            <select
              aria-label={t('cat')}
              value={cat}
              onChange={(e) => category(+e.target.value)}
            >
              <option value="0">{t('allCats')}</option>
              {cats.map((c) => (
                <option key={c.id} value={c.id}>
                  {name(c)}
                </option>
              ))}
            </select>
            <select
              value={filters.brand || ''}
              onChange={(e) => filter({ ...filters, brand: e.target.value })}
            >
              <option value="">{t('brand')}</option>
              {[...new Set(products.map((p) => p.brand).filter(Boolean))].map(
                (b) => (
                  <option key={b}>{b}</option>
                ),
              )}
            </select>
            <input
              type="number"
              min="0"
              placeholder={t('max')}
              value={filters.max || ''}
              onChange={(e) => filter({ ...filters, max: e.target.value })}
            />
            {['sale', 'stock'].map((k) => (
              <label key={k}>
                <input
                  type="checkbox"
                  checked={!!filters[k]}
                  onChange={(e) =>
                    filter({ ...filters, [k]: e.target.checked })
                  }
                />
                {t(k === 'sale' ? 'deals' : 'available')}
              </label>
            ))}
            <button
              className={'push ' + (!list ? 'active' : '')}
              aria-label={t('grid')}
              onClick={() => view(false)}
            >
              <LayoutGrid />
            </button>
            <button
              className={list ? 'active' : ''}
              aria-label={t('list')}
              onClick={() => view(true)}
            >
              <List />
            </button>
          </div>
          <div className={'grid ' + (list ? 'list' : '')}>
            {results.slice(0, limit).map(card)}
          </div>
          {!results.length && nothing}
          {results.length > limit && (
            <button className="primary center" onClick={() => more(limit + 30)}>
              {t('more')}
            </button>
          )}
        </>
      )}
    </>
  )
  const submit = (fn) => (e) => {
    e.preventDefault()
    const v = Object.fromEntries(new FormData(e.currentTarget))
    task(() => fn(v))
  }
  function fields(keys, defaults = {}, optional = []) {
    return keys.split(' ').map((k) => (
      <label key={k}>
        {t(k)}
        <input
          name={k}
          defaultValue={defaults[k] || ''}
          required={!optional.includes(k)}
          type={
            {
              email: 'email',
              phone: 'tel',
              password: 'password',
              id: 'number',
            }[k] || 'text'
          }
          minLength={k === 'password' ? 8 : undefined}
          pattern={k === 'phone' ? '[0-9+ \\-]{8,18}' : undefined}
        />
      </label>
    ))
  }
  const action = (k) => (
    <button className="primary wide" disabled={busy}>
      {t(k)}
    </button>
  )
  function editList(index = -1, id) {
    const lists = [...saved.lists],
      str = prompt(t('listName'), lists[index]?.name || '')?.trim()
    if (!str) return
    if (index < 0) lists.push({ name: str, ids: id ? [id] : [] })
    else lists[index] = { ...lists[index], name: str }
    persist({ ...saved, lists })
    toast('saved')
  }
  function listToggle(i, id) {
    const lists = saved.lists.map((x, j) =>
      i === j ? { ...x, ids: toggle(x.ids, id) } : x,
    )
    persist({ ...saved, lists })
  }
  const controls = (
    <div className="switch">
      {['delivery', 'pickup'].map((k, i) => (
        <button
          type="button"
          className={delivery === !i ? 'active' : ''}
          key={k}
          onClick={() => ship(!i)}
        >
          {i ? <Store /> : <Truck />}
          {t(k)}
        </button>
      ))}
    </div>
  )
  let estimate
  try {
    estimate = quote(db, cart, delivery, code)
  } catch {}
  let bill = remote || estimate
  function body() {
    if (selected) {
      const p = displayProducts.find((x) => x.id === selected.id)
      return (
        <>
          <div className="detail">
            <Picture p={p} />
            <div>
              {price(p)}
              <p>{description(p, l)}</p>
              <bdi>{p.unit}</bdi>
              <p>
                {t('barcode')} {p.barcode}
              </p>
              {demo && <small>{t('demo')}</small>}
              <div className="line">
                {add(p, true)}
                {heart(p)}
              </div>
            </div>
          </div>
          <h3>{t('toList')}</h3>
          <div className="actions">
            {saved.lists.map((x, i) => (
              <button key={i} onClick={() => listToggle(i, p.id)}>
                {x.ids.includes(p.id) ? '✓' : '+'} {x.name}
              </button>
            ))}
            <button onClick={() => editList(-1, p.id)}>+ {t('new')}</button>
          </div>
          <h3>{t('related')}</h3>
          <div className="related">
            {products
              .filter((x) => x.cat === p.cat && x.id !== p.id)
              .slice(0, 3)
              .map(card)}
          </div>
        </>
      )
    }
    switch (modal) {
      case 'cart':
        return count ? (
          <>
            {controls}
            {Object.entries(cart).map(([id, n]) => {
              let p = find(id)
              return (
                <div className="cartRow" key={id}>
                  <Picture p={p} />
                  <div>
                    <b>{name(p) || t('out')}</b>
                    <small>{p?.unit}</small>
                    {cash((p?.sale || p?.price || 0) * n)}
                  </div>
                  {p && add(p)}
                  <button
                    aria-label={t('delete')}
                    onClick={() => change(id, 0)}
                  >
                    <Trash2 size={18} />
                  </button>
                </div>
              )
            })}
            <form
              className="inline"
              onSubmit={submit(async (v) => {
                await call('quote', { cart, delivery, code: v.code })
                coupon(v.code)
                toast('saved')
              })}
            >
              <input
                key={code}
                name="code"
                defaultValue={code}
                placeholder={t('code')}
              />
              <button>{t('apply')}</button>
              {code && (
                <button type="button" onClick={() => coupon('')}>
                  <X />
                </button>
              )}
            </form>
            {bill && <Summary t={t} o={bill} />}
            {demo && <small>{t('noCharge')}</small>}
            {closed && <p>{t('closedStore')}</p>}
            <button
              className="primary wide"
              disabled={!bill || closed}
              onClick={() => open('checkout')}
            >
              {t('checkout')}
              <Arrow />
            </button>
            <button className="wide" onClick={close}>
              {t('continue')}
            </button>
          </>
        ) : (
          nothing
        )
      case 'checkout':
        return (
          <>
            {controls}
            {demo && <div className="noticeBox">{t('noCharge')}</div>}
            {rehearsal && <div className="noticeBox">{t('testMode')}</div>}
            <form
              onSubmit={submit(async (v) => {
                if (!remote) throw Error('retry')
                const cartId = JSON.stringify([
                  cart,
                  v.email,
                  delivery,
                  code,
                  v.payment,
                  remote.total,
                ])
                const old = JSON.parse(
                  sessionStorage.getItem('checkoutKey') || 'null',
                )
                const key =
                  old?.cartId === cartId ? old.key : crypto.randomUUID()
                sessionStorage.setItem(
                  'checkoutKey',
                  JSON.stringify({ cartId, key }),
                )
                const o = await call('order', {
                  key,
                  revision: s.revision,
                  ...v,
                  cart,
                  delivery,
                  code,
                  total: remote.total,
                  test: rehearsal,
                })
                if (o.test) {
                  order({ ...o, paymentStatus: o.paymentStatus || 'pending' })
                  open('paymentState')
                  return
                }
                if (o.redirect) {
                  // The Android app opens other sites only from a direct tap.
                  if (/; wv\)/.test(navigator.userAgent)) {
                    order({ ...o, paymentStatus: 'pending' })
                    open('paymentState')
                    return
                  }
                  location.assign(o.redirect)
                  return
                }
                sessionStorage.removeItem('checkoutKey')
                order(o)
                update({})
                coupon('')
                open('received')
                refresh()
              })}
            >
              <div className="formgrid">
                {fields('name phone email', user || {})}
              </div>
              {delivery ? (
                <>
                  {user?.addresses && (
                    <select
                      defaultValue=""
                      onChange={(e) => {
                        let [city, street, house] = e.target.value
                          .split(',')
                          .map((x) => x.trim())
                        form({ city, street, house })
                      }}
                    >
                      <option value="">{t('address')}</option>
                      {user.addresses.split('\n').map((a) => (
                        <option key={a}>{a}</option>
                      ))}
                    </select>
                  )}
                  <div className="formgrid" key={JSON.stringify(details)}>
                    {fields(
                      'city street house apt floor instructions',
                      details,
                      ['apt', 'floor', 'instructions'],
                    )}
                  </div>
                  {s.zones && (
                    <p>
                      {t('deliverTo')}: {s.zones}
                    </p>
                  )}
                  {s.deliveryHours && (
                    <p>
                      {t('deliveryHours')}: {s.deliveryHours}
                    </p>
                  )}
                  {s.minimum > 0 && (
                    <p>
                      {t('minimum')} {cash(s.minimum)}
                    </p>
                  )}
                </>
              ) : (
                <p>
                  {t('address')} · {s.address || t('missing')}
                </p>
              )}
              {fields('notes', {}, ['notes'])}
              <label>
                {t('payment')}
                <select name="payment" key={String(delivery)}>
                  {(db.online || rehearsal) && (
                    <>
                      <option value="card">{t('card')}</option>
                      <option value="paypal">{t('paypal')}</option>
                    </>
                  )}
                  {(s.cash || demo) && (
                    <option value={delivery ? 'courier' : 'pickup'}>
                      {t(delivery ? 'courier' : 'collect')}
                    </option>
                  )}
                  {demo && <option value="later">{t('later')}</option>}
                </select>
              </label>
              {!demo && (
                <>
                  <details>
                    <summary>{t('terms')}</summary>
                    <p style={{ whiteSpace: 'pre-wrap' }}>{s.terms}</p>
                  </details>
                  <a href="/?terms=1" target="_blank" rel="noopener">
                    {t('terms')} ↗
                  </a>
                  <label style={{ display: 'flex', flexDirection: 'row' }}>
                    <input type="checkbox" name="agreed" required />
                    {t('agree')}
                  </label>
                </>
              )}
              {bill && <Summary o={bill} t={t} />}
              <button
                className="primary wide"
                disabled={!remote || busy || closed}
              >
                {t('place')}
              </button>
            </form>
            <button className="wide" onClick={() => open('cart')}>
              {t('cart')}
            </button>
          </>
        )
      case 'terms':
        return (
          <div style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
            {s.terms}
          </div>
        )
      case 'paymentState':
        return (
          <>
            <h3>#{receipt.id}</h3>
            {receipt.test && <div className="noticeBox">{t('testOrder')}</div>}
            <p>{t(receipt.paymentStatus)}</p>
            {receipt.paymentStatus === 'pending' && (
              <div style={{ display: 'grid', gap: 12, marginTop: 16 }}>
                {receipt.redirect && (
                  <a
                    className="primary wide"
                    style={{ textAlign: 'center' }}
                    href={receipt.redirect}
                  >
                    {t('payNow')}
                  </a>
                )}
                <button
                  className={receipt.redirect ? 'wide' : 'primary wide'}
                  disabled={busy}
                  onClick={() =>
                    task(async () => {
                      const r = await call(
                        receipt.test ? 'testPay' : 'paymentState',
                        { ref: receipt.ref },
                      )
                      order({ ...receipt, ...r })
                      if (r.paymentStatus === 'paid') {
                        update({})
                        coupon('')
                        sessionStorage.removeItem('checkoutKey')
                        history.replaceState({}, '', '/')
                      }
                    })
                  }
                >
                  {t(receipt.test ? 'testPay' : 'checkPayment')}
                </button>
              </div>
            )}
          </>
        )
      case 'received':
        return (
          <>
            <CheckCircle2 size={54} color="#16864a" />
            <Receipt o={receipt} t={t} l={l} />
            {demo && <p>{t('noCharge')}</p>}
            <button className="primary wide" onClick={() => navigate()}>
              {t('continue')}
            </button>
          </>
        )
      case 'login':
      case 'register': {
        let reg = modal === 'register'
        return (
          <>
            <form
              onSubmit={submit(async (v) => {
                const person = await call(modal, v)
                await refresh()
                remember(person.saved || get('saved', empty))
                if (person.role !== 'customer') navigate('admin')
                else {
                  history.replaceState({}, '', '/')
                  open('account')
                }
              })}
            >
              {fields(reg ? 'name email password' : 'email password')}
              {action(modal)}
            </form>
            <button
              className="wide"
              onClick={() => open(reg ? 'login' : 'register')}
            >
              {t(reg ? 'login' : 'register')}
            </button>
          </>
        )
      }
      case 'account':
        return (
          user && (
            <>
              {isAdmin && (
                <button
                  className="primary wide"
                  onClick={() => navigate('admin')}
                >
                  {t('admin')}
                </button>
              )}
              <div className="actions">
                {['lists', 'favorites', 'track', 'contact'].map((k) => (
                  <button
                    key={k}
                    onClick={() => (k === 'favorites' ? navigate(k) : open(k))}
                  >
                    {t(k)}
                  </button>
                ))}
              </div>
              <p>{user.email}</p>
              <form
                onSubmit={submit(async (v) => {
                  await call('profile', v)
                  await refresh()
                  toast('saved')
                })}
              >
                {fields('name phone', user, ['phone'])}
                <label>
                  {t('addresses')}
                  <textarea name="addresses" defaultValue={user.addresses} />
                </label>
                {action('save')}
              </form>
              <h3>{t('orders')}</h3>
              {!db.orders.length && t('empty')}
              {db.orders
                .sort((a, b) => b.date - a.date)
                .map((o) => (
                  <details key={o.id}>
                    <summary>
                      #{o.id} · {date(o.date)} · {t(statuses[o.status])} ·{' '}
                      {cash(o.total)}
                    </summary>
                    <Receipt o={o} t={t} l={l} />
                    <button className="primary" onClick={() => bulk(o.items)}>
                      {t('reorder')}
                    </button>
                  </details>
                ))}
              <button
                className="wide"
                onClick={() =>
                  task(async () => {
                    await call('logout')
                    navigate()
                    remember(get('saved', empty))
                    form({})
                    await refresh()
                  })
                }
              >
                {t('logout')}
              </button>
            </>
          )
        )
      case 'lists':
        return (
          <>
            <button className="primary" onClick={() => editList()}>
              <Plus />
              {t('new')}
            </button>
            {saved.lists.map((x, i) => (
              <div className="saved" key={i}>
                <h3>{x.name}</h3>
                {x.ids.map((id) => (
                  <div className="line" key={id}>
                    <button onClick={() => detail(id)}>
                      {name(find(id))} {find(id)?.unit}
                    </button>
                    <button onClick={() => listToggle(i, id)}>
                      <X />
                    </button>
                  </div>
                ))}
                <div className="actions">
                  <button onClick={() => editList(i)}>{t('rename')}</button>
                  <button
                    disabled={!x.ids.length}
                    onClick={() => bulk(x.ids.map((id) => ({ id, qty: 1 })))}
                  >
                    {t('add')}
                  </button>
                  <button
                    onClick={() => {
                      if (confirm(t('confirm')))
                        persist({
                          ...saved,
                          lists: saved.lists.filter((_, j) => i !== j),
                        })
                    }}
                  >
                    <Trash2 />
                  </button>
                </div>
              </div>
            ))}
            {!saved.lists.length && nothing}
          </>
        )
      case 'track':
        return (
          <form
            onSubmit={submit(async (v) => {
              order(await call('track', v))
              open('status')
            })}
          >
            {fields('id phone')}
            {action('track')}
          </form>
        )
      case 'status':
        return (
          <div className="empty">
            <PackageSearch size={56} />
            <h2>#{receipt.id}</h2>
            <h3>{t(statuses[receipt.status])}</h3>
            <p>
              {date(receipt.date)} ·{' '}
              {t(receipt.delivery ? 'delivery' : 'pickup')}
            </p>
          </div>
        )
      case 'contact':
        return (
          <div className="contact">
            <p>{s.about || t('shop')}</p>
            {s.address && <p>{s.address}</p>}
            {s.hours && (
              <p>
                {t('hours')}: {s.hours}
              </p>
            )}
            {s.deliveryHours && (
              <p>
                {t('deliveryHours')}: {s.deliveryHours}
              </p>
            )}
            {s.zones && (
              <p>
                {t('deliverTo')}: {s.zones}
              </p>
            )}
            {s.phone && <a href={'tel:' + s.phone}>{s.phone}</a>}
            {s.email && <a href={'mailto:' + s.email}>{s.email}</a>}
            {s.whatsapp && <a href={whatsapp(s.whatsapp)}>WhatsApp</a>}
            {!s.phone && !s.email && !s.whatsapp && t('missing')}
          </div>
        )
    }
  }
  return (
    <>
      {page === 'admin' && isAdmin ? (
        <Suspense
          fallback={
            <div className="splash">
              <i />
            </div>
          }
        >
          <Admin
            {...{
              t,
              l,
              task,
              toast,
              user,
              langSelect,
              refresh,
              demo,
              busy,
              formError,
            }}
            exit={() => {
              navigate()
              refresh()
            }}
          />
        </Suspense>
      ) : (
        <>
          {header}
          <main className="wrap">{page === 'home' ? home : catalog}</main>
          <footer>
            <div className="wrap">
              {logo}
              {s.terms && (
                <button onClick={() => open('terms')}>{t('terms')}</button>
              )}
              <a href="/credits.html">{t('credits')}</a>
              <button onClick={() => open('contact')}>{t('contact')}</button>
              <button onClick={() => open('track')}>{t('track')}</button>
              <button onClick={() => open('lists')}>{t('lists')}</button>
              <button onClick={() => navigate('admin')}>{t('admin')}</button>
              {demo && <small>{t('demo')}</small>}
            </div>
          </footer>
          <div className="bottom">
            {[House, LayoutGrid, Search, ShoppingCart, UserRound].map(
              (I, i) => (
                <button
                  key={i}
                  onClick={
                    [
                      () => navigate(),
                      () => navigate('categories'),
                      search,
                      () => open('cart'),
                      account,
                    ][i]
                  }
                >
                  <I />
                  {t(['home', 'categories', 'search', 'cart', 'account'][i])}
                  {i === 3 && count > 0 && <i>{count}</i>}
                </button>
              ),
            )}
          </div>
        </>
      )}
      {modal && (
        <Modal
          key={modal}
          title={name(selected) || t(modal)}
          t={t}
          side={modal === 'cart'}
          close={close}
        >
          {body()}
          {formError && <p role="alert">{t(formError)}</p>}
          {message && <div role="status">{t(message)}</div>}
        </Modal>
      )}
      {message && !modal && <div role="status">{t(message)}</div>}
    </>
  )
}
const staffPath =
  location.pathname === '/admin' ||
  location.pathname === '/admin/' ||
  location.pathname === '/admin.html'
createRoot(document.getElementById('root')).render(
  staffPath ? (
    <Suspense
      fallback={
        <div className="splash">
          <i />
        </div>
      }
    >
      <Management />
    </Suspense>
  ) : (
    <App />
  ),
)
if ('serviceWorker' in navigator && import.meta.env.PROD)
  navigator.serviceWorker.register('/sw.js')

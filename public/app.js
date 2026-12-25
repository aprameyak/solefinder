const $ = (id) => document.getElementById(id)

const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })
const dollars = (cents) => money.format(cents / 100)

function el(tag, props = {}, ...kids) {
  const node = document.createElement(tag)
  for (const [key, value] of Object.entries(props)) {
    if (key === 'class') node.className = value
    else if (key === 'text') node.textContent = value
    else node.setAttribute(key, value)
  }
  for (const kid of kids) if (kid) node.append(kid)
  return node
}

const multi = {
  sizes: { param: 'size', box: $('sizes') },
  brands: { param: 'brand', box: $('brands') },
  models: { param: 'model', box: $('models') },
  categories: { param: 'category', box: $('categories') },
  retailers: { param: 'retailer', box: $('retailers') }
}

let controller = null
let timer = null

function option(value, label, checked) {
  const input = el('input', { type: 'checkbox', value: String(value) })
  input.checked = checked
  return el('label', {}, input, el('span', { text: label }))
}

function fill(name, items, selected) {
  const box = multi[name].box
  box.replaceChildren()
  for (const item of items) {
    const value = typeof item === 'object' ? item.id : item
    const label = typeof item === 'object' ? item.label : String(item)
    box.append(option(value, label, selected.has(String(value))))
  }
}

function selectedFrom(params, key) {
  const out = new Set()
  for (const raw of params.getAll(key)) {
    for (const part of raw.split(',')) if (part.trim()) out.add(part.trim())
  }
  return out
}

function readControls() {
  const params = new URLSearchParams()
  const q = $('q').value.trim()
  if (q) params.set('q', q)

  for (const group of Object.values(multi)) {
    const values = [...group.box.querySelectorAll('input:checked')].map((i) => i.value)
    if (values.length) params.set(group.param, values.join(','))
  }

  const condition = document.querySelector('input[name="condition"]:checked').value
  if (condition !== 'any') params.set('condition', condition)

  if ($('minPrice').value !== '') params.set('minPrice', $('minPrice').value)
  if ($('maxPrice').value !== '') params.set('maxPrice', $('maxPrice').value)

  if ($('sort').value !== 'price') params.set('sort', $('sort').value)
  return params
}

function safeHref(value) {
  return /^https?:\/\//i.test(value) ? value : '#'
}

function sizeList(sizes) {
  const wrap = el('div', { class: 'sizes' })
  sizes.forEach((s, i) => {
    if (i) wrap.append(' · ')
    wrap.append(el('b', { text: String(s.size) }), ` ${dollars(s.price)}`)
  })
  return wrap
}

function dealText(deal) {
  const names = { great: 'Great price', good: 'Good price', fair: 'Fair price', high: 'High price' }
  if (deal.label === 'fair') return names.fair
  return `${names[deal.label]}, ${Math.abs(deal.pct)}% ${deal.pct < 0 ? 'below' : 'above'} market`
}

function offerRow(offer, isBest) {
  const kind = el('div', { class: 'cond', text: offer.grade ? `Used, ${offer.grade}` : offer.condition === 'new' ? 'New' : 'Used' })

  const deal = offer.deal
    ? el('span', { class: `deal ${offer.deal.label}`, text: dealText(offer.deal) })
    : null
  const retailer = el('td', {}, el('div', { text: offer.retailer.name }), kind, deal)
  const sizes = el('td', {}, sizeList(offer.sizes))
  const ship = el('td', { class: 'num', text: offer.shipping ? dollars(offer.shipping) : 'Free' })
  const total = el('td', { class: 'num' }, el('strong', { text: dollars(offer.total) }))
  const link = el('a', {
    class: isBest ? 'go primary' : 'go',
    href: safeHref(offer.url),
    target: '_blank',
    rel: 'noopener noreferrer'
  }, 'View')
  link.setAttribute('aria-label', `View at ${offer.retailer.name}`)

  const row = el('tr', isBest ? { class: 'top-offer' } : {}, retailer, sizes, ship, total, el('td', { class: 'num' }, link))
  return row
}

function card(result) {
  const { model } = result
  const best = el('div', { class: 'best' },
    el('div', { class: 'label', text: 'Lowest total' }),
    el('div', { class: 'amount', text: dollars(result.bestTotal) }),
    result.discount ? el('div', { class: 'off', text: `${result.discount}% under retail` }) : null
  )

  const head = el('div', { class: 'card-head' },
    el('div', {},
      el('h3', { text: `${model.brand} ${model.name}` }),
      el('div', { class: 'meta', text: `${model.category[0].toUpperCase()}${model.category.slice(1)} · retail ${dollars(model.retail)} · ${result.offerCount} ${result.offerCount === 1 ? 'offer' : 'offers'}` })
    ),
    best
  )

  const header = el('tr', {},
    el('th', { text: 'Retailer' }),
    el('th', { text: 'Sizes and prices' }),
    el('th', { class: 'num', text: 'Shipping' }),
    el('th', { class: 'num', text: 'Total' }),
    el('th')
  )
  const body = result.offers.map((o) => offerRow(o, o.id === result.bestOfferId))
  const table = el('table', {}, el('thead', {}, header), el('tbody', {}, ...body))

  return el('article', { class: 'card' }, head, el('div', { class: 'table-wrap' }, table))
}

function render(data) {
  const list = $('list')
  list.replaceChildren()

  if (!data.total) {
    $('summary').textContent = 'No matches'
    list.append(el('div', { class: 'empty', text: 'Nothing matches those filters. Try another size, a wider price range or fewer brands.' }))
    return
  }

  const models = data.total === 1 ? 'model' : 'models'
  const offers = data.offerTotal === 1 ? 'offer' : 'offers'
  $('summary').textContent = `${data.total} ${models}, ${data.offerTotal} ${offers}`
  for (const result of data.results) list.append(card(result))
}

async function run() {
  const params = readControls()
  const qs = params.toString()
  history.replaceState(null, '', qs ? `?${qs}` : location.pathname)

  if (controller) controller.abort()
  controller = new AbortController()

  try {
    const res = await fetch(`/api/search?${qs}`, { signal: controller.signal })
    const data = await res.json()
    if (!res.ok) throw new Error(data.error || 'request failed')
    render(data)
  } catch (err) {
    if (err.name === 'AbortError') return
    $('summary').textContent = 'Something went wrong'
    $('list').replaceChildren(el('div', { class: 'empty', text: err.message }))
  }
}

function schedule(delay) {
  clearTimeout(timer)
  timer = setTimeout(run, delay)
}

function applyParams(params) {
  $('q').value = params.get('q') || ''
  $('minPrice').value = params.get('minPrice') || ''
  $('maxPrice').value = params.get('maxPrice') || ''
  $('sort').value = ['price', 'discount', 'name'].includes(params.get('sort')) ? params.get('sort') : 'price'
  const condition = ['new', 'used'].includes(params.get('condition')) ? params.get('condition') : 'any'
  document.querySelector(`input[name="condition"][value="${condition}"]`).checked = true
}

async function start() {
  const params = new URLSearchParams(location.search)
  let facets
  try {
    const res = await fetch('/api/facets')
    if (!res.ok) throw new Error(res.status)
    facets = await res.json()
  } catch {
    $('summary').textContent = 'Could not load filters'
    return
  }

  const labelSize = (s) => ({ id: s, label: String(s) })
  fill('sizes', facets.sizes.map(labelSize), selectedFrom(params, 'size'))
  fill('brands', facets.brands, selectedFrom(params, 'brand'))
  fill('models', facets.models.map((m) => ({ id: m.id, label: `${m.brand} ${m.name}` })), selectedFrom(params, 'model'))
  fill('categories', facets.categories, selectedFrom(params, 'category'))
  fill('retailers', facets.retailers.map((r) => ({ id: r.id, label: r.name })), selectedFrom(params, 'retailer'))
  applyParams(params)

  $('disclaimer').textContent = facets.sample
    ? "Some or all prices shown are sample data from fictional retailers. Always confirm the final price on the retailer's site."
    : "Prices come from retailer feeds and may have changed. Always confirm the final price on the retailer's site."

  $('filters').addEventListener('change', () => schedule(0))
  $('q').addEventListener('input', () => schedule(250))
  $('minPrice').addEventListener('input', () => schedule(400))
  $('maxPrice').addEventListener('input', () => schedule(400))
  $('sort').addEventListener('change', () => schedule(0))

  $('toggle').addEventListener('click', () => {
    const open = $('filters').classList.toggle('open')
    $('toggle').setAttribute('aria-expanded', String(open))
  })

  $('clear').addEventListener('click', () => {
    $('filters').querySelectorAll('input[type="checkbox"]').forEach((i) => (i.checked = false))
    applyParams(new URLSearchParams())
    schedule(0)
  })

  run()
}

start()

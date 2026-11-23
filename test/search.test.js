import test from 'node:test'
import assert from 'node:assert/strict'
import { buildCatalog, loadCatalog } from '../src/catalog.js'
import { parseFilters, ParamError } from '../src/params.js'
import { search, facets, rateDeal } from '../src/search.js'

const models = [
  { id: 'am90', brand: 'Nike', name: 'Air Max 90', category: 'lifestyle', retail: 10000 },
  { id: 'peg', brand: 'Nike', name: 'Pegasus', category: 'running', retail: 12000 },
  { id: 'clif', brand: 'Hoka', name: 'Clifton', category: 'running', retail: 15000 }
]

const retailers = [
  { id: 'a', name: 'Alpha', url: 'https://example.com/a', conditions: ['new', 'used'], shipping: 800, freeOver: 9000 },
  { id: 'b', name: 'Beta', url: 'https://example.com/b', conditions: ['new'], shipping: 0, freeOver: 0 },
  { id: 'c', name: 'Gamma', url: 'https://example.com/c', conditions: ['used'], shipping: 500, freeOver: 0 }
]

const listings = [
  { id: 'l1', model: 'am90', retailer: 'a', condition: 'new', url: 'https://example.com/1', sizes: { 9: 9500, 10: 9900 } },
  { id: 'l2', model: 'am90', retailer: 'b', condition: 'new', url: 'https://example.com/2', sizes: { 10: 9700, 11: 8000 } },
  { id: 'l3', model: 'am90', retailer: 'c', condition: 'used', grade: 'good', url: 'https://example.com/3', sizes: { 10: 4000, 10.5: 4200 } },
  { id: 'l4', model: 'peg', retailer: 'b', condition: 'new', url: 'https://example.com/4', sizes: { 10: 7000, 12: 6500 } },
  { id: 'l5', model: 'clif', retailer: 'a', condition: 'used', grade: 'like new', url: 'https://example.com/5', sizes: { 9: 8000 } }
]

const catalog = buildCatalog({ models, retailers, listings })
const run = (query = '') => search(catalog, parseFilters(new URLSearchParams(query)))
const ids = (res, modelId) => res.results.find((r) => r.model.id === modelId).offers.map((o) => o.id)

test('no filters returns every model with all its offers', () => {
  const res = run()
  assert.equal(res.total, 3)
  assert.equal(res.offerTotal, 5)
})

test('offers are ordered by total cost including shipping', () => {
  const res = run('model=am90')
  assert.deepEqual(ids(res, 'am90'), ['l3', 'l2', 'l1'])
})

test('free shipping kicks in at the retailer threshold', () => {
  const res = run('model=am90&condition=new&size=10')
  const alpha = res.results[0].offers.find((o) => o.id === 'l1')
  assert.equal(alpha.price, 9900)
  assert.equal(alpha.shipping, 0)
  const lowSize = run('model=am90&size=9').results[0].offers[0]
  assert.equal(lowSize.shipping, 0)
})

test('shipping applies below the free threshold', () => {
  const res = run('model=am90&condition=new&size=9')
  assert.equal(res.results[0].offers[0].total, 9500)
  const cheap = run('model=am90&size=11')
  assert.equal(cheap.results[0].offers[0].price, 8000)
  assert.equal(cheap.results[0].offers[0].shipping, 0)
})

test('multiple sizes match either size and keep per size prices', () => {
  const res = run('model=am90&size=10,10.5')
  const used = res.results[0].offers.find((o) => o.id === 'l3')
  assert.deepEqual(used.sizes, [
    { size: 10, price: 4000 },
    { size: 10.5, price: 4200 }
  ])
  assert.equal(used.price, 4000)
})

test('repeated query keys work the same as comma lists', () => {
  const a = run('size=9&size=12')
  const b = run('size=9,12')
  assert.deepEqual(a, b)
  assert.equal(a.total, 3)
})

test('multiple models in one search', () => {
  const res = run('model=am90,peg')
  assert.deepEqual(res.results.map((r) => r.model.id).sort(), ['am90', 'peg'])
})

test('brand filter is case insensitive', () => {
  assert.equal(run('brand=HOKA').total, 1)
  assert.equal(run('brand=nike,hoka').total, 3)
})

test('condition filter', () => {
  const used = run('condition=used')
  assert.ok(used.results.every((r) => r.offers.every((o) => o.condition === 'used')))
  assert.equal(used.offerTotal, 2)
  assert.equal(run('condition=new').offerTotal, 3)
})

test('price range applies per size and drops sizes outside it', () => {
  const res = run('model=am90&condition=new&minPrice=90&maxPrice=97')
  assert.deepEqual(ids(res, 'am90'), ['l1', 'l2'])
  const l1 = res.results[0].offers.find((o) => o.id === 'l1')
  assert.deepEqual(l1.sizes, [{ size: 9, price: 9500 }])
})

test('retailer filter', () => {
  const res = run('retailer=b')
  assert.equal(res.offerTotal, 2)
})

test('text query needs every word to match', () => {
  assert.equal(run('q=air max').total, 1)
  assert.equal(run('q=nike running').total, 0)
  assert.equal(run('q=NIKE').total, 2)
})

test('category filter', () => {
  assert.equal(run('category=running').total, 2)
})

test('filters combine with AND', () => {
  const res = run('brand=nike&size=10&condition=new&maxPrice=98')
  assert.deepEqual(res.results.map((r) => r.model.id).sort(), ['am90', 'peg'])
  assert.deepEqual(ids(res, 'am90'), ['l2'])
})

test('discount is measured against retail on the best offer', () => {
  const res = run('model=am90&condition=new&size=11')
  assert.equal(res.results[0].discount, 20)
})

test('discount never goes negative', () => {
  const over = buildCatalog({
    models: [models[0]],
    retailers,
    listings: [{ ...listings[0], sizes: { 9: 12000 } }]
  })
  const res = search(over, parseFilters(new URLSearchParams()))
  assert.equal(res.results[0].discount, 0)
})

test('sorting by discount and name', () => {
  const byDiscount = run('sort=discount')
  assert.equal(byDiscount.results[0].model.id, 'am90')
  const byName = run('sort=name')
  assert.deepEqual(byName.results.map((r) => r.model.id), ['clif', 'am90', 'peg'])
})

test('default sort is cheapest best total first', () => {
  const totals = run().results.map((r) => r.bestTotal)
  assert.deepEqual(totals, [...totals].sort((a, b) => a - b))
})

test('no matches gives an empty result, not an error', () => {
  const res = run('size=6&model=clif')
  assert.equal(res.total, 0)
  assert.deepEqual(res.results, [])
})

test('invalid input is rejected', () => {
  const bad = ['size=10.3', 'size=abc', 'size=99', 'minPrice=-5', 'maxPrice=abc', 'minPrice=100&maxPrice=50', 'condition=broken', 'sort=random', 'category=golf']
  for (const query of bad) {
    assert.throws(() => parseFilters(new URLSearchParams(query)), ParamError, query)
  }
})

test('oversized input is rejected', () => {
  const many = Array.from({ length: 41 }, (_, i) => i + 1).join(',')
  assert.throws(() => parseFilters(new URLSearchParams({ size: many })), ParamError)
  assert.throws(() => parseFilters(new URLSearchParams({ q: 'x'.repeat(101) })), ParamError)
})

test('facets list what can be filtered on', () => {
  const f = facets(catalog)
  assert.deepEqual(f.brands, ['Hoka', 'Nike'])
  assert.deepEqual(f.sizes, [9, 10, 10.5, 11, 12])
  assert.equal(f.models.length, 3)
  assert.equal(f.retailers.length, 3)
})

test('search over the seed catalog stays quick', () => {
  const real = loadCatalog()
  const filters = parseFilters(new URLSearchParams('size=9,10,11&brand=nike,adidas,hoka'))
  const start = performance.now()
  const res = search(real, filters)
  assert.ok(performance.now() - start < 100)
  assert.ok(res.total > 0)
})

test('deal rating compares an offer to the market median', () => {
  assert.equal(rateDeal(8000, 10000).label, 'great')
  assert.equal(rateDeal(9000, 10000).label, 'good')
  assert.equal(rateDeal(10200, 10000).label, 'fair')
  assert.equal(rateDeal(11000, 10000).label, 'high')
  assert.equal(rateDeal(8000, 10000).pct, -20)
  assert.equal(rateDeal(8000, undefined), null)
})

test('offers get a deal rating only when there is enough market data', () => {
  const rows = [
    ['a', 'new', { 10: 10000 }], ['b', 'new', { 10: 12000 }], ['c', 'new', { 10: 8000 }],
    ['a', 'used', { 10: 5000 }]
  ].map(([retailer, condition, sizes], i) => ({
    id: `d${i}`, model: 'am90', retailer, condition, ...(condition === 'used' ? { grade: 'good' } : {}),
    url: 'https://example.com/d', sizes
  }))
  const cat = buildCatalog({
    models,
    retailers: [{ ...retailers[0], conditions: ['new', 'used'] }, retailers[1], { ...retailers[1], id: 'c', name: 'Gamma' }],
    listings: rows
  })
  const res = search(cat, parseFilters(new URLSearchParams('model=am90')))
  const byId = Object.fromEntries(res.results[0].offers.map((o) => [o.id, o.deal]))
  assert.equal(byId.d2.label, 'great')
  assert.equal(byId.d1.label, 'high')
  assert.equal(byId.d0.label, 'fair')
  assert.equal(byId.d3, null)
})

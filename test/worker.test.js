import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { parseRobots, isAllowed } from '../src/worker/robots.js'
import { createFetcher, BlockedError } from '../src/worker/fetcher.js'
import { extractOffers } from '../src/worker/jsonld.js'
import { runAll, runSource, loadSources } from '../src/worker/run.js'
import { loadCatalog } from '../src/catalog.js'

const robotsTxt = `
User-agent: *
Disallow: /private
Disallow: /*.pdf$
Allow: /private/ok
Crawl-delay: 1

User-agent: SoleFinderBot
Disallow: /blocked
`

test('robots picks the most specific group for our agent', () => {
  const robots = parseRobots(robotsTxt, 'SoleFinderBot/0.1')
  assert.equal(isAllowed(robots, '/blocked/x'), false)
  assert.equal(isAllowed(robots, '/private'), true)
})

test('robots wildcard rules, longest match and crawl delay', () => {
  const robots = parseRobots(robotsTxt, 'OtherBot')
  assert.equal(isAllowed(robots, '/private/thing'), false)
  assert.equal(isAllowed(robots, '/private/ok'), true)
  assert.equal(isAllowed(robots, '/files/a.pdf'), false)
  assert.equal(isAllowed(robots, '/files/a.pdf?x=1'), true)
  assert.equal(isAllowed(robots, '/shoes'), true)
  assert.equal(robots.delay, 1)
})

test('empty disallow allows everything', () => {
  const robots = parseRobots('User-agent: *\nDisallow:', 'Bot')
  assert.equal(isAllowed(robots, '/anything'), true)
})

test('robots parsing tolerates empty, missing, and HTML payloads', () => {
  const empty = parseRobots('', 'Bot')
  assert.equal(empty.rules.length, 0)
  assert.equal(isAllowed(empty, '/anything'), true)

  const missing = parseRobots(undefined, 'Bot')
  assert.equal(missing.rules.length, 0)
  assert.equal(isAllowed(missing, '/anything'), true)

  const htmlError = parseRobots(
    '<!DOCTYPE html><html><head><title>404 Not Found</title></head><body><h1>Not Found</h1></body></html>',
    'Bot'
  )
  assert.equal(isAllowed(htmlError, '/anything'), false)

  const htmlNoDoctype = parseRobots('<html><head><meta charset="utf-8"></head><body>maintenance</body></html>', 'Bot')
  assert.equal(isAllowed(htmlNoDoctype, '/anything'), false)
})

const product = (extra = {}) => ({
  '@context': 'https://schema.org',
  '@type': 'Product',
  name: 'Nike Air Max 90 Triple White',
  ...extra
})

const page = (...blocks) =>
  `<html><head>${blocks.map((b) => `<script type="application/ld+json">${JSON.stringify(b)}</script>`).join('')}</head></html>`

test('json-ld product with variants becomes sized offers', () => {
  const html = page({
    '@context': 'https://schema.org',
    '@type': 'ProductGroup',
    name: 'Nike Air Max 90 Triple White',
    hasVariant: [
      { '@type': 'Product', size: '10', offers: { '@type': 'Offer', price: '119.99', priceCurrency: 'USD', availability: 'https://schema.org/InStock', itemCondition: 'https://schema.org/NewCondition', url: 'https://shop.test/am90-10' } },
      { '@type': 'Product', size: '11', offers: { '@type': 'Offer', price: '119.99', priceCurrency: 'USD', availability: 'https://schema.org/OutOfStock', itemCondition: 'https://schema.org/NewCondition' } },
      { '@type': 'Product', size: '9', offers: { '@type': 'Offer', price: '99.00', priceCurrency: 'USD', availability: 'https://schema.org/InStock', itemCondition: 'https://schema.org/UsedCondition' } }
    ]
  })
  const offers = extractOffers(html, 'https://shop.test/am90', '2026-11-23')
  assert.equal(offers.length, 2)
  assert.deepEqual(offers.map((o) => [o.size, o.price, o.condition]), [[10, 11999, 'new'], [9, 9900, 'used']])
  assert.equal(offers[0].url, 'https://shop.test/am90-10')
  assert.equal(offers[1].url, 'https://shop.test/am90')
})

test('json-ld in a graph, with bad json and non usd offers ignored', () => {
  const good = { '@graph': [product({ size: '10', offers: { price: 120, priceCurrency: 'USD', itemCondition: 'NewCondition' } })] }
  const eur = product({ size: '10', offers: { price: 120, priceCurrency: 'EUR', itemCondition: 'NewCondition' } })
  const html = page(good, eur) + '<script type="application/ld+json">{oops</script>'
  const offers = extractOffers(html, 'https://shop.test/x', '2026-11-23')
  assert.equal(offers.length, 1)
  assert.equal(offers[0].price, 12000)
})

test('json-ld finds products through nested graph and list containers', () => {
  const nested = {
    '@graph': [{
      '@type': 'CollectionPage',
      mainEntity: {
        '@graph': [{
          '@type': 'ItemList',
          'https://schema.org/itemListElement': [
            { '@type': 'ListItem', item: product({
              size: '10',
              offers: { price: 108, priceCurrency: 'USD', itemCondition: 'NewCondition' },
              url: 'https://shop.test/nested'
            }) },
            { '@type': 'ListItem', item: product({
              size: '11',
              offers: { price: 90, priceCurrency: 'EUR', itemCondition: 'NewCondition' }
            }) }
          ]
        }]
      }
    }],
    '@included': [{
      '@type': 'ProductGroup',
      name: 'Nike Air Max 90 Triple White',
      itemCondition: 'UsedCondition',
      hasVariant: [product({
        size: '9',
        offers: { price: 85, priceCurrency: 'USD' }
      })]
    }]
  }

  const offers = extractOffers(page(nested), 'https://shop.test/collection', '2026-11-23')
  assert.deepEqual(offers.map(({ size, price, condition, url }) => [size, price, condition, url]), [
    [10, 10800, 'new', 'https://shop.test/nested'],
    [9, 8500, 'used', 'https://shop.test/collection']
  ])
})

test('offers without a size or condition are skipped, never guessed', () => {
  const noSize = product({ offers: { price: 120, priceCurrency: 'USD', itemCondition: 'NewCondition' } })
  const noCond = product({ size: '10', offers: { price: 120, priceCurrency: 'USD' } })
  const aggregate = product({ size: '10', offers: { '@type': 'AggregateOffer', lowPrice: 90, priceCurrency: 'USD' } })
  assert.equal(extractOffers(page(noSize, noCond, aggregate), 'https://shop.test/x', '2026-11-23').length, 0)
})

test('aggregate offers with nested offers expand into individual listings', () => {
  const block = product({
    size: '10',
    offers: {
      '@type': 'AggregateOffer',
      lowPrice: '89.00',
      highPrice: '110.00',
      priceCurrency: 'USD',
      availability: 'https://schema.org/InStock',
      itemCondition: 'https://schema.org/NewCondition',
      offerCount: 4,
      offers: [
        { '@type': 'Offer', price: '89.00', priceCurrency: 'USD', availability: 'https://schema.org/InStock', itemCondition: 'https://schema.org/NewCondition', url: 'https://shop.test/samba-9' },
        { '@type': 'Offer', price: '110.00', priceCurrency: 'USD', availability: 'https://schema.org/InStock', itemCondition: 'https://schema.org/NewCondition' }
      ]
    }
  })
  const offers = extractOffers(page(block), 'https://shop.test/samba', '2026-11-23')
  assert.equal(offers.length, 2)
  assert.deepEqual(offers.map((o) => [o.price, o.url]), [
    [8900, 'https://shop.test/samba-9'],
    [11000, 'https://shop.test/samba']
  ])
})

test('aggregate offers without nested offers use their own price points', () => {
  const block = product({
    size: '11',
    offers: {
      '@type': 'AggregateOffer',
      lowPrice: '65.00',
      highPrice: '75.00',
      priceCurrency: 'USD',
      availability: 'https://schema.org/InStock',
      itemCondition: 'https://schema.org/NewCondition'
    }
  })
  const offers = extractOffers(page(block), 'https://shop.test/puma', '2026-11-23')
  assert.equal(offers.length, 1)
  assert.equal(offers[0].price, 6500)
  assert.equal(offers[0].size, 11)
  assert.equal(offers[0].condition, 'new')
  assert.equal(offers[0].url, 'https://shop.test/puma')
})

let server
let origin
const hits = []
let robotsStatus = 200
let robotsBody = null
let robotsContentType = null

const goodPage = page({
  '@context': 'https://schema.org',
  '@type': 'Product',
  name: 'Hoka Clifton 9 Running Shoe',
  offers: [
    { '@type': 'Offer', price: '139.00', priceCurrency: 'USD', availability: 'InStock', itemCondition: 'NewCondition', url: 'http://placeholder' }
  ],
  size: '9'
})

before(async () => {
  server = createServer((req, res) => {
    hits.push(req.url)
    if (req.url === '/robots.txt') {
      res.writeHead(robotsStatus, robotsContentType ? { 'Content-Type': robotsContentType } : undefined)
      return res.end(robotsBody ?? 'User-agent: *\nDisallow: /secret\n')
    }
    if (req.url === '/secret') return res.end('nope')
    if (req.url === '/redirect') {
      res.writeHead(302, { Location: 'http://example.org/x' })
      return res.end()
    }
    if (req.url === '/big') return res.end('x'.repeat(2000))
    if (req.url.startsWith('/shoe')) {
      res.writeHead(200, { 'Content-Type': 'text/html' })
      return res.end(goodPage.replace('http://placeholder', `${origin}${req.url}`))
    }
    res.writeHead(404)
    res.end()
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  origin = `http://127.0.0.1:${server.address().port}`
})

after(() => new Promise((resolve) => server.close(resolve)))

const fast = (extra = {}) => createFetcher({ allowLocal: true, delayMs: 0, ...extra })

test('fetcher refuses private hosts and plain http by default', async () => {
  const f = createFetcher({ delayMs: 0 })
  await assert.rejects(f.get('http://example.com/x'), BlockedError)
  await assert.rejects(f.get('https://localhost/x'), BlockedError)
  await assert.rejects(f.get('https://192.168.1.5/x'), BlockedError)
  await assert.rejects(f.get('ftp://example.com/x'), BlockedError)
})

test('fetcher obeys robots.txt and fetches allowed pages', async () => {
  const f = fast()
  await assert.rejects(f.get(`${origin}/secret`), /robots/)
  assert.ok(!hits.includes('/secret'))
  assert.match(await f.get(`${origin}/shoe-1`), /Clifton/)
})

test('fetcher blocks redirects to another host', async () => {
  await assert.rejects(fast().get(`${origin}/redirect`), /another host/)
})

test('fetcher caps response size', async () => {
  await assert.rejects(fast({ maxBytes: 500 }).get(`${origin}/big`), /too large/)
})

test('fetcher treats a failing robots.txt as a no', async () => {
  robotsStatus = 500
  try {
    await assert.rejects(fast().get(`${origin}/shoe-1`), /robots/)
  } finally {
    robotsStatus = 200
  }
})

test('fetcher treats an HTML error page served as robots.txt as a no', async () => {
  robotsBody = '<!DOCTYPE html><html><head><title>Blocked</title></head><body>request blocked</body></html>'
  robotsContentType = 'text/html; charset=utf-8'
  try {
    await assert.rejects(fast().get(`${origin}/shoe-1`), /robots/)
  } finally {
    robotsBody = null
    robotsContentType = null
  }
})

test('fetcher spaces out requests to the same host', async () => {
  const waits = []
  let clock = 1000
  const f = createFetcher({
    allowLocal: true,
    delayMs: 500,
    now: () => clock,
    sleep: async (ms) => {
      waits.push(ms)
      clock += ms
    }
  })
  await f.get(`${origin}/shoe-1`)
  await f.get(`${origin}/shoe-2`)
  assert.ok(waits.length >= 2)
  assert.ok(waits.every((ms) => ms > 0 && ms <= 500))
})

const catalog = loadCatalog()
const deps = (extra = {}) => ({ pages: fast(), feeds: fast({ respectRobots: false }), baseDir: '.', today: '2026-11-23', ...extra })

test('a json-ld source produces listings and reports bad pages', async () => {
  const source = { id: 'jl', retailer: 'stride-market', type: 'jsonld', urls: [`${origin}/shoe-a`, `${origin}/missing`, `${origin}/secret`] }
  const { report, listings } = await runSource(source, catalog, deps({ force: true }))
  assert.equal(report.status, 'ok')
  assert.equal(listings.length, 1)
  assert.equal(listings[0].model, 'hoka-clifton-9')
  assert.deepEqual(listings[0].sizes, { 9: 13900 })
  assert.equal(report.errors.length, 2)
})

test('runAll replaces only that retailer and keeps the catalog valid', async () => {
  const source = { id: 'jl', retailer: 'stride-market', type: 'jsonld', urls: [`${origin}/shoe-a`] }
  const strideBefore = catalog.listings.filter((l) => l.retailer === 'stride-market').length
  const result = await runAll([source], catalog, deps({ force: true }))
  assert.equal(result.reports[0].status, 'ok')
  const others = catalog.listings.length - strideBefore
  assert.equal(result.catalog.listings.length, others + 1)
})

test('a scrape that would wipe most of a retailer is refused', async () => {
  const source = { id: 'jl', retailer: 'stride-market', type: 'jsonld', urls: [`${origin}/shoe-a`] }
  const result = await runAll([source], catalog, deps())
  assert.equal(result.reports[0].status, 'failed')
  assert.match(result.reports[0].errors.at(-1).error, /keeping existing data/)
  assert.equal(result.catalog.listings.length, catalog.listings.length)
})

test('a failing source leaves data untouched', async () => {
  const source = { id: 'bad', retailer: 'stride-market', type: 'jsonld', urls: [`${origin}/missing`] }
  const result = await runAll([source], catalog, deps())
  assert.equal(result.reports[0].status, 'failed')
  assert.equal(result.catalog.listings.length, catalog.listings.length)
})

test('unknown retailer and unknown type fail cleanly', async () => {
  const a = await runSource({ id: 'a', retailer: 'nope', type: 'jsonld', urls: [] }, catalog, deps())
  assert.equal(a.report.status, 'failed')
  assert.equal(a.listings, null)
  const b = await runSource({ id: 'b', retailer: 'stride-market', type: 'weird' }, catalog, deps())
  assert.equal(b.report.status, 'failed')
  assert.equal(b.listings, null)
})

test('disabled sources are skipped', async () => {
  const source = { id: 'off', enabled: false, retailer: 'stride-market', type: 'jsonld', urls: [`${origin}/shoe-a`] }
  const result = await runAll([source], catalog, deps())
  assert.equal(result.reports.length, 0)
})

test('sources file must have unique ids', () => {
  assert.throws(() => loadSources(new URL('./fixtures/dupe-sources.json', import.meta.url).pathname), /unique id/)
})

import { isPrivateAddress } from '../src/worker/fetcher.js'

test('private and reserved addresses are recognized', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.1', '192.168.0.9', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', 'fd12::1', 'fe80::1', '::ffff:127.0.0.1', '[::1]']) {
    assert.equal(isPrivateAddress(ip), true, ip)
  }
  for (const ip of ['8.8.8.8', '172.32.0.1', '93.184.216.34', '2606:4700::1111']) {
    assert.equal(isPrivateAddress(ip), false, ip)
  }
})

test('a hostname that resolves to a private address is blocked', async () => {
  const f = createFetcher({ delayMs: 0, lookup: async () => [{ address: '10.0.0.5', family: 4 }] })
  await assert.rejects(f.get('https://shoes.example.com/x'), /private address/)
  const mixed = createFetcher({ delayMs: 0, lookup: async () => [{ address: '93.184.216.34', family: 4 }, { address: '127.0.0.1', family: 4 }] })
  await assert.rejects(mixed.get('https://shoes.example.com/x'), /private address/)
})

test('a hostname that does not resolve is blocked', async () => {
  const f = createFetcher({ delayMs: 0, lookup: async () => { throw new Error('ENOTFOUND') } })
  await assert.rejects(f.get('https://nope.example.com/x'), /did not resolve/)
})

test('json-ld offer inherits currency from the product when the offer omits it', () => {
  const usd = product({
    size: '10',
    priceCurrency: 'USD',
    offers: { price: '119.99', availability: 'https://schema.org/InStock', itemCondition: 'https://schema.org/NewCondition', url: 'https://shop.test/am90-10' }
  })
  const eur = product({
    size: '10',
    priceCurrency: 'EUR',
    offers: { price: '119.99', availability: 'https://schema.org/InStock', itemCondition: 'https://schema.org/NewCondition', url: 'https://shop.test/am90-10' }
  })
  assert.equal(extractOffers(page(usd), 'https://shop.test/am90', '2026-11-23').length, 1)
  assert.equal(extractOffers(page(eur), 'https://shop.test/am90', '2026-11-23').length, 0)
})

test('robots parsing treats a blank robots.txt as allowing pages', () => {
  const robots = parseRobots('   \n\n', 'Bot')
  assert.equal(isAllowed(robots, '/shoes'), true)
})

test('aggregate offer without nested offers keeps the low price', () => {
  const block = product({
    size: '10',
    offers: { '@type': 'AggregateOffer', lowPrice: '90.00', highPrice: '140.00', priceCurrency: 'USD', availability: 'https://schema.org/InStock', itemCondition: 'https://schema.org/NewCondition', url: 'https://shop.test/range' }
  })
  const offers = extractOffers(page(block), 'https://shop.test/range', '2026-11-23')
  assert.equal(offers.length, 1)
  assert.equal(offers[0].price, 9000)
})

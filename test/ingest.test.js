import test from 'node:test'
import assert from 'node:assert/strict'
import { parseCsv } from '../src/ingest/csv.js'
import { offersFromRows, buildListings, mergeListings } from '../src/ingest/pipeline.js'
import { buildCatalog, loadCatalog } from '../src/catalog.js'

const catalog = loadCatalog()
const config = {
  retailer: 'stride-market',
  columns: { title: 'name', size: 'size', price: 'price', condition: 'cond', url: 'link', updated: 'date' },
  defaults: { condition: 'new' }
}

const csv = [
  'name,size,price,cond,link,date',
  '"Nike Air Max 90 ""Triple White""",10,$119.99,New,https://shop.test/am90?s=10,2026-11-20',
  'Nike Air Max 90 Triple White,10.5,$124.99,New,https://shop.test/am90?s=10.5,2026-11-21',
  'Nike Air Max 90 Triple White,10.5,$109.99,New,https://shop.test/am90?s=10.5b,2026-11-19',
  'Nike Air Max 90 Triple White,9,$99.00,Pre-owned,https://shop.test/am90u,2026-11-18',
  'Nike Air Max 90 Triple White,XL,$99.00,New,https://shop.test/x,2026-11-18',
  'Nike Air Max 90 Triple White,9,free,New,https://shop.test/x,2026-11-18',
  'Nike Air Max 90 Triple White,9,$99,New,javascript:alert(1),2026-11-18',
  'Nike Air Max 90 Triple White,9,$99,mystery,https://shop.test/x,2026-11-18',
  'Nike Mystery Shoe,9,$99,New,https://shop.test/m,2026-11-18'
].join('\r\n')

test('csv handles quotes, crlf and bom', () => {
  const rows = parseCsv('﻿a,b\r\n"x, y","say ""hi"""\r\n\r\n1,2')
  assert.deepEqual(rows, [{ a: 'x, y', b: 'say "hi"' }, { a: '1', b: '2' }])
})

test('csv handles multi line quoted fields and short rows', () => {
  assert.deepEqual(parseCsv('a,b\n"one\ntwo",x\nlast'), [{ a: 'one\ntwo', b: 'x' }, { a: 'last', b: '' }])
})

test('csv rejects an unterminated quote', () => {
  assert.throws(() => parseCsv('a,b\n"oops,1'), /unterminated/)
})

test('rows become offers and bad rows are reported', () => {
  const { offers, rejected } = offersFromRows(parseCsv(csv), config, '2026-11-23')
  assert.equal(offers.length, 5)
  assert.deepEqual(rejected.map((r) => r.reason), ['bad size', 'bad price', 'bad url', 'unknown condition'])
})

test('offers group into listings with the lowest price per size', () => {
  const { offers } = offersFromRows(parseCsv(csv), config, '2026-11-23')
  const { listings, rejected } = buildListings(offers, catalog.models, 'stride-market')
  assert.equal(listings.length, 2)
  assert.deepEqual(rejected.map((r) => r.reason), ['no model match'])

  const fresh = listings.find((l) => l.condition === 'new')
  assert.deepEqual(fresh.sizes, { 10: 11999, 10.5: 10999 })
  assert.equal(fresh.url, 'https://shop.test/am90?s=10.5b')
  assert.equal(fresh.updated, '2026-11-21')

  const used = listings.find((l) => l.condition === 'used')
  assert.equal(used.grade, 'good')
  assert.deepEqual(used.sizes, { 9: 9900 })
})

test('unmatched titles are reported, not guessed', () => {
  const offers = [{ title: 'Nike Mystery Shoe', size: 9, price: 9900, condition: 'new', grade: null, url: 'https://x.test', updated: '2026-11-20' }]
  const { listings, rejected } = buildListings(offers, catalog.models, 'stride-market')
  assert.equal(listings.length, 0)
  assert.equal(rejected[0].reason, 'no model match')
})

test('listing ids are stable between runs', () => {
  const { offers } = offersFromRows(parseCsv(csv), config, '2026-11-23')
  const a = buildListings(offers, catalog.models, 'stride-market').listings.map((l) => l.id)
  const b = buildListings(offers, catalog.models, 'stride-market').listings.map((l) => l.id)
  assert.deepEqual(a, b)
  assert.equal(new Set(a).size, a.length)
})

test('merging replaces only that retailer and still validates', () => {
  const { offers } = offersFromRows(parseCsv(csv), config, '2026-11-23')
  const { listings } = buildListings(offers, catalog.models, 'stride-market')
  const merged = mergeListings(catalog.listings, listings, 'stride-market')
  const others = catalog.listings.filter((l) => l.retailer !== 'stride-market')
  assert.equal(merged.length, others.length + listings.length)
  assert.ok(merged.filter((l) => l.retailer === 'stride-market').every((l) => l.url.startsWith('https://shop.test')))
  assert.doesNotThrow(() => buildCatalog({ models: catalog.models, retailers: catalog.retailers, listings: merged }))
})

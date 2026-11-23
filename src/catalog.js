import { readFileSync } from 'node:fs'

export const CATEGORIES = ['running', 'lifestyle', 'basketball', 'training', 'skate']
export const CONDITIONS = ['new', 'used']

const dataDir = new URL('../data/', import.meta.url)

function readJson(name, dir) {
  return JSON.parse(readFileSync(new URL(name, dir), 'utf8'))
}

function fail(message) {
  throw new Error(`catalog: ${message}`)
}

const isCents = (n) => Number.isInteger(n) && n >= 0
const isSize = (n) => Number.isFinite(n) && n >= 1 && n <= 20 && n * 2 === Math.floor(n * 2)

function isHttpUrl(value) {
  try {
    const { protocol } = new URL(value)
    return protocol === 'http:' || protocol === 'https:'
  } catch {
    return false
  }
}

function uniqueIds(rows, label) {
  const seen = new Set()
  for (const row of rows) {
    if (typeof row.id !== 'string' || !row.id) fail(`${label} without an id`)
    if (seen.has(row.id)) fail(`duplicate ${label} id ${row.id}`)
    seen.add(row.id)
  }
  return seen
}

export function buildCatalog({ models, retailers, listings }) {
  const modelIds = uniqueIds(models, 'model')
  const retailerIds = uniqueIds(retailers, 'retailer')
  uniqueIds(listings, 'listing')

  for (const m of models) {
    if (!m.brand || !m.name) fail(`model ${m.id} needs a brand and name`)
    if (!CATEGORIES.includes(m.category)) fail(`model ${m.id} has bad category ${m.category}`)
    if (!isCents(m.retail) || m.retail === 0) fail(`model ${m.id} has bad retail price`)
  }

  for (const r of retailers) {
    if (!r.name) fail(`retailer ${r.id} needs a name`)
    if (!isHttpUrl(r.url)) fail(`retailer ${r.id} has bad url`)
    if (!Array.isArray(r.conditions) || !r.conditions.length || !r.conditions.every((c) => CONDITIONS.includes(c))) {
      fail(`retailer ${r.id} has bad conditions`)
    }
    if (!isCents(r.shipping) || !isCents(r.freeOver)) fail(`retailer ${r.id} has bad shipping`)
  }

  const retailerById = new Map(retailers.map((r) => [r.id, r]))

  for (const l of listings) {
    if (!modelIds.has(l.model)) fail(`listing ${l.id} points at unknown model ${l.model}`)
    if (!retailerIds.has(l.retailer)) fail(`listing ${l.id} points at unknown retailer ${l.retailer}`)
    if (!retailerById.get(l.retailer).conditions.includes(l.condition)) {
      fail(`listing ${l.id} has condition ${l.condition} its retailer does not sell`)
    }
    if (l.condition === 'used' && !l.grade) fail(`used listing ${l.id} needs a grade`)
    if (!isHttpUrl(l.url)) fail(`listing ${l.id} has bad url`)
    const entries = Object.entries(l.sizes || {})
    if (!entries.length) fail(`listing ${l.id} has no sizes`)
    for (const [size, price] of entries) {
      if (!isSize(Number(size))) fail(`listing ${l.id} has bad size ${size}`)
      if (!isCents(price) || price === 0) fail(`listing ${l.id} has bad price for size ${size}`)
    }
  }

  return {
    models,
    retailers,
    listings,
    modelById: new Map(models.map((m) => [m.id, m])),
    retailerById
  }
}

export function loadCatalog(dir = dataDir) {
  return buildCatalog({
    models: readJson('models.json', dir),
    retailers: readJson('retailers.json', dir),
    listings: readJson('listings.json', dir)
  })
}

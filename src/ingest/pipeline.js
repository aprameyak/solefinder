import { matchModel, parseCondition, parsePrice, parseSize } from './normalize.js'

const isHttpUrl = (value) => {
  try {
    const { protocol } = new URL(value)
    return protocol === 'http:' || protocol === 'https:'
  } catch {
    return false
  }
}

const isDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value))

export function offersFromRows(rows, config, today) {
  const cols = config.columns
  const defaults = config.defaults || {}
  const offers = []
  const rejected = []

  for (const row of rows) {
    const title = row[cols.title] || ''
    const reject = (reason) => rejected.push({ reason, title: title || '(no title)' })

    const price = parsePrice(row[cols.price])
    if (price === null) {
      reject('bad price')
      continue
    }

    const size = parseSize(row[cols.size])
    if (size === null) {
      reject('bad size')
      continue
    }

    const rawCondition = cols.condition ? row[cols.condition] : ''
    const cond = parseCondition(rawCondition || defaults.condition)
    if (!cond) {
      reject('unknown condition')
      continue
    }

    const url = row[cols.url] || ''
    if (!isHttpUrl(url)) {
      reject('bad url')
      continue
    }

    const stamp = cols.updated ? (row[cols.updated] || '').slice(0, 10) : ''
    offers.push({ title, size, price, ...cond, url, updated: isDate(stamp) ? stamp : today })
  }

  return { offers, rejected }
}

const slug = (text) => text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

export function buildListings(offers, models, retailerId) {
  const groups = new Map()
  const rejected = []

  for (const offer of offers) {
    const model = matchModel(offer.title, models)
    if (!model) {
      rejected.push({ reason: 'no model match', title: offer.title })
      continue
    }
    const key = `${model.id}|${offer.condition}|${offer.grade || ''}`
    if (!groups.has(key)) groups.set(key, { model, offer, entries: [] })
    groups.get(key).entries.push(offer)
  }

  const listings = []
  for (const { model, offer, entries } of groups.values()) {
    const sizes = {}
    let cheapest = entries[0]
    let updated = entries[0].updated
    for (const e of entries) {
      const key = String(e.size)
      if (sizes[key] === undefined || e.price < sizes[key]) sizes[key] = e.price
      if (e.price < cheapest.price) cheapest = e
      if (e.updated > updated) updated = e.updated
    }
    const listing = {
      id: slug(`${retailerId}-${model.id}-${offer.condition}-${offer.grade || ''}`),
      model: model.id,
      retailer: retailerId,
      condition: offer.condition
    }
    if (offer.grade) listing.grade = offer.grade
    listing.url = cheapest.url
    listing.sizes = sizes
    listing.updated = updated
    listings.push(listing)
  }

  listings.sort((a, b) => a.id.localeCompare(b.id))
  return { listings, rejected }
}

export function mergeListings(existing, incoming, retailerId) {
  return [...existing.filter((l) => l.retailer !== retailerId), ...incoming]
}

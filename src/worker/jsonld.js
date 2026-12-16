import { parsePrice, parseSize } from '../ingest/normalize.js'

const scriptRe = /<script\b[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi

const asArray = (value) => (Array.isArray(value) ? value : value === undefined || value === null ? [] : [value])

function typeOf(node) {
  return asArray(node?.['@type']).map((t) => String(t).replace(/^.*[/#]/, ''))
}

const nodeContainers = new Set(['@graph', '@included', 'mainEntity', 'itemListElement', 'item'])

function* flatten(root) {
  const pending = [root]
  while (pending.length) {
    const node = pending.pop()
    if (Array.isArray(node)) {
      for (let i = node.length - 1; i >= 0; i--) pending.push(node[i])
    } else if (node && typeof node === 'object') {
      yield node
      // Variants and offers are handled by extractOffers with their product context.
      const entries = Object.entries(node)
      for (let i = entries.length - 1; i >= 0; i--) {
        const [key, child] = entries[i]
        const property = key.replace(/^https?:\/\/schema\.org[/#]/, '')
        if (nodeContainers.has(property)) pending.push(child)
      }
    }
  }
}

const tail = (value) => String(value ?? '').replace(/^.*[/#]/, '')

function conditionOf(value) {
  const text = tail(value)
  if (text === 'NewCondition') return { condition: 'new', grade: null }
  if (text === 'UsedCondition') return { condition: 'used', grade: 'good' }
  if (text === 'RefurbishedCondition') return { condition: 'used', grade: 'like new' }
  return null
}

function sizeOf(node) {
  const raw = node.size && typeof node.size === 'object' ? node.size.name || node.size.value : node.size
  return parseSize(raw)
}

function currencyOf(offer, fallback) {
  const raw = offer.priceCurrency || offer.priceSpecification?.priceCurrency || fallback || ''
  return String(raw).toUpperCase()
}

function offersOf(node, title, url, updated, inherited) {
  const found = []
  const parentCurrency = node.priceCurrency || inherited.currency || ''
  for (const offer of asArray(node.offers)) {
    if (typeof offer !== 'object' || !offer) continue
    if (typeOf(offer).includes('AggregateOffer')) {
      // Prefer the individual offers nested inside the aggregate.
      const nested = asArray(offer.offers)
      if (nested.length) {
        for (const sub of nested) {
          if (typeof sub !== 'object' || !sub) continue
          const subCurrency = currencyOf(sub, offer.priceCurrency || parentCurrency)
          if (subCurrency && subCurrency !== 'USD') continue
          if (sub.availability && tail(sub.availability) !== 'InStock') continue
          const price = parsePrice(sub.price ?? sub.priceSpecification?.price)
          const size = sizeOf(node) ?? sizeOf(sub) ?? inherited.size
          const cond = conditionOf(sub.itemCondition) || conditionOf(offer.itemCondition) || conditionOf(node.itemCondition) || inherited.cond
          if (price === null || size === null || !cond) continue
          found.push({ title, size, price, ...cond, url: sub.url || offer.url || node.url || url, updated })
        }
        continue
      }
      // No nested offers: fall back to the aggregate's own price points.
      const aggCurrency = currencyOf(offer, parentCurrency)
      if (aggCurrency && aggCurrency !== 'USD') continue
      if (offer.availability && tail(offer.availability) !== 'InStock') continue
      const price = parsePrice(offer.lowPrice ?? offer.price ?? offer.highPrice)
      const size = sizeOf(node) ?? inherited.size
      const cond = conditionOf(offer.itemCondition) || conditionOf(node.itemCondition) || inherited.cond
      if (price === null || size === null || !cond) continue
      found.push({ title, size, price, ...cond, url: offer.url || node.url || url, updated })
      continue
    }
    const offerCurrency = currencyOf(offer, parentCurrency)
    if (offerCurrency && offerCurrency !== 'USD') continue
    if (offer.availability && tail(offer.availability) !== 'InStock') continue
    const price = parsePrice(offer.price ?? offer.priceSpecification?.price)
    const size = sizeOf(node) ?? sizeOf(offer) ?? inherited.size
    const cond = conditionOf(offer.itemCondition) || conditionOf(node.itemCondition) || inherited.cond
    if (price === null || size === null || !cond) continue
    found.push({ title, size, price, ...cond, url: offer.url || node.url || url, updated })
  }
  return found
}

export function extractOffers(html, pageUrl, today) {
  const offers = []
  for (const match of html.matchAll(scriptRe)) {
    let data
    try {
      data = JSON.parse(match[1])
    } catch {
      continue
    }
    for (const node of flatten(data)) {
      const types = typeOf(node)
      if (!types.includes('Product') && !types.includes('ProductGroup')) continue
      const title = String(node.name || '')
      if (!title) continue

      const inherited = {
        size: sizeOf(node),
        cond: conditionOf(node.itemCondition),
        currency: node.priceCurrency || ''
      }
      offers.push(...offersOf(node, title, pageUrl, today, inherited))
      for (const variant of asArray(node.hasVariant)) {
        if (variant && typeof variant === 'object') {
          offers.push(...offersOf(variant, String(variant.name || title), pageUrl, today, inherited))
        }
      }
    }
  }

  return offers.filter((o) => {
    try {
      return ['http:', 'https:'].includes(new URL(o.url).protocol)
    } catch {
      return false
    }
  })
}

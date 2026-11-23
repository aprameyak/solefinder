import { parsePrice, parseSize } from '../ingest/normalize.js'

const scriptRe = /<script\b[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi

const asArray = (value) => (Array.isArray(value) ? value : value === undefined || value === null ? [] : [value])

function typeOf(node) {
  return asArray(node?.['@type']).map((t) => String(t).replace(/^.*[/#]/, ''))
}

function flatten(node, out = []) {
  if (Array.isArray(node)) {
    for (const item of node) flatten(item, out)
  } else if (node && typeof node === 'object') {
    out.push(node)
    if (node['@graph']) flatten(node['@graph'], out)
  }
  return out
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

function offersOf(node, title, url, updated, inherited) {
  const found = []
  for (const offer of asArray(node.offers)) {
    if (typeof offer !== 'object' || !offer) continue
    if (typeOf(offer).includes('AggregateOffer')) continue
    if (offer.priceCurrency && String(offer.priceCurrency).toUpperCase() !== 'USD') continue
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
        cond: conditionOf(node.itemCondition)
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

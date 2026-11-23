function shippingFor(retailer, price) {
  if (retailer.freeOver > 0 && price >= retailer.freeOver) return 0
  return retailer.shipping
}

function matchesModel(model, filters) {
  if (filters.models.length && !filters.models.includes(model.id)) return false
  if (filters.brands.length && !filters.brands.includes(model.brand.toLowerCase())) return false
  if (filters.categories.length && !filters.categories.includes(model.category)) return false
  if (filters.q) {
    const haystack = `${model.brand} ${model.name}`.toLowerCase()
    if (!filters.q.split(/\s+/).every((word) => haystack.includes(word))) return false
  }
  return true
}

function matchingSizes(listing, filters) {
  const out = []
  for (const [key, price] of Object.entries(listing.sizes)) {
    const size = Number(key)
    if (filters.sizes.length && !filters.sizes.includes(size)) continue
    if (filters.minPrice !== null && price < filters.minPrice) continue
    if (filters.maxPrice !== null && price > filters.maxPrice) continue
    out.push({ size, price })
  }
  return out.sort((a, b) => a.size - b.size)
}

function buildOffer(listing, retailer, sizes) {
  const lowest = sizes.reduce((a, b) => (b.price < a.price ? b : a))
  const shipping = shippingFor(retailer, lowest.price)
  return {
    id: listing.id,
    retailer: { id: retailer.id, name: retailer.name },
    condition: listing.condition,
    grade: listing.grade || null,
    url: listing.url,
    updated: listing.updated || null,
    sizes,
    price: lowest.price,
    shipping,
    total: lowest.price + shipping
  }
}

function discount(retail, price) {
  const pct = Math.round(((retail - price) / retail) * 100)
  return pct > 0 ? pct : 0
}

const sorters = {
  price: (a, b) => a.best.total - b.best.total || a.model.name.localeCompare(b.model.name),
  discount: (a, b) => b.discount - a.discount || a.best.total - b.best.total,
  name: (a, b) => `${a.model.brand} ${a.model.name}`.localeCompare(`${b.model.brand} ${b.model.name}`)
}

export function search(catalog, filters) {
  const groups = new Map()

  for (const listing of catalog.listings) {
    if (filters.condition !== 'any' && listing.condition !== filters.condition) continue
    if (filters.retailers.length && !filters.retailers.includes(listing.retailer)) continue

    const model = catalog.modelById.get(listing.model)
    if (!matchesModel(model, filters)) continue

    const sizes = matchingSizes(listing, filters)
    if (!sizes.length) continue

    const retailer = catalog.retailerById.get(listing.retailer)
    const offer = buildOffer(listing, retailer, sizes)
    if (!groups.has(model.id)) groups.set(model.id, { model, offers: [] })
    groups.get(model.id).offers.push(offer)
  }

  const results = []
  for (const group of groups.values()) {
    group.offers.sort((a, b) => a.total - b.total || a.retailer.name.localeCompare(b.retailer.name))
    const best = group.offers[0]
    results.push({
      model: group.model,
      best,
      discount: discount(group.model.retail, best.price),
      offerCount: group.offers.length,
      offers: group.offers
    })
  }

  results.sort(sorters[filters.sort])

  return {
    total: results.length,
    offerTotal: results.reduce((sum, r) => sum + r.offerCount, 0),
    results: results.map(({ model, best, discount, offerCount, offers }) => ({
      model,
      bestTotal: best.total,
      bestOfferId: best.id,
      discount,
      offerCount,
      offers
    }))
  }
}

export function facets(catalog) {
  const sizes = new Set()
  for (const l of catalog.listings) for (const key of Object.keys(l.sizes)) sizes.add(Number(key))
  const brands = [...new Set(catalog.models.map((m) => m.brand))].sort()
  const categories = [...new Set(catalog.models.map((m) => m.category))].sort()
  return {
    brands,
    categories,
    sizes: [...sizes].sort((a, b) => a - b),
    models: catalog.models
      .map((m) => ({ id: m.id, brand: m.brand, name: m.name, category: m.category }))
      .sort((a, b) => `${a.brand} ${a.name}`.localeCompare(`${b.brand} ${b.name}`)),
    retailers: catalog.retailers
      .map((r) => ({ id: r.id, name: r.name, conditions: r.conditions }))
      .sort((a, b) => a.name.localeCompare(b.name))
  }
}

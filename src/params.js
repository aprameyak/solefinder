import { CATEGORIES } from './catalog.js'

export const SORTS = ['price', 'discount', 'name']

const MAX_LIST = 40
const MAX_TEXT = 100

export class ParamError extends Error {}

function list(params, key) {
  const out = []
  for (const raw of params.getAll(key)) {
    for (const part of raw.split(',')) {
      const value = part.trim()
      if (value) out.push(value)
    }
  }
  if (out.length > MAX_LIST) throw new ParamError(`too many values for ${key}`)
  return [...new Set(out)]
}

function dollarsToCents(params, key) {
  const raw = params.get(key)
  if (raw === null || raw.trim() === '') return null
  if (!/^\d{1,6}(\.\d{1,2})?$/.test(raw.trim())) throw new ParamError(`${key} must be a dollar amount`)
  return Math.round(Number(raw) * 100)
}

export function parseFilters(params) {
  const q = (params.get('q') || '').trim().toLowerCase()
  if (q.length > MAX_TEXT) throw new ParamError('q is too long')

  const sizes = list(params, 'size').map((s) => {
    const n = Number(s)
    if (!Number.isFinite(n) || n < 1 || n > 20 || n * 2 !== Math.floor(n * 2)) {
      throw new ParamError(`bad size ${s}`)
    }
    return n
  })

  const categories = list(params, 'category').map((c) => c.toLowerCase())
  for (const c of categories) {
    if (!CATEGORIES.includes(c)) throw new ParamError(`bad category ${c}`)
  }

  const condition = (params.get('condition') || 'any').toLowerCase()
  if (!['any', 'new', 'used'].includes(condition)) throw new ParamError(`bad condition ${condition}`)

  const sort = params.get('sort') || 'price'
  if (!SORTS.includes(sort)) throw new ParamError(`bad sort ${sort}`)

  const minPrice = dollarsToCents(params, 'minPrice')
  const maxPrice = dollarsToCents(params, 'maxPrice')
  if (minPrice !== null && maxPrice !== null && minPrice > maxPrice) {
    throw new ParamError('minPrice is above maxPrice')
  }

  return {
    q,
    sizes,
    categories,
    condition,
    sort,
    minPrice,
    maxPrice,
    models: list(params, 'model'),
    brands: list(params, 'brand').map((b) => b.toLowerCase()),
    retailers: list(params, 'retailer')
  }
}

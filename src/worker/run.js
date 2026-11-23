import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { buildCatalog } from '../catalog.js'
import { parseCsv } from '../ingest/csv.js'
import { offersFromRows, buildListings, mergeListings } from '../ingest/pipeline.js'
import { extractOffers } from './jsonld.js'

const MIN_KEEP = 0.5

async function collectOffers(source, deps) {
  if (source.type === 'jsonld') {
    const offers = []
    const errors = []
    for (const url of source.urls || []) {
      try {
        const html = await deps.pages.get(url)
        const found = extractOffers(html, url, deps.today)
        if (!found.length) errors.push({ url, error: 'no offers found on page' })
        offers.push(...found)
      } catch (err) {
        errors.push({ url, error: err.message })
      }
    }
    return { offers, rejected: [], errors }
  }

  if (source.type === 'csv') {
    const text = source.source.url
      ? await deps.feeds.get(source.source.url)
      : readFileSync(resolve(deps.baseDir, source.source.file), 'utf8')
    const rows = parseCsv(text, source.delimiter || ',')
    const { offers, rejected } = offersFromRows(rows, source, deps.today)
    return { offers, rejected, errors: [] }
  }

  throw new Error(`unknown source type ${source.type}`)
}

export async function runSource(source, catalog, deps) {
  const report = { id: source.id, retailer: source.retailer, status: 'ok', listings: 0, rejected: [], errors: [] }

  if (!catalog.retailerById.has(source.retailer)) {
    report.status = 'failed'
    report.errors.push({ error: `retailer ${source.retailer} is not in retailers.json` })
    return { report, listings: null }
  }

  let collected
  try {
    collected = await collectOffers(source, deps)
  } catch (err) {
    report.status = 'failed'
    report.errors.push({ error: err.message })
    return { report, listings: null }
  }

  const built = buildListings(collected.offers, catalog.models, source.retailer)
  report.rejected = [...collected.rejected, ...built.rejected]
  report.errors = collected.errors
  report.listings = built.listings.length

  if (!built.listings.length) {
    report.status = 'failed'
    report.errors.push({ error: 'no usable listings, keeping existing data' })
    return { report, listings: null }
  }

  const before = catalog.listings.filter((l) => l.retailer === source.retailer).length
  if (before > 0 && built.listings.length < before * MIN_KEEP && !deps.force) {
    report.status = 'failed'
    report.errors.push({ error: `would drop listings from ${before} to ${built.listings.length}, keeping existing data` })
    return { report, listings: null }
  }

  return { report, listings: built.listings }
}

export async function runAll(sources, catalog, deps) {
  let current = catalog
  const reports = []

  for (const source of sources) {
    if (source.enabled === false) continue
    const { report, listings } = await runSource(source, current, deps)
    reports.push(report)
    if (!listings) continue

    const merged = mergeListings(current.listings, listings, source.retailer)
    try {
      current = buildCatalog({ models: current.models, retailers: current.retailers, listings: merged })
    } catch (err) {
      report.status = 'failed'
      report.errors.push({ error: err.message })
    }
  }

  return { catalog: current, reports }
}

export function loadSources(path) {
  const parsed = JSON.parse(readFileSync(path, 'utf8'))
  const sources = Array.isArray(parsed) ? parsed : parsed.sources
  if (!Array.isArray(sources)) throw new Error('sources file needs a sources list')
  const seen = new Set()
  for (const s of sources) {
    if (!s.id || seen.has(s.id)) throw new Error(`source needs a unique id: ${s.id}`)
    seen.add(s.id)
  }
  return { sources, baseDir: dirname(resolve(path)) }
}

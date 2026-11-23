import { readFileSync, writeFileSync, renameSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { loadCatalog, buildCatalog } from '../src/catalog.js'
import { parseCsv } from '../src/ingest/csv.js'
import { offersFromRows, buildListings, mergeListings } from '../src/ingest/pipeline.js'

const MAX_BYTES = 50 * 1024 * 1024
const dataFile = new URL('../data/listings.json', import.meta.url)

const args = process.argv.slice(2)
const write = args.includes('--write')
const configPath = args.find((a) => !a.startsWith('--'))

if (!configPath) {
  console.error('usage: node scripts/ingest.js <feed-config.json> [--write]')
  process.exit(1)
}

async function readSource(source, baseDir) {
  if (source.file) return readFileSync(resolve(baseDir, source.file), 'utf8')
  if (source.url) {
    const url = new URL(source.url)
    if (url.protocol !== 'https:') throw new Error('feed url must be https')
    const res = await fetch(url, { signal: AbortSignal.timeout(30000), redirect: 'follow' })
    if (!res.ok) throw new Error(`feed request failed with ${res.status}`)
    const length = Number(res.headers.get('content-length') || 0)
    if (length > MAX_BYTES) throw new Error('feed is too large')
    const text = await res.text()
    if (text.length > MAX_BYTES) throw new Error('feed is too large')
    return text
  }
  throw new Error('feed config needs source.file or source.url')
}

const config = JSON.parse(readFileSync(configPath, 'utf8'))
const catalog = loadCatalog()
const retailer = catalog.retailerById.get(config.retailer)
if (!retailer) {
  console.error(`retailer ${config.retailer} is not in data/retailers.json, add it first`)
  process.exit(1)
}

const text = await readSource(config.source, dirname(resolve(configPath)))
const rows = parseCsv(text, config.delimiter || ',')
const today = new Date().toISOString().slice(0, 10)

const first = offersFromRows(rows, config, today)
const second = buildListings(first.offers, catalog.models, retailer.id)
const rejected = [...first.rejected, ...second.rejected]

const reasons = {}
for (const r of rejected) reasons[r.reason] = (reasons[r.reason] || 0) + 1

console.log(`rows read: ${rows.length}`)
console.log(`listings built: ${second.listings.length}`)
console.log(`rows rejected: ${rejected.length}`, reasons)
for (const r of rejected.slice(0, 10)) console.log(`  ${r.reason}: ${r.title}`)

if (!second.listings.length) {
  console.error('nothing usable in this feed, leaving data untouched')
  process.exit(1)
}

const merged = mergeListings(catalog.listings, second.listings, retailer.id)
buildCatalog({ models: catalog.models, retailers: catalog.retailers, listings: merged })

if (!write) {
  console.log('dry run, pass --write to save')
  process.exit(0)
}

const tmp = new URL('../data/listings.json.tmp', import.meta.url)
writeFileSync(tmp, JSON.stringify(merged, null, 2) + '\n')
renameSync(tmp, dataFile)
console.log(`saved ${merged.length} listings`)

import { appendFileSync, mkdirSync, renameSync, writeFileSync } from 'node:fs'
import { loadCatalog } from '../src/catalog.js'
import { createFetcher } from '../src/worker/fetcher.js'
import { loadSources, runAll } from '../src/worker/run.js'

const args = process.argv.slice(2)
const flag = (name) => args.includes(`--${name}`)
const value = (name) => {
  const i = args.indexOf(`--${name}`)
  return i >= 0 ? args[i + 1] : undefined
}

const sourcesPath = args.find((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--'))
if (!sourcesPath) {
  console.error('usage: node scripts/worker.js <sources.json> [--write] [--force] [--every <minutes>]')
  process.exit(1)
}

const write = flag('write')
const force = flag('force')
const every = Number(value('every') || 0)
const listingsFile = new URL('../data/listings.json', import.meta.url)
const logDir = new URL('../logs/', import.meta.url)

async function once() {
  const { sources, baseDir } = loadSources(sourcesPath)
  const catalog = loadCatalog()
  const deps = {
    pages: createFetcher(),
    feeds: createFetcher({ respectRobots: false }),
    baseDir,
    force,
    today: new Date().toISOString().slice(0, 10)
  }

  const result = await runAll(sources, catalog, deps)

  for (const r of result.reports) {
    console.log(`${r.id}: ${r.status}, ${r.listings} listings, ${r.rejected.length} rejected`)
    for (const e of r.errors) console.log(`  ${e.url ? e.url + ': ' : ''}${e.error}`)
  }

  const changed = result.reports.some((r) => r.status === 'ok')
  if (write && changed) {
    const tmp = new URL('../data/listings.json.tmp', import.meta.url)
    writeFileSync(tmp, JSON.stringify(result.catalog.listings, null, 2) + '\n')
    renameSync(tmp, listingsFile)
    console.log(`saved ${result.catalog.listings.length} listings`)
  } else if (!write) {
    console.log('dry run, pass --write to save')
  }

  mkdirSync(logDir, { recursive: true })
  const line = JSON.stringify({ at: new Date().toISOString(), write, reports: result.reports.map(({ rejected, ...r }) => ({ ...r, rejected: rejected.length })) })
  appendFileSync(new URL('worker.log', logDir), line + '\n')
}

if (!every) {
  await once()
} else {
  for (;;) {
    try {
      await once()
    } catch (err) {
      console.error(err.message)
    }
    await new Promise((resolve) => setTimeout(resolve, every * 60 * 1000))
  }
}

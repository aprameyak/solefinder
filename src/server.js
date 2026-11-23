import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join, normalize, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadCatalog } from './catalog.js'
import { parseFilters, ParamError } from './params.js'
import { search, facets } from './search.js'

const publicDir = fileURLToPath(new URL('../public/', import.meta.url))

const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
}

const securityHeaders = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Content-Security-Policy':
    "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; frame-ancestors 'none'"
}

function send(res, status, body, headers = {}) {
  res.writeHead(status, { ...securityHeaders, ...headers })
  res.end(body)
}

function sendJson(res, status, data) {
  send(res, status, JSON.stringify(data), {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  })
}

async function sendStatic(res, pathname) {
  let rel
  try {
    rel = decodeURIComponent(pathname)
  } catch {
    return sendJson(res, 400, { error: 'bad path' })
  }
  if (rel.includes('\0')) return sendJson(res, 400, { error: 'bad path' })
  if (rel.endsWith('/')) rel += 'index.html'

  const file = normalize(join(publicDir, rel))
  if (file !== publicDir.slice(0, -1) && !file.startsWith(publicDir)) {
    return sendJson(res, 404, { error: 'not found' })
  }

  const type = types[extname(file)]
  if (!type) return sendJson(res, 404, { error: 'not found' })

  try {
    const body = await readFile(file)
    send(res, 200, body, { 'Content-Type': type, 'Cache-Control': 'no-cache' })
  } catch {
    sendJson(res, 404, { error: 'not found' })
  }
}

export function createApp(catalog = loadCatalog()) {
  const facetData = facets(catalog)

  return createServer(async (req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      return sendJson(res, 405, { error: 'method not allowed' })
    }

    let url
    try {
      url = new URL(req.url, 'http://localhost')
    } catch {
      return sendJson(res, 400, { error: 'bad url' })
    }

    if (url.pathname === '/api/health') return sendJson(res, 200, { ok: true })
    if (url.pathname === '/api/facets') return sendJson(res, 200, facetData)

    if (url.pathname === '/api/search') {
      try {
        const filters = parseFilters(url.searchParams)
        return sendJson(res, 200, search(catalog, filters))
      } catch (err) {
        if (err instanceof ParamError) return sendJson(res, 400, { error: err.message })
        console.error(err)
        return sendJson(res, 500, { error: 'something went wrong' })
      }
    }

    if (url.pathname.startsWith('/api/')) return sendJson(res, 404, { error: 'not found' })

    sendStatic(res, url.pathname).catch((err) => {
      console.error(err)
      if (!res.headersSent) sendJson(res, 500, { error: 'something went wrong' })
    })
  })
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT) || 3000
  const host = process.env.HOST || '127.0.0.1'
  createApp().listen(port, host, () => {
    console.log(`solefinder running at http://${host}:${port}`)
  })
}

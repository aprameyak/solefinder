import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import net from 'node:net'
import { createApp } from '../src/server.js'

let server
let base

before(async () => {
  server = createApp()
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${server.address().port}`
})

after(() => new Promise((resolve) => server.close(resolve)))

const getJson = async (path) => {
  const res = await fetch(base + path)
  return { res, body: await res.json() }
}

test('health check', async () => {
  const { res, body } = await getJson('/api/health')
  assert.equal(res.status, 200)
  assert.deepEqual(body, { ok: true })
})

test('facets endpoint', async () => {
  const { res, body } = await getJson('/api/facets')
  assert.equal(res.status, 200)
  assert.ok(body.brands.includes('Nike'))
  assert.ok(body.sizes.includes(10))
  assert.ok(body.models.length >= 20)
  assert.ok(body.retailers.length >= 6)
})

test('search with multiple sizes and models', async () => {
  const { res, body } = await getJson('/api/search?model=nike-air-max-90,adidas-samba-og&size=9,10,10.5')
  assert.equal(res.status, 200)
  assert.ok(body.total >= 1)
  for (const result of body.results) {
    assert.ok(['nike-air-max-90', 'adidas-samba-og'].includes(result.model.id))
    for (const offer of result.offers) {
      assert.ok(offer.sizes.every((s) => [9, 10, 10.5].includes(s.size)))
    }
  }
})

test('bad input gets a 400 with a message', async () => {
  const { res, body } = await getJson('/api/search?size=banana')
  assert.equal(res.status, 400)
  assert.match(body.error, /bad size/)
})

test('unknown api route is a 404', async () => {
  const { res } = await getJson('/api/nope')
  assert.equal(res.status, 404)
})

test('only GET is allowed', async () => {
  const res = await fetch(base + '/api/search', { method: 'POST' })
  assert.equal(res.status, 405)
})

test('security headers are set', async () => {
  const res = await fetch(base + '/api/health')
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff')
  assert.match(res.headers.get('content-security-policy'), /default-src 'self'/)
})

function rawRequest(path) {
  return new Promise((resolve, reject) => {
    const socket = net.connect(server.address().port, '127.0.0.1')
    let data = ''
    socket.on('data', (chunk) => (data += chunk))
    socket.on('end', () => resolve(data))
    socket.on('error', reject)
    socket.write(`GET ${path} HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n`)
  })
}

test('path traversal cannot escape the public folder', async () => {
  for (const path of ['/../package.json', '/..%2fpackage.json', '/%2e%2e/package.json', '/..%2f..%2fetc/passwd']) {
    const raw = await rawRequest(path)
    assert.ok(!raw.includes('"solefinder"'), path)
    assert.ok(!/HTTP\/1\.1 200/.test(raw), path)
  }
})

test('malformed percent encoding is a 400', async () => {
  const raw = await rawRequest('/%E0%A4%A')
  assert.match(raw, /HTTP\/1\.1 400/)
})

test('serves the front end', async () => {
  const page = await fetch(base + '/')
  assert.equal(page.status, 200)
  assert.match(page.headers.get('content-type'), /text\/html/)
  assert.match(await page.text(), /SoleFinder/)
  for (const asset of ['/app.js', '/styles.css']) {
    const res = await fetch(base + asset)
    assert.equal(res.status, 200, asset)
  }
})

test('unknown files and folders are 404', async () => {
  for (const path of ['/missing.js', '/data/models.json', '/src/server.js']) {
    const res = await fetch(base + path)
    assert.equal(res.status, 404, path)
  }
})

test('facets say when the data is sample data', async () => {
  const { body } = await getJson('/api/facets')
  assert.equal(body.sample, true)
})

test('serves the favicon', async () => {
  const res = await fetch(base + '/favicon.svg')
  assert.equal(res.status, 200)
  assert.match(res.headers.get('content-type'), /image\/svg\+xml/)
})

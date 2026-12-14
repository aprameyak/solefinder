import test from 'node:test'
import assert from 'node:assert/strict'
import { parsePrice, parseSize, parseCondition, matchModel } from '../src/ingest/normalize.js'
import { loadCatalog } from '../src/catalog.js'

const { models } = loadCatalog()

test('prices become integer cents', () => {
  assert.equal(parsePrice('$119.99'), 11999)
  assert.equal(parsePrice('119.9'), 11990)
  assert.equal(parsePrice('1,299.00'), 129900)
  assert.equal(parsePrice('85 USD'), 8500)
  assert.equal(parsePrice(64.5), 6450)
  assert.equal(parsePrice(19.99), 1999)
})

test('bad prices are rejected', () => {
  for (const bad of ['', 'free', '-5', '0', '$0.00', 'abc', '12.345', null, undefined, NaN, -3, Infinity]) {
    assert.equal(parsePrice(bad), null, String(bad))
  }
})

test('sizes in common feed formats', () => {
  assert.equal(parseSize('10'), 10)
  assert.equal(parseSize('10.5'), 10.5)
  assert.equal(parseSize('US 10'), 10)
  assert.equal(parseSize('US10.5'), 10.5)
  assert.equal(parseSize('M 9'), 9)
  assert.equal(parseSize('9 M'), 9)
  assert.equal(parseSize(' 11.5 '), 11.5)
})

test('bad sizes are rejected', () => {
  for (const bad of ['', 'XL', '10.3', '0', '25', 'EU 44', '10-11', null]) {
    assert.equal(parseSize(bad), null, String(bad))
  }
})

test('conditions and grades', () => {
  assert.deepEqual(parseCondition('New'), { condition: 'new', grade: null })
  assert.deepEqual(parseCondition('New with box'), { condition: 'new', grade: null })
  assert.deepEqual(parseCondition('Pre-owned'), { condition: 'used', grade: 'good' })
  assert.deepEqual(parseCondition('Used - Like New'), { condition: 'used', grade: 'like new' })
  assert.deepEqual(parseCondition('Fair'), { condition: 'used', grade: 'worn' })
  assert.equal(parseCondition('mystery'), null)
  assert.equal(parseCondition(''), null)
})

test('titles match the right catalog model', () => {
  const id = (title) => matchModel(title, models)?.id
  assert.equal(id('Nike Air Max 90 Men\'s Shoes - White'), 'nike-air-max-90')
  assert.equal(id('Nike Dunk Low Retro Panda'), 'nike-dunk-low')
  assert.equal(id('Air Jordan 1 Retro High OG Chicago (Jordan)'), 'jordan-1-retro-high')
  assert.equal(id('Jordan Air Jordan 4 Retro Bred'), 'jordan-4-retro')
  assert.equal(id('New Balance 990v6 Made in USA Grey'), 'nb-990v6')
  assert.equal(id('New Balance 574 Core'), 'nb-574')
  assert.equal(id('adidas Samba OG Cloud White'), 'adidas-samba-og')
  assert.equal(id('Hoka Clifton 9 Running Shoe'), 'hoka-clifton-9')
})

test('unknown or wrong-brand titles do not match', () => {
  assert.equal(matchModel('Nike Totally Unknown Shoe', models), null)
  assert.equal(matchModel('Puma Air Max 90', models), null)
  assert.equal(matchModel('Air Jordan 2 Retro', models), null)
  assert.equal(matchModel('', models), null)
})

test('ambiguous titles do not match', () => {
  const twins = [
    { id: 'a', brand: 'Nike', name: 'Pegasus' },
    { id: 'b', brand: 'Nike', name: 'Pegasus' }
  ]
  assert.equal(matchModel('Nike Pegasus', twins), null)
})

test('similar models in the bigger catalog resolve to the most specific one', () => {
  const id = (title) => matchModel(title, models)?.id
  assert.equal(id('adidas Gazelle Indoor Blue'), 'adidas-gazelle-indoor')
  assert.equal(id('adidas Gazelle Bold'), 'adidas-gazelle')
  assert.equal(id('Nike SB Dunk Low Pro'), 'nike-sb-dunk-low')
  assert.equal(id('Nike Dunk Low Retro'), 'nike-dunk-low')
  assert.equal(id('Air Jordan 1 Low OG'), 'jordan-air-jordan-1-low')
  assert.equal(id('Air Jordan 1 Retro High OG'), 'jordan-1-retro-high')
  assert.equal(id('Vans Old Skool Pro Black'), 'vans-old-skool-pro')
  assert.equal(id('Vans Old Skool Black'), 'vans-old-skool')
  assert.equal(id('Converse Chuck 70 Low Top'), 'converse-chuck-70-low-top')
})

test('catalog ids and names are unique', () => {
  assert.equal(new Set(models.map((m) => m.id)).size, models.length)
  assert.equal(new Set(models.map((m) => `${m.brand} ${m.name}`)).size, models.length)
  assert.ok(models.length >= 140)
})

test('prices tolerate whitespace and lowercase currency labels', () => {
  assert.equal(parsePrice('  $119.99  '), 11999)
  assert.equal(parsePrice('85 usd'), 8500)
  assert.equal(parsePrice('usd 85'), 8500)
})

test('prices reject a non-USD currency label', () => {
  assert.equal(parsePrice('EUR 45.00'), null)
  assert.equal(parsePrice('USD 45.00 EUR'), null)
})

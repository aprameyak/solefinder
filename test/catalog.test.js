import test from 'node:test'
import assert from 'node:assert/strict'
import { buildCatalog, loadCatalog } from '../src/catalog.js'

const model = { id: 'm1', brand: 'Nike', name: 'Test', category: 'running', retail: 10000 }
const retailer = { id: 'r1', name: 'Shop', url: 'https://example.com', conditions: ['new', 'used'], shipping: 500, freeOver: 0 }
const listing = { id: 'l1', model: 'm1', retailer: 'r1', condition: 'new', url: 'https://example.com/x', sizes: { 10: 9000 } }

const build = (over = {}) =>
  buildCatalog({ models: [model], retailers: [retailer], listings: [listing], ...over })

test('seed data loads and validates', () => {
  const catalog = loadCatalog()
  assert.ok(catalog.models.length >= 20)
  assert.ok(catalog.retailers.length >= 6)
  assert.ok(catalog.listings.length > 50)
})

test('a valid catalog builds lookups', () => {
  const catalog = build()
  assert.equal(catalog.modelById.get('m1').name, 'Test')
  assert.equal(catalog.retailerById.get('r1').name, 'Shop')
})

test('duplicate ids are rejected', () => {
  assert.throws(() => build({ models: [model, model] }), /duplicate model/)
})

test('listing with unknown model is rejected', () => {
  assert.throws(() => build({ listings: [{ ...listing, model: 'nope' }] }), /unknown model/)
})

test('listing with unknown retailer is rejected', () => {
  assert.throws(() => build({ listings: [{ ...listing, retailer: 'nope' }] }), /unknown retailer/)
})

test('retailer cannot list a condition it does not sell', () => {
  const newOnly = { ...retailer, conditions: ['new'] }
  assert.throws(
    () => build({ retailers: [newOnly], listings: [{ ...listing, condition: 'used', grade: 'good' }] }),
    /does not sell/
  )
})

test('used listing needs a grade', () => {
  assert.throws(() => build({ listings: [{ ...listing, condition: 'used' }] }), /needs a grade/)
})

test('prices must be whole cents', () => {
  assert.throws(() => build({ listings: [{ ...listing, sizes: { 10: 89.99 } }] }), /bad price/)
})

test('sizes must be half steps in range', () => {
  assert.throws(() => build({ listings: [{ ...listing, sizes: { 10.3: 9000 } }] }), /bad size/)
  assert.throws(() => build({ listings: [{ ...listing, sizes: { 40: 9000 } }] }), /bad size/)
})

test('only http links are accepted', () => {
  assert.throws(() => build({ listings: [{ ...listing, url: 'javascript:alert(1)' }] }), /bad url/)
})

import { readFileSync, writeFileSync } from 'node:fs'

const root = new URL('../data/', import.meta.url)
const models = JSON.parse(readFileSync(new URL('models.json', root), 'utf8'))
const retailers = JSON.parse(readFileSync(new URL('retailers.json', root), 'utf8'))

function rng(seed) {
  let a = seed
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const rand = rng(90210)
const between = (min, max) => min + rand() * (max - min)
const pick = (list) => list[Math.floor(rand() * list.length)]

function shuffle(list) {
  const out = [...list]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

const allSizes = []
for (let s = 6; s <= 14; s += 0.5) allSizes.push(s)

const grades = [
  { name: 'like new', low: 0.65, high: 0.85 },
  { name: 'good', low: 0.5, high: 0.68 },
  { name: 'worn', low: 0.35, high: 0.52 }
]

const endCents = (cents) => Math.round(cents / 100) * 100 - 1

function sizeMap(base) {
  const count = 4 + Math.floor(rand() * 10)
  const sizes = shuffle(allSizes).slice(0, count).sort((a, b) => a - b)
  const out = {}
  for (const size of sizes) {
    const edge = size <= 7 || size >= 13 ? between(-0.06, 0.02) : between(0, 0.05)
    const price = endCents(base * (1 + edge))
    out[String(size)] = price
  }
  return out
}

const listings = []
let n = 1

for (const model of models) {
  const sellers = shuffle(retailers).slice(0, 4 + Math.floor(rand() * 4))
  for (const retailer of sellers) {
    for (const condition of retailer.conditions) {
      if (condition === 'used' && retailer.conditions.length > 1 && rand() < 0.3) continue
      let base
      let grade
      if (condition === 'new') {
        base = model.retail * between(0.62, 1.08)
      } else {
        grade = pick(grades)
        base = model.retail * between(grade.low, grade.high)
      }
      const entry = {
        id: `l${String(n++).padStart(4, '0')}`,
        model: model.id,
        retailer: retailer.id,
        condition
      }
      if (grade) entry.grade = grade.name
      entry.url = `${retailer.url}/${model.id}`
      entry.sizes = sizeMap(base)
      entry.updated = '2026-11-20'
      listings.push(entry)
    }
  }
}

writeFileSync(new URL('listings.json', root), JSON.stringify(listings, null, 2) + '\n')
console.log(`wrote ${listings.length} listings`)

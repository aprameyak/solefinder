export function parsePrice(value) {
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value <= 0) return null
    return Math.round(value * 100)
  }
  const text = String(value ?? '').trim()
  const match = text.match(/^(?:USD|\$)?\s*(\d{1,3}(?:,\d{3})*|\d+)(?:\.(\d{1,2}))?\s*(?:USD)?$/i)
  if (!match) return null
  const whole = Number(match[1].replace(/,/g, ''))
  const frac = match[2] ? Number(match[2].padEnd(2, '0')) : 0
  const cents = whole * 100 + frac
  return cents > 0 && cents < 100000000 ? cents : null
}

export function parseSize(value) {
  const text = String(value ?? '').trim().toLowerCase()
  const match = text.match(/^(?:us\s*)?(?:m(?:ens?)?\s*)?(\d{1,2}(?:\.\d)?)\s*(?:us|m|d)?$/)
  if (!match) return null
  const size = Number(match[1])
  if (size < 1 || size > 20 || size * 2 !== Math.floor(size * 2)) return null
  return size
}

const usedGrades = [
  { re: /\b(like new|excellent|very good|near mint)\b/, grade: 'like new' },
  { re: /\b(worn|fair|acceptable|well used|heavily)\b/, grade: 'worn' },
  { re: /\b(used|pre[- ]?owned|good|refurbished)\b/, grade: 'good' }
]

export function parseCondition(value) {
  const text = String(value ?? '').trim().toLowerCase()
  if (!text) return null
  if (/^new\b/.test(text) || text === 'brand new' || text === 'deadstock') {
    return { condition: 'new', grade: null }
  }
  for (const { re, grade } of usedGrades) {
    if (re.test(text)) return { condition: 'used', grade }
  }
  return null
}

const tokenize = (text) =>
  String(text ?? '')
    .toLowerCase()
    .replace(/[’']/g, '')
    .split(/[^a-z0-9]+/)
    .filter(Boolean)

export function matchModel(title, models) {
  const words = new Set(tokenize(title))
  let best = []
  let bestScore = 0

  for (const model of models) {
    const brand = tokenize(model.brand)
    const name = tokenize(model.name)
    if (!brand.every((t) => words.has(t))) continue
    if (!name.every((t) => words.has(t))) continue
    const score = brand.length + name.length
    if (score > bestScore) {
      best = [model]
      bestScore = score
    } else if (score === bestScore) {
      best.push(model)
    }
  }

  return best.length === 1 ? best[0] : null
}

const MAX_ROWS = 500000

export function parseCsv(input, delimiter = ',') {
  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input
  const rows = []
  let row = []
  let field = ''
  let quoted = false

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"'
          i++
        } else {
          quoted = false
        }
      } else {
        field += ch
      }
    } else if (ch === '"' && field === '') {
      quoted = true
    } else if (ch === delimiter) {
      row.push(field)
      field = ''
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++
      row.push(field)
      field = ''
      if (row.some((cell) => cell !== '')) rows.push(row)
      row = []
      if (rows.length > MAX_ROWS) throw new Error('csv has too many rows')
    } else {
      field += ch
    }
  }

  if (quoted) throw new Error('csv has an unterminated quote')
  row.push(field)
  if (row.some((cell) => cell !== '')) rows.push(row)

  if (!rows.length) return []
  const header = rows[0].map((h) => h.trim())
  return rows.slice(1).map((cells) => {
    const out = {}
    header.forEach((name, i) => {
      out[name] = (cells[i] ?? '').trim()
    })
    return out
  })
}

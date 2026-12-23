const decode = (s) =>
  (s || '')
    .replaceAll('&quot;', '"')
    .replaceAll('&#91;', '[')
    .replaceAll('&#93;', ']')
    .replaceAll('&#92;', '\\')
    .replaceAll('&amp;', '&')
const pattern = /^!\[([^\]]*)\]\(photo:([^\s#)]+)(?:#(normal|wide|panorama))?(?: "([^"]*)")?\)\s*$/u
export function pictures(doc) {
  const rows = []
  let fence = ''
  for (let i = 1; i <= doc.lines; i++) {
    const line = doc.line(i),
      mark = /^\s{0,3}([~\x60]{3,})/.exec(line.text)
    if (mark) {
      if (!fence) fence = mark[1]
      else if (mark[1].startsWith(fence) && line.text.trim() === mark[1]) fence = ''
      continue
    }
    if (fence) continue
    const m = pattern.exec(line.text)
    if (m) {
      rows.push({
        number: i,
        from: line.from,
        to: line.to,
        id: m[2],
        alt: decode(m[1]),
        size: m[3] || 'normal',
        caption: decode(m[4])
      })
    }
  }
  for (let start = 0; start < rows.length;) {
    let end = start + 1
    while (end < rows.length && rows[end].number === rows[end - 1].number + 1) end++
    for (let i = start; i < end; i++) {
      rows[i].index = i - start
      rows[i].count = end - start
    }
    start = end
  }
  return rows
}

// Move a line within the same group without inserting paragraph breaks.
export function reorderPhoto(doc, row, pos) {
  if (row.count < 2) return
  const first = row.number - row.index
  const from = doc.line(first).from
  const to = doc.line(first + row.count - 1).to
  if (pos < from || pos > to) return
  const target = doc.lineAt(pos)
  const slot = target.number - first + Number(pos === target.to)
  const lines = doc.sliceString(from, to).split('\n')
  const [moved] = lines.splice(row.index, 1)
  lines.splice(slot > row.index ? slot - 1 : slot, 0, moved)
  return { from, to, text: lines.join('\n') }
}

// Only consume a paragraph separator if the entire photo group is removed.
export function removalRanges(doc, rows) {
  const ranges = []
  for (let i = 0; i < rows.length; i++) {
    const first = rows[i]
    while (rows[i + 1]?.number === rows[i].number + 1) i++
    const last = rows[i]
    let from = first.from, to = last.to
    if (to < doc.length) to++
    else if (from) from--
    if (first.index === 0 && last.index === last.count - 1) {
      if (last.number < doc.lines && !doc.line(last.number + 1).text.trim())
        to = Math.min(doc.length, doc.line(last.number + 1).to + 1)
      else if (last.number === doc.lines && first.number > 1 && !doc.line(first.number - 1).text.trim())
        from = Math.max(0, doc.line(first.number - 1).from - 1)
    }
    const previous = ranges.at(-1)
    if (previous && previous.to >= from) previous.to = to
    else ranges.push({ from, to })
  }
  return ranges
}

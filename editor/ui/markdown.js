import { EditorState, StateField, Compartment, Prec } from '@codemirror/state'
import { EditorView, Decoration, WidgetType, keymap, placeholder, drawSelection } from '@codemirror/view'
import { history, historyKeymap, defaultKeymap, undo, redo, indentWithTab } from '@codemirror/commands'
import { syntaxHighlighting, HighlightStyle } from '@codemirror/language'
import { tags } from '@lezer/highlight'
import { markdown } from '@codemirror/lang-markdown'
import { $, $$, esc, icon, sizeLabel, friendly } from './common.js'

const style = HighlightStyle.define([
  { tag: tags.heading, class: 'cm-title' },
  { tag: tags.processingInstruction, class: 'cm-mark' },
  { tag: tags.strong, fontWeight: 'bold' },
  { tag: tags.emphasis, fontStyle: 'italic' },
  { tag: tags.monospace, class: 'cm-code' },
  { tag: tags.quote, class: 'cm-quote' },
  { tag: [tags.link, tags.url], class: 'cm-link' }
])
const decode = (s) =>
  (s || '')
    .replaceAll('&quot;', '"')
    .replaceAll('&#91;', '[')
    .replaceAll('&#93;', ']')
    .replaceAll('&#92;', '\\')
    .replaceAll('&amp;', '&')
const encode = (s) =>
  s
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('[', '&#91;')
    .replaceAll(']', '&#93;')
    .replaceAll('\\', '&#92;')
    .replace(/[\r\n]/g, ' ')
export function photoLine(id, { alt = friendly(id), size = 'wide', caption = '' } = {}) {
  return (
    '![' +
    encode(alt) +
    '](photo:' +
    id +
    (size === 'normal' ? '' : '#' + size) +
    (caption ? ' "' + encode(caption) + '"' : '') +
    ')'
  )
}
const pattern = /^!\[([^\]]*)\]\(photo:([^\s#)]+)(?:#(normal|wide|panorama))?(?: "([^"]*)")?\)\s*$/u
export function pictures(doc) {
  const rows = []
  let fence = ''
  for (let i = 1; i <= doc.lines; i++) {
    const line = doc.line(i),
      mark = /^\s{0,3}([~\x60]{3,})/.exec(line.text)
    if (mark) {
      if (!fence) fence = mark[1]
      else if (mark[1].startsWith(fence)) fence = ''
      continue
    }
    if (fence) continue
    const m = pattern.exec(line.text)
    if (m) {
      const pair = rows.at(-1)?.number === i - 1
      if (pair) rows.at(-1).pair = true
      rows.push({
        number: i,
        from: line.from,
        to: line.to,
        id: m[2],
        alt: decode(m[1]),
        size: m[3] || 'normal',
        caption: decode(m[4]),
        pair
      })
    }
  }
  return rows
}
class PhotoWidget extends WidgetType {
  constructor(row, media, open) {
    super()
    this.row = row
    this.media = media
    this.open = open
  }
  eq(other) {
    return other.media === this.media && JSON.stringify(other.row) === JSON.stringify(this.row)
  }
  toDOM() {
    const row = this.row,
      btn = document.createElement('button')
    btn.className = 'inline-image'
    btn.title = '编辑照片 · ' + row.alt
    btn.draggable = true
    btn.dataset.photo = row.id
    btn.innerHTML =
      '<img alt="" src="' +
      esc(this.media.thumb) +
      '"><span><b>' +
      esc(row.caption || row.alt || friendly(row.id)) +
      '</b><small>' +
      esc(row.pair ? '并排' : sizeLabel[row.size]) +
      '　·　' +
      this.media.width +
      ' × ' +
      this.media.height +
      '</small></span>'
    btn.append(icon('SlidersHorizontal'))
    btn.onclick = () => this.open(row)
    btn.ondragstart = (e) => {
      e.dataTransfer.setData('application/x-paper', JSON.stringify({ id: row.id, from: row.from }))
      e.dataTransfer.effectAllowed = 'move'
    }
    return btn
  }
  ignoreEvent() {
    return true
  }
}
export function writer({ getMedia, changed, openPhoto, save }) {
  let view,
    raw = false
  const cards = new Compartment()
  function build(state) {
    const ranges = []
    for (const row of pictures(state.doc)) {
      const m = getMedia(row.id)
      if (m)
        ranges.push(Decoration.replace({ widget: new PhotoWidget(row, m, openPhoto) }).range(row.from, row.to))
    }
    return Decoration.set(ranges)
  }
  const field = StateField.define({
    create: build,
    update: (v, tr) => (tr.docChanged ? build(tr.state) : v),
    provide: (f) => [EditorView.decorations.from(f), EditorView.atomicRanges.of((v) => v.state.field(f))]
  })
  const update = (from, to, insert, start = insert.length, length = 0) => {
    view.dispatch({
      changes: { from, to, insert },
      selection: { anchor: from + start, head: from + start + length },
      scrollIntoView: true,
      userEvent: 'input'
    })
    view.focus()
  }
  const command = (name) => {
    if (name === 'undo' || name === 'redo') {
      ;(name === 'undo' ? undo : redo)(view)
      view.focus()
      return
    }
    const { from, to } = view.state.selection.main,
      doc = view.state.doc,
      selected = doc.sliceString(from, to)
    const markup = {
      bold: ['**', '**', '加粗文字'],
      italic: ['*', '*', '斜体文字'],
      code: ['\x60', '\x60', '代码'],
      link: ['[', '](https://)', '链接文字']
    }
    if (markup[name]) {
      let [a, b, placeholder] = markup[name]
      const value = selected || placeholder
      if (name === 'code' && value.includes('\n')) {
        a = '\x60\x60\x60\n'
        b = '\n\x60\x60\x60'
      }
      if (
        name !== 'link' &&
        doc.sliceString(Math.max(0, from - a.length), from) === a &&
        doc.sliceString(to, to + b.length) === b
      ) {
        update(from - a.length, to + b.length, value, 0, value.length)
      } else if (name === 'link') update(from, to, a + value + b, value.length + 3, 8)
      else update(from, to, a + value + b, a.length, value.length)
    } else if (['quote', 'list', 'ordered'].includes(name)) {
      const left = doc.lineAt(from).from,
        right = doc.lineAt(to).to
      const lines = doc.sliceString(left, right).split('\n')
      const prefix = (i) => (name === 'quote' ? '> ' : name === 'list' ? '- ' : i + 1 + '. ')
      const remove = lines.every((v, i) => v.startsWith(prefix(i)))
      update(left, right, lines.map((v, i) => (remove ? v.slice(prefix(i).length) : prefix(i) + v)).join('\n'))
    } else {
      const line = doc.lineAt(from)
      const heading = line.text.match(/^#{1,6}\s+/)?.[0] || ''
      update(line.from, line.from + heading.length, name)
    }
  }
  const key = (key, fn) => ({
    key,
    run: () => {
      fn()
      return true
    }
  })
  const load = (text) => {
    view?.destroy()
    view = new EditorView({
      parent: $('#editor'),
      state: EditorState.create({
        doc: text,
        extensions: [
          history(),
          markdown(),
          syntaxHighlighting(style),
          EditorView.lineWrapping,
          drawSelection(),
          placeholder('开始写作，或把照片拖到这里…'),
          EditorView.contentAttributes.of({ 'aria-label': 'Markdown 正文', spellcheck: 'false' }),
          cards.of(raw ? [] : field),
          Prec.highest(
            keymap.of([
              key('Mod-s', save),
              key('Mod-b', () => command('bold')),
              key('Mod-i', () => command('italic')),
              key('Mod-k', () => command('link'))
            ])
          ),
          keymap.of([...historyKeymap, indentWithTab, ...defaultKeymap]),
          EditorView.updateListener.of((u) => {
            if (u.docChanged) changed()
          })
        ]
      })
    })
  }
  for (const button of $$('[data-cmd]')) {
    button.onmousedown = (e) => e.preventDefault()
    button.onclick = () => command(button.dataset.cmd)
  }
  $('#headings').onclick = () => {
    const r = $('#headings').getBoundingClientRect()
    Object.assign($('#levels').style, { left: r.left + 'px', top: r.bottom + 6 + 'px' })
  }
  for (const button of $$('[data-heading]'))
    button.onclick = () => {
      $('#levels').hidePopover()
      command(button.dataset.heading)
    }
  $('#raw').onclick = () => {
    raw = !raw
    view.dispatch({ effects: cards.reconfigure(raw ? [] : field) })
    $('#raw').setAttribute('aria-pressed', raw)
    $('#raw span').textContent = raw ? '显示图片卡片' : 'Markdown 源码'
    $('#raw').classList.toggle('on', raw)
  }
  const block = (text, pos) => {
    const doc = view.state.doc
    pos = Math.max(0, Math.min(pos ?? view.state.selection.main.head, doc.length))
    const left = doc.sliceString(0, pos),
      right = doc.sliceString(pos)
    const before = left && !left.endsWith('\n\n') ? (left.endsWith('\n') ? '\n' : '\n\n') : ''
    const after = right.startsWith('\n\n') ? '' : right.startsWith('\n') ? '\n' : '\n\n'
    update(pos, pos, before + text + after)
  }
  const remove = (row) => {
    const doc = view.state.doc
    const end = row.to + (row.to < doc.length ? 1 : 0)
    update(row.from, end, '')
  }
  const dropPoint = (e) => {
    const doc = view.state.doc
    const r = view.contentDOM.getBoundingClientRect()
    let pos = view.posAtCoords({ x: Math.max(r.left + 2, Math.min(r.right - 2, e.clientX)), y: e.clientY }, false)
    if (e.clientY < r.top) pos = 0
    if (e.clientY > r.bottom) pos = doc.length
    const line = doc.lineAt(Math.min(pos ?? doc.length, doc.length))
    const a = view.coordsAtPos(line.from),
      b = view.coordsAtPos(line.to)
    const after = b && a ? e.clientY > (a.top + b.bottom) / 2 : true
    return { pos: after ? line.to : line.from, y: after ? b?.bottom || r.bottom : a?.top || r.top, width: r.width }
  }
  const move = (row, pos) => {
    if (pos >= row.from && pos <= row.to) return
    const text = view.state.doc.sliceString(row.from, row.to)
    const doc = view.state.doc
    const end = row.to + (row.to < doc.length ? 1 : 0)
    const rest = doc.sliceString(0, row.from) + doc.sliceString(end)
    if (pos > row.to) pos -= end - row.from
    const left = rest.slice(0, pos).replace(/\n+$/, '')
    const right = rest.slice(pos).replace(/^\n+/, '')
    const content = [left, text, right].filter(Boolean).join('\n\n')
    update(0, doc.length, content, left ? left.length + 2 + text.length : text.length)
  }
  return {
    load,
    block,
    remove,
    move,
    dropPoint,
    update,
    rows: () => pictures(view.state.doc),
    body: () => view.state.doc.toString(),
    cursor: () => view.state.selection.main.head,
    doc: () => view.state.doc,
    focus: () => view.focus()
  }
}

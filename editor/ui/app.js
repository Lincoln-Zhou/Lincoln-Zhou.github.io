import {
  $,
  $$,
  api,
  decorate,
  esc,
  error,
  fmtBytes,
  friendly,
  icon,
  modal,
  run,
  sizeLabel,
  today,
  toast
} from './common.js'
import { writer, photoLine } from './markdown.js'
import { createPreview } from './preview.js'
import { maxGroupSize } from '../../scripts/photo-layout.mjs'

decorate()
let doc,
  siteHost,
  dirty = 0,
  saveTimer,
  queue = Promise.resolve(),
  selection = [],
  batch = false,
  insertAt = null
const desk = $('#desk'),
  paper = $('#paper'),
  dialog = $('#dialog')
const media = (id) => doc.media.find((x) => x.id === id)
const narrow = () => matchMedia('(max-width:1000px)').matches
const controls = (label, extra = '') =>
  '<div class="actions">' +
  extra +
  '<button id="cancel">取消</button><button id="ok" class="primary">' +
  label +
  '</button></div>'
const hide = () => dialog.close()
$('#close').onclick = hide
dialog.addEventListener('cancel', (e) => e.preventDefault())
const ref = () => ({ id: doc.id, rev: doc.rev })
const setSave = (msg, fail = false) => {
  $('#save span').textContent = msg
  $('#save').classList.toggle('fail', fail)
}
const sequence = (fn) => {
  const result = queue.then(fn)
  queue = result.catch(() => {})
  return result
}
const flush = () =>
  sequence(async () => {
    if (!dirty || !doc) return
    const snapshot = dirty
    setSave('正在保存…')
    try {
      const result = await api('save', { ...ref(), text: doc.text, fields: doc.fields })
      doc.rev = result.rev
      doc.published = false
      if (snapshot === dirty) {
        dirty = 0
        setSave('已保存到本机')
      }
    } catch (e) {
      setSave('保存失败', true)
      throw e
    }
  })
const manual = run(async () => {
  await flush()
  toast('已保存到本机')
})
$('#save').onclick = manual
window.addEventListener('beforeunload', (e) => {
  if (dirty || batch) {
    e.preventDefault()
    e.returnValue = true
  }
})
document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && !e.defaultPrevented) {
    e.preventDefault()
    if (!dialog.open) manual()
  }
})
function autoHeight() {
  const title = $('#title')
  title.style.height = 'auto'
  title.style.height = title.scrollHeight + 'px'
}
new ResizeObserver(autoHeight).observe($('#paper'))
function top() {
  const f = doc.fields
  $('#title').value = f.title
  $('#subtitle').value = f.subtitle
  $('#section').value = f.section
  $('#sample').hidden = !doc.example
  $('#topic').textContent = f.topic || '添加主题'
  $('#date').textContent = f.date.replaceAll('-', '.')
  autoHeight()
}
function counts() {
  const stripped = doc.text.replace(/^!\[.*?\]\(photo:.*?\)\s*$/gm, '')
  const count = (stripped.match(/\p{Script=Han}/gu) || []).length + (stripped.match(/[a-zA-Z0-9]+/g) || []).length
  const used = new Set([doc.fields.cover, ...editor.rows().map((p) => p.id)].filter(Boolean))
  $('#words').textContent = count + ' 字　·　' + used.size + ' 张照片'
  for (const tile of $$('.tile')) {
    const label = $('.status-label', tile),
      id = tile.dataset.id,
      cover = doc.fields.cover === id
    label.className = 'status-label ' + (cover ? 'cover-label' : 'use-label')
    label.textContent = cover ? '封面' : '已插入'
    label.hidden = !used.has(id)
  }
  document.title = (doc.fields.title || '未命名文章') + ' · 写作室'
}
function changed() {
  doc.text = editor.body()
  dirty++
  setSave('等待保存')
  clearTimeout(saveTimer)
  saveTimer = setTimeout(() => flush().catch(error), 600)
  counts()
  preview.render()
}
const editor = writer({ getMedia: media, changed, save: manual, openPhoto: (row) => photoDialog(row.id, row) })
const preview = createPreview({
  getDoc: () => doc,
  photoSettings: (id, i) => {
    const isCover = doc.fields.cover && doc.fields.section === 'travel'
    if (isCover && i === 0) {
      settings()
      return
    }
    const row = editor.rows()[i - (isCover ? 1 : 0)]
    photoDialog(id, row?.id === id ? row : null)
  }
})
for (const key of ['title', 'subtitle', 'section'])
  $('#' + key).oninput = (e) => {
    doc.fields[key] = e.target.value
    if (key === 'title') autoHeight()
    changed()
  }
$('#title').onkeydown = (e) => {
  if (e.key === 'Enter') {
    e.preventDefault()
    editor.focus()
  }
}
$('#subtitle').onkeydown = (e) => {
  if (e.key === 'Enter') editor.focus()
}

function load(next) {
  clearTimeout(saveTimer)
  dirty = 0
  doc = next
  selection = []
  localStorage.setItem('paper.last', doc.id)
  top()
  editor.load(doc.text)
  gallery()
  counts()
  paper.scrollTop = 0
  setSave('已保存到本机')
  preview.render(true)
}
async function walk(info) {
  if (batch) throw Error('请等待照片处理完成。')
  await flush()
  const result = info.id ? await api('document', info) : await api('open', { date: today(), ...info })
  hide()
  load(result)
  if (!info.source && !info.id && !info.example) $('#title').focus()
}
$('#new').onclick = run(() => walk({ section: 'travel' }))
$('#library').onclick = run(async () => {
  await flush()
  const { drafts, posts } = await api('state')
  const line = (p, draft) =>
    '<button class="option" ' +
    (p.locked ? 'disabled' : '') +
    ' data-' +
    (draft ? 'doc' : 'source') +
    '="' +
    esc(draft ? p.id : p.source) +
    '"><i data-icon="' +
    (draft ? 'PenLine' : 'FileText') +
    '"></i><span>' +
    esc(p.title || '未命名文章') +
    '</span><small>' +
    esc(p.example ? '示例' : p.locked ? 'MDX' : p.date) +
    '</small></button>'
  modal(
    '文章库',
    '<div class="spread"><p>草稿保存在这台电脑上。</p><button class="primary" id="create"><i data-icon="Plus"></i>新建文章</button></div>' +
      '<h4>本机草稿 · ' +
      drafts.length +
      '</h4>' +
      (drafts.map((p) => line(p, true)).join('') || '<p>暂无草稿</p>') +
      '<h4>已发布 · ' +
      posts.length +
      '</h4>' +
      posts.map((p) => line(p, false)).join('') +
      (posts.some((p) => p.locked) ? '<p>含自定义组件的 MDX 请在源码里编辑。</p>' : '')
  )
  for (const b of $$('.option', dialog))
    b.onclick = run(() => walk(b.dataset.doc ? { id: b.dataset.doc } : { source: b.dataset.source }))
  $('#create').onclick = run(() => walk({}))
})

function convert() {
  modal(
    '本地示例',
    '<p>这是用旧文封面制作的排版示例，默认不会发布。可以新建空白文章，或保留这里的修改并转为个人草稿。</p>' +
      controls('转为个人草稿', '<button class="left border" id="empty">新建空白文章</button>')
  )
  $('#empty').onclick = run(() => walk({}))
  $('#ok').onclick = run(async () => {
    await flush()
    const next = await api('convert', ref())
    load(next)
    settings()
  })
}
$('#sample').onclick = convert
function settings() {
  const f = doc.fields
  const input = (label, key, attr = '') =>
    '<label>' + label + '<input id="f-' + key + '" value="' + esc(f[key]) + '" ' + attr + '></label>'
  const select = (key, list) =>
    '<select id="f-' +
    key +
    '">' +
    Object.entries(list)
      .map(
        ([k, v]) =>
          '<option value="' + esc(k) + '" ' + (f[key] === k ? 'selected' : '') + '>' + esc(v) + '</option>'
      )
      .join('') +
    '</select>'
  const options = { '': '无封面' }
  for (const item of doc.media) options[item.id] = friendly(item.id)
  modal(
    '文章设置',
    '<div class="stack"><div class="row"><label>栏目' +
      select('section', { travel: '游记', tech: '技术' }) +
      '</label>' +
      input('主题或地点', 'topic', 'placeholder="如 九州、航展、开发工具"') +
      '</div>' +
      '<div class="row">' +
      input('发布日期', 'date', 'type="date"') +
      '<label>正文语言' +
      select('lang', { 'zh-CN': '中文', en: 'English' }) +
      '</label></div>' +
      input('网址 · ' + esc(siteHost) + '/', 'slug', doc.source ? 'readonly' : 'placeholder="如 kyushu-2026"') +
      '<label>摘要<textarea rows="3" id="f-description" placeholder="用于首页、列表和分享链接">' +
      esc(f.description) +
      '</textarea></label>' +
      '<label>封面照片' +
      select('cover', options) +
      '</label><div id="coverRow" class="cover-row"><img alt="">' +
      input('封面描述', 'coverAlt') +
      '</div>' +
      '<label class="check"><input type="checkbox" id="f-featured" ' +
      (f.featured ? 'checked' : '') +
      '>设为首页精选</label>' +
      input('首页短标题（可选）', 'headline', 'placeholder="默认使用文章标题"') +
      '</div>' +
      controls('保存设置')
  )
  const showCover = () => {
    const chosen = media($('#f-cover').value)
    $('#coverRow').hidden = !chosen
    if (chosen) $('#coverRow img').src = chosen.thumb
  }
  showCover()
  $('#f-cover').onchange = () => {
    showCover()
    $('#f-coverAlt').value = $('#f-cover').value ? friendly($('#f-cover').value) : ''
  }
  $('#ok').onclick = run(async () => {
    for (const el of $$('[id^=f-]', dialog))
      f[el.id.slice(2)] = el.type === 'checkbox' ? el.checked : el.value.trim()
    if (!f.cover) f.coverAlt = ''
    top()
    changed()
    await flush()
    hide()
  })
}
for (const id of ['settings', 'topic', 'date']) $('#' + id).onclick = settings

function choose() {
  $('#selection').hidden = !selection.length
  $('#filmnote').hidden = !!selection.length
  $('#picked').textContent = selection.length + ' / ' + maxGroupSize
  $('#pair').textContent = selection.length > 1 ? '插入组图' : '插入照片'
  $('#deleteSelection').hidden = !selection.every((id) => media(id)?.local)
  for (const tile of $$('.tile')) {
    const i = selection.indexOf(tile.dataset.id)
    tile.classList.toggle('selected', i !== -1)
    const tick = $('.pick', tile)
    tick.setAttribute('aria-pressed', i !== -1)
    tick.replaceChildren(i === -1 ? icon('Check') : String(i + 1))
  }
}
function gallery() {
  const photos = $('#photos')
  photos.replaceChildren()
  $('#number').textContent = doc.media.length
  const separate = doc.media.some((p) => p.local)
  let group = ''
  for (const item of doc.media) {
    const name = friendly(item.id)
    const label = item.local ? '本篇照片' : '已发布的照片'
    if (separate && group !== label) {
      group = label
      const heading = document.createElement('span')
      heading.className = 'photo-group'
      heading.textContent = group
      photos.append(heading)
    }
    const tile = document.createElement('div')
    tile.className = 'tile'
    tile.dataset.id = item.id
    tile.innerHTML =
      '<button class="thumb" draggable="true" title="' +
      (item.local ? '插入、设为封面或删除' : '插入或设为封面') + ' · ' +
      esc(name) +
      '"><img loading="lazy" draggable="false" src="' +
      esc(item.thumb) +
      '" alt="' +
      esc(name) +
      '"><span class="status-label" hidden></span></button>' +
      '<button class="pick" aria-label="选择 ' +
      esc(name) +
      '"></button><div class="thumb-title"><span>' +
      esc(name) +
      '</span><small>' +
      item.width +
      '×' +
      item.height +
      '</small></div>'
    $('.thumb', tile).ondragstart = (e) => {
      e.dataTransfer.setData('application/x-paper', JSON.stringify({ id: item.id }))
      e.dataTransfer.effectAllowed = 'copy'
    }
    $('.thumb', tile).onclick = () => photoDialog(item.id)
    $('.pick', tile).onclick = () => {
      if (selection.includes(item.id)) selection = selection.filter((i) => i !== item.id)
      else if (selection.length >= maxGroupSize) {
        toast('每组最多 ' + maxGroupSize + ' 张照片')
        return
      } else selection.push(item.id)
      choose()
    }
    photos.append(tile)
  }
  choose()
}
function insert(ids, pos) {
  if (!ids.length) return
  const groups = []
  for (let i = 0; i < ids.length; i += maxGroupSize) {
    const group = ids.slice(i, i + maxGroupSize)
    groups.push(group.map((id) => photoLine(id, { size: group.length > 1 ? 'normal' : 'wide' })).join('\n'))
  }
  editor.block(groups.join('\n\n'), pos)
  if (narrow()) desk.classList.add('no-rail')
}
$('#pair').onclick = () => {
  insert(selection)
  selection = []
  choose()
}
$('#unselect').onclick = () => {
  selection = []
  choose()
}
$('#deleteSelection').onclick = () => confirmDelete(selection)
$('#density').onclick = () => $('#photos').classList.toggle('dense')
$('#show').onclick = () => desk.classList.toggle('no-rail')
$('#hide').onclick = () => desk.classList.add('no-rail')
if (narrow()) desk.classList.add('no-rail')
function confirmDelete(ids) {
  const items = ids.map(media)
  const references = editor.rows().filter((row) => ids.includes(row.id)).length
  const cover = ids.includes(doc.fields.cover)
  modal(
    '删除本地照片',
    '<div class="stack"><div class="delete-thumbs">' +
      items.map((p) => '<img src="' + esc(p.thumb) + '" alt="' + esc(friendly(p.id)) + '">').join('') +
      '</div><p>' + items.map((p) => esc(friendly(p.id))).join('、') + '</p>' +
      '<p class="warn">将永久删除本篇草稿中的 ' + ids.length + ' 张照片及其所有尺寸。' +
      (references ? '同时移除正文中的 ' + references + ' 处引用。' : '') +
      (cover ? '同时清除封面' + (doc.fields.featured ? '并取消首页精选' : '') + '。' : '') +
      '</p><p>原始文件和已发布的照片不受影响。此操作无法撤销。</p></div>' + controls('确认删除')
  )
  $('#ok').onclick = run(async () => {
    if (batch) throw Error('请等待照片处理完成。')
    batch = true
    $('#ok').disabled = $('#cancel').disabled = $('#close').disabled = true
    try {
      await flush()
      const result = await api('delete-photos', { ...ref(), ids, removeReferences: !!references || cover })
      const scroll = paper.scrollTop
      hide()
      load(result.doc)
      paper.scrollTop = scroll
      toast(result.warning || '已删除 ' + ids.length + ' 张本地照片')
    } finally {
      batch = false
      $('#ok').disabled = $('#cancel').disabled = $('#close').disabled = false
    }
  })
}

function photoDialog(id, row) {
  const item = media(id)
  if (!item) return
  let mode = row?.size || 'wide'
  const rows = editor.rows()
  const start = row && rows.findIndex((p) => p.number === row.number) - row.index
  const group = row && rows.slice(start, start + row.count)
  const after = row && rows[start + row.count]
  const canJoin =
    after &&
    row.count + after.count <= maxGroupSize &&
    !editor.doc().sliceString(group.at(-1).to, after.from).trim()
  const grouped = row?.count > 1
  const name = friendly(id)
  modal(
    row ? '调整照片' : item.local ? '管理照片' : '插入照片',
    '<div class="stack"><img class="cover-preview" src="' +
      esc(item.src) +
      '" alt="' +
      esc(name) +
      '">' +
      '<div class="spread"><b>' +
      esc(name) +
      '</b><span class="hint">' +
      item.width +
      ' × ' +
      item.height +
      ' · ' +
      fmtBytes(item.bytes) +
      '</span></div>' +
      '<label>图片描述<input id="alt" value="' +
      esc(row?.alt ?? name) +
      '"></label>' +
      '<label>图注<input id="caption" value="' +
      esc(row?.caption || '') +
      '" placeholder="显示在照片下方，可留空"></label>' +
      (grouped
        ? ''
        : '<div class="segment">' +
          Object.keys(sizeLabel)
            .map(
              (k, i) =>
                '<button data-mode="' +
                k +
                '" aria-pressed="' +
                (mode === k) +
                '"><i data-icon="' +
                ['GalleryVertical', 'RectangleHorizontal', 'Scan'][i] +
                '"></i>' +
                sizeLabel[k] +
                '</button>'
            )
            .join('') +
          '</div>') +
      (grouped || canJoin
        ? '<label>照片组合<select id="arrange"><option value="keep">' +
          (grouped ? '组图 · 第 ' + (row.index + 1) + ' 张，共 ' + row.count + ' 张' : '单张显示') +
          '</option>' +
          (canJoin ? '<option value="join">与下方照片合为一组（共 ' + (row.count + after.count) + ' 张）</option>' : '') +
          (row.count > 2 ? '<option value="isolate">将这张照片单独成段</option>' : '') +
          (grouped ? '<option value="split">整组拆为单张</option>' : '') +
          '</select></label>' : '') +
      '</div>' +
      controls(
        row ? '应用修改' : '插入正文',
        (row
          ? '<button id="remove" class="left danger"><i data-icon="ImageOff"></i>移出正文</button>'
          : item.local ? '<button id="deletePhoto" class="left danger"><i data-icon="Trash2"></i>删除照片</button>' : '') +
          '<button id="cover" class="border">' +
          (doc.fields.cover === id ? '更新封面描述' : '设为封面') +
          '</button>'
      )
  )
  for (const b of $$('[data-mode]'))
    b.onclick = () => {
      mode = b.dataset.mode
      for (const other of $$('[data-mode]')) other.setAttribute('aria-pressed', other === b)
    }
  const values = () => ({ alt: $('#alt').value.trim() || name, caption: $('#caption').value.trim(), size: mode })
  $('#cover').onclick = () => {
    doc.fields.cover = id
    doc.fields.coverAlt = values().alt
    changed()
    hide()
    toast('已设为文章封面')
  }
  $('#ok').onclick = () => {
    const tag = photoLine(id, values())
    const arrange = $('#arrange')?.value
    hide()
    if (!row) editor.block(tag)
    else if (arrange === 'isolate') {
      editor.update(row.from, row.to, (row.index ? '\n' : '') + tag + (row.index < row.count - 1 ? '\n' : ''))
    } else if (arrange === 'join' || arrange === 'split') {
      const combined = arrange === 'join' ? rows.slice(start, start + row.count + after.count) : group
      const lines = combined.map((p) => p.number === row.number ? tag : editor.doc().sliceString(p.from, p.to))
      editor.update(group[0].from, combined.at(-1).to, lines.join(arrange === 'join' ? '\n' : '\n\n'))
    } else editor.update(row.from, row.to, tag)
    if (narrow()) desk.classList.add('no-rail')
  }
  if ($('#deletePhoto')) $('#deletePhoto').onclick = () => confirmDelete([id])
  if (row)
    $('#remove').onclick = () => {
      hide()
      editor.remove(row)
    }
}

async function addFiles(files, pos = null) {
  if (batch || !files.length) return
  const imported = []
  const photoTypes = /\.(png|jpe?g|avif|webp)$/i
  const failed = []
  batch = true
  try {
    await flush()
    $('#progress').hidden = false
    for (const [i, file] of files.entries()) {
      $('#progress').textContent = '正在处理 ' + (i + 1) + ' / ' + files.length + ' · ' + file.name
      if (!photoTypes.test(file.name) || file.size > 64 * 1024 * 1024) {
        failed.push(file.name + ' 格式不支持或超过 64 MB')
        continue
      }
      try {
        const result = await sequence(async () => {
          const params = new URLSearchParams({ ...ref(), name: file.name })
          const res = await api('import?' + params, {}, file)
          doc.rev = res.rev
          return res.item
        })
        if (!media(result.id)) doc.media.unshift(result)
        if (!imported.includes(result.id)) imported.push(result.id)
        if (i % 4 === 0 || i === files.length - 1) {
          gallery()
          counts()
        }
      } catch (e) {
        failed.push(file.name + ' · ' + e.message)
      }
    }
    if (imported.length) {
      gallery()
      counts()
      if (pos !== null) insert(imported, pos)
      toast('已导入 ' + imported.length + ' 张照片')
    }
    if (failed.length) modal('部分照片未导入', '<p>' + failed.map(esc).join('<br>') + '</p>')
  } finally {
    batch = false
    $('#progress').hidden = true
  }
}
$('#upload').onclick = () => {
  insertAt = null
  $('#files').click()
}
$('#insert').onclick = () => {
  insertAt = editor.cursor()
  $('#files').click()
}
$('#files').onchange = run(async (e) => {
  const files = [...e.target.files]
  e.target.value = ''
  await addFiles(files, insertAt)
})
const handled = (e) => e.dataTransfer.types.some((t) => t === 'Files' || t === 'application/x-paper')
const resetDrop = () => {
  desk.classList.remove('drag')
  paper.classList.remove('drop')
}
document.addEventListener(
  'dragover',
  (e) => {
    if (!handled(e)) return
    e.preventDefault()
    e.stopPropagation()
    desk.classList.add('drag')
    const onPaper = paper.contains(e.target)
    paper.classList.toggle('drop', onPaper)
    if (onPaper) {
      const point = editor.dropPoint(e)
      paper.style.setProperty('--drop-y', point.y + 'px')
      paper.style.setProperty('--drop-w', point.width + 'px')
      const bounds = paper.getBoundingClientRect()
      if (e.clientY > bounds.bottom - 34) paper.scrollTop += 14
      else if (e.clientY < bounds.top + 34) paper.scrollTop -= 14
    }
  },
  true
)
document.addEventListener('dragend', resetDrop, true)
document.addEventListener(
  'dragleave',
  (e) => {
    if (!e.relatedTarget) resetDrop()
  },
  true
)
document.addEventListener(
  'drop',
  (e) => {
    if (!handled(e)) return
    e.preventDefault()
    e.stopPropagation()
    resetDrop()
    if (dialog.open || batch) return
    const pos = paper.contains(e.target) ? editor.dropPoint(e).pos : null
    if (e.dataTransfer.files.length) {
      addFiles([...e.dataTransfer.files], pos).catch(error)
      return
    }
    if (pos === null) return
    try {
      const { id, from } = JSON.parse(e.dataTransfer.getData('application/x-paper'))
      if (!media(id)) return
      if (from !== undefined) {
        const row = editor.rows().find((r) => r.from === from && r.id === id)
        if (row) editor.move(row, pos)
      } else if (selection.includes(id)) {
        insert(selection, pos)
        selection = []
        choose()
      } else insert([id], pos)
    } catch (e) {
      error(e)
    }
  },
  true
)
paper.addEventListener(
  'paste',
  (e) => {
    if (!e.clipboardData?.files?.length) return
    e.preventDefault()
    e.stopPropagation()
    addFiles([...e.clipboardData.files], editor.cursor()).catch(error)
  },
  true
)

function showJob(job) {
  const result = job.result
  const box = $('#result')
  box.hidden = false
  box.classList.toggle('error', !!job.error)
  box.textContent = job.error || result?.message || job.message
  if (result?.warning) box.append('\n' + result.warning)
  if (result?.url) {
    const link = document.createElement('a')
    link.href = result.url
    link.target = '_blank'
    link.rel = 'noreferrer'
    link.textContent = '打开文章 ↗'
    const actions = link.cloneNode()
    actions.href = 'https://github.com/Lincoln-Zhou/Lincoln-Zhou.github.io/actions'
    actions.textContent = '查看部署进度 ↗'
    box.append(document.createElement('br'), link, '　', actions)
  }
  for (const el of $$('#content button,#content input', dialog))
    el.disabled = job.running || !!result?.url || el.dataset.locked === 'true'
  $('#close').disabled = job.running
  if (result?.url) $('#done').hidden = false
  if ($('#done')) $('#done').disabled = false
}
async function watch(job) {
  showJob(job)
  while (job.running) {
    await new Promise((ok) => setTimeout(ok, 600))
    try {
      job = (await api('status')).job
      if (!job) throw Error('编辑器已重新启动，请核对 Git 发布记录。')
      showJob(job)
    } catch (e) {
      $('#close').disabled = false
      throw e
    }
  }
  if (job.result?.url && !job.result.warning) load(await api('document', { id: job.id }))
}
async function publishDialog(pending) {
  if (batch) throw Error('请等待照片处理完成。')
  if (!pending && doc.example) {
    convert()
    return
  }
  await flush()
  if (
    !pending &&
    doc.fields.title.trim() &&
    doc.text.trim() &&
    ['slug', 'topic', 'description', 'date'].some((k) => !doc.fields[k].trim())
  ) {
    settings()
    $('#dialogError').textContent = '发布前请补全网址、主题、日期和摘要。'
    return
  }
  const info = pending ? {} : await api('summary', ref())
  const choices = info.added
    ? '<label class="choice ' +
      (!info.r2 ? 'muted' : '') +
      '"><input type="radio" name="target" value="r2" ' +
      (info.r2 ? 'checked' : 'disabled data-locked="true"') +
      '><b>Cloudflare R2</b><span>' +
      (info.r2 ? '上传到图床，验证全部图片后再推送。' : '尚未配置，在本机 .env.local 中填写图床信息。') +
      '</span></label>' +
      '<label class="choice"><input type="radio" name="target" value="pages" ' +
      (!info.r2 ? 'checked' : '') +
      '><b>GitHub Pages</b><span>将本篇使用的新 WebP 一起提交到公开仓库。</span></label>'
    : '<p>没有需要上传的新照片。已有配图沿用原来的地址。</p>'
  modal(
    '发布文章',
    '<div class="stack"><h3>' +
      esc(doc.fields.title) +
      '</h3><p>' + esc(siteHost) + '/' +
      esc(doc.fields.slug) +
      '/</p>' +
      (pending
        ? ''
        : '<p>共 ' +
          info.photos +
          ' 张照片　·　新增 ' +
          info.added +
          ' 张　·　' +
          info.files +
          ' 个文件，' +
          fmtBytes(info.bytes) +
          '</p>' +
          choices) +
      '<p class="warn">确认发布会公开这篇文章，更新 GitHub 的 astro 和 master 分支。其他草稿仍保存在本机。</p><div id="result" role="status" hidden></div></div>' +
      '<div class="actions">' +
      (pending
        ? ''
        : '<button class="border left" id="test">仅检查构建</button><button id="cancel">取消</button><button class="primary" id="go">确认发布 <i data-icon="ArrowUpRight"></i></button>') +
      '<button id="done" hidden>完成</button></div>'
  )
  $('#done').onclick = hide
  if (pending) return watch(pending)
  const start = run(async (dry) => {
    const mode = $('input[name=target]:checked')?.value || 'pages'
    $('#go').disabled = $('#test').disabled = true
    try {
      await watch((await api('publish', { ...ref(), mode, dry, confirm: dry ? 'check' : 'publish' })).job)
    } catch (e) {
      $('#go').disabled = $('#test').disabled = false
      throw e
    }
  })
  $('#test').onclick = () => start(true)
  $('#go').onclick = () => start(false)
}
$('#publish').onclick = run(() => publishDialog())
async function boot() {
  const { drafts, job, siteHost: host } = await api('state')
  siteHost = host
  const id = job?.running ? job.id : localStorage.getItem('paper.last')
  if (id) {
    try {
      load(await api('document', { id }))
    } catch {
      localStorage.removeItem('paper.last')
    }
  }
  if (!doc) await walk(drafts.length ? { id: drafts[0].id } : { example: true })
  desk.inert = $('.top').inert = false
  if (job?.running) await publishDialog(job)
  document.fonts.ready.then(autoHeight)
}
desk.inert = $('.top').inert = true
boot().catch((e) => {
  modal(
    '无法读取文章库',
    '<p>' + esc(e.message) + '</p><div class="actions"><button id="retry" class="primary">重新加载</button></div>'
  )
  $('#retry').onclick = () => location.reload()
})

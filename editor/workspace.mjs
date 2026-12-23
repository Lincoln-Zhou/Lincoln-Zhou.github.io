import { createHash, randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parse, stringify } from 'yaml'
import sharp from 'sharp'
import { createSatteriMarkdownProcessor } from '@astrojs/markdown-satteri'
import { toHtml } from 'hast-util-to-html'
import { Text } from '@codemirror/state'
import { picture, figure, photographPlugin, photoID } from '../scripts/markdown-photos.mjs'
import { maxGroupSize } from '../scripts/photo-layout.mjs'
import { pictures, removalRanges } from './photo-lines.mjs'
import { develop } from '../scripts/photos.mjs'

const uid = () => randomBytes(8).toString('hex')
const nextRoll = () => 'roll-' + randomBytes(5).toString('hex')
const digest = (s) => createHash('sha256').update(s).digest('hex')
const json = (file) => JSON.parse(readFileSync(file, 'utf8'))
const files = (dir) => (existsSync(dir) ? readdirSync(dir) : [])
const string = (value) => (typeof value === 'string' ? value : '')
const reserved =
  /^(?:tech|travel|about|privacy|404|index|cname|feed\.xml|sitemap\.xml|images|photographs|fonts|licenses|favicon\.ico|robots\.txt|con|prn|aux|nul|com[0-9]|lpt[0-9])$/i
export const rootOf = (root, id) => {
  if (!/^[a-f0-9]{16}$/.test(id)) throw Error('草稿编号无效')
  return join(root, '.drafts', 'editor', id)
}
const docPath = (root, id) => join(rootOf(root, id), 'post.json')
export const readDoc = (root, id) => json(docPath(root, id))
export function checkDoc(root, { id, rev }) {
  const d = readDoc(root, id)
  if (rev !== d.rev) throw Error('另一窗口已更改这份草稿。请先复制当前内容，再刷新页面。')
  return d
}
function storeDoc(root, doc) {
  const file = docPath(root, doc.id)
  mkdirSync(rootOf(root, doc.id), { recursive: true })
  doc.rev++
  doc.updated = Date.now()
  writeFileSync(file + '.tmp', JSON.stringify(doc, null, 2), { mode: 0o600 })
  renameSync(file + '.tmp', file)
  return doc
}
const defaults = {
  title: '',
  topic: '',
  slug: '',
  date: '',
  description: '',
  subtitle: '',
  headline: '',
  cover: '',
  coverAlt: '',
  section: 'travel',
  lang: 'zh-CN',
  featured: false
}
export function fields(v) {
  const f = {}
  for (const key in defaults)
    f[key] = string(v?.[key])
      .replace(/[\r\n\0]/g, ' ')
      .slice(0, 1200)
  f.section = v?.section === 'tech' ? 'tech' : 'travel'
  f.lang = v?.lang === 'en' ? 'en' : 'zh-CN'
  f.featured = v?.featured === true
  return f
}
function editable(doc, changes) {
  const next = { ...doc, fields: fields(changes.fields), text: string(changes.text) }
  if (doc.source) next.fields.slug = doc.fields.slug
  if (Buffer.byteLength(next.text) > 1500000) throw Error('正文超过 1.5 MB，请分篇撰写。')
  return next
}
export function saveDoc(root, data) {
  return storeDoc(root, { ...editable(checkDoc(root, data), data), published: false })
}
export function completeDoc(root, doc, plan) {
  const next = checkDoc(root, doc)
  next.source = plan.file
  next.sourceHash = digest(readFileSync(join(root, 'src/content/posts', plan.file), 'utf8'))
  for (const key of plan.keys) delete next.photos[key]
  next.album = nextRoll()
  next.published = true
  return storeDoc(root, next)
}
export function articles(root) {
  const dir = join(root, 'src/content/posts')
  return files(dir)
    .filter((n) => /\.mdx?$/.test(n))
    .map((file) => {
      const raw = readFileSync(join(dir, file), 'utf8')
      const parts = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*\r?\n([\s\S]*)$/.exec(raw)
      if (!parts) throw Error('无法读取文章信息 ' + file)
      const meta = parse(parts[1])
      return {
        file,
        meta,
        hash: digest(raw),
        text: parts[2].replace(/^\r?\n/, '').trimEnd(),
        locked: file.endsWith('.mdx')
      }
    })
    .sort((a, b) => b.meta.date.localeCompare(a.meta.date))
}
function localDocs(root) {
  return files(join(root, '.drafts/editor'))
    .filter((n) => /^[a-f0-9]{16}$/.test(n) && existsSync(docPath(root, n)))
    .map((id) => readDoc(root, id))
    .sort((a, b) => b.updated - a.updated)
}
export function library(root) {
  const drafts = localDocs(root)
    .filter((d) => !d.published)
    .map((d) => ({
      id: d.id,
      title: d.fields.title,
      date: d.fields.date,
      section: d.fields.section,
      source: d.source,
      example: d.example,
      updated: d.updated
    }))
  const posts = articles(root)
    .filter((p) => !p.meta.draft)
    .map(({ file, meta, locked }) => ({
      source: file,
      locked,
      title: meta.title,
      date: meta.date,
      section: meta.section,
      slug: meta.slug
    }))
  return { drafts, posts }
}
export function openDoc(root, { source, example, date, section } = {}) {
  const previous = library(root).drafts.find((d) => (source ? d.source === source : example && d.example))
  if (previous) return readDoc(root, previous.id)
  const id = uid()
  const d = {
    id,
    rev: 0,
    album: nextRoll(),
    photos: {},
    text: '',
    fields: { ...defaults, date: string(date), section: section === 'tech' ? 'tech' : 'travel' }
  }
  if (source) {
    const entry = articles(root).find((p) => p.file === source)
    if (!entry || entry.locked) throw Error('请选择一篇 Markdown 文章。')
    const cached = localDocs(root).find((d) => d.source === source && d.sourceHash === entry.hash)
    if (cached) return cached
    Object.assign(d, {
      source,
      sourceHash: entry.hash,
      fields: fields(entry.meta),
      text: entry.text,
      published: true
    })
  } else if (example) {
    d.example = true
    Object.assign(d.fields, {
      title: '窗边的午后',
      subtitle: 'An afternoon by the window',
      topic: '日常',
      cover: 'editorial/window',
      coverAlt: '窗边的木质书桌',
      description: '从窗边的书桌到一张小小的相纸。'
    })
    d.text =
      '午后的光从窗外斜照进来，把桌面分成明暗两半。茶杯旁边，一小块阳光正慢慢移向桌角。\n\n## 放进抽屉的时间\n\n比起在屏幕上翻看照片，我更喜欢把相纸摊在桌上。两张照片挨在一起，就有了新的顺序。\n\n![相机与相纸](photo:editorial/prints "桌上的相纸")\n![木质抽屉](photo:editorial/drawers "分门别类的抽屉")\n\n在抽屉上贴一张小小的标签，写下拍摄的日期。下次打开它时，又会想起这一天。'
  }
  return storeDoc(root, d)
}
export function convertExample(root, data) {
  const d = checkDoc(root, data)
  if (!d.example) throw Error('已是普通草稿。')
  return storeDoc(root, { ...d, example: false })
}

export function albums(root, doc) {
  const dir = join(root, 'src/content/albums')
  const all = new Map(
    files(dir)
      .filter((n) => n.endsWith('.json'))
      .map((n) => [n.slice(0, -5), json(join(dir, n))])
  )
  all.set(doc.album, { base: '/media/' + doc.id, photos: doc.photos })
  return all
}
export function present(root, d) {
  const { photos, sourceHash, ...doc } = d
  const list = []
  for (const [album, data] of albums(root, d)) {
    for (const key of Object.keys(data.photos)) {
      const photo = picture(album + '/' + key, data)
      list.push({
        id: photo.id,
        thumb: photo.thumb,
        src: photo.src,
        width: photo.width,
        height: photo.height,
        local: album === d.album,
        bytes: data.photos[key].variants.reduce((n, v) => n + v.bytes, 0)
      })
    }
  }
  list.sort(
    (a, b) =>
      Number(b.local) - Number(a.local) || Number(b.id === d.fields.cover) - Number(a.id === d.fields.cover)
  )
  return { ...doc, media: list }
}
export async function addPhoto(root, info, bytes) {
  const d = checkDoc(root, info)
  const format = (await sharp(bytes, { limitInputPixels: 150000000 }).metadata()).format
  if (!['jpeg', 'png', 'webp', 'heif', 'avif'].includes(format)) throw Error('仅支持 JPEG、PNG、WebP 或 AVIF')
  const base =
    string(info.name)
      .replace(/\.[^.]*$/, '')
      .normalize('NFC')
      .replace(/[^\p{L}\p{N}]+/gu, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 64) || 'frame'
  const fingerprint = digest(bytes)
  const duplicate = Object.keys(d.photos).find((k) => d.photos[k].fingerprint === fingerprint)
  if (duplicate) return { doc: d, key: duplicate }
  let key = base
  const taken = new Set(Object.keys(d.photos).map((n) => n.toLowerCase()))
  for (let i = 2; taken.has(key.toLowerCase()); i++) key = base + '-' + i
  const photo = await develop(join(rootOf(root, d.id), 'media'), key, bytes)
  checkDoc(root, info)
  d.photos[key] = { ...photo, fingerprint }
  d.published = false
  return { doc: storeDoc(root, d), key }
}
export function mediaPath(root, id, name) {
  const d = readDoc(root, id)
  if (!Object.values(d.photos).some((p) => p.variants.some((v) => v.file === name))) throw Error('没有这张照片')
  return join(rootOf(root, id), 'media', name)
}

export async function deletePhotos(root, info) {
  const d = checkDoc(root, info)
  const { ids } = info
  if (!Array.isArray(ids) || !ids.length || ids.length > maxGroupSize) throw Error('请选择要删除的照片。')
  const targets = new Set(ids)
  const files = new Set()
  for (const id of targets) {
    const key = string(id).split('/')[1]
    if (!photoID.test(id) || id !== d.album + '/' + key || !Object.hasOwn(d.photos, key))
      throw Error('只能删除本篇草稿中导入的本地照片。')
    for (const { file } of d.photos[key].variants) {
      if (!/^[\p{L}\p{N}_-]+-\d+-[a-f0-9]{16}\.webp$/u.test(file)) throw Error('本地照片文件名无效。')
      files.add(file)
    }
  }
  const body = Text.of(d.text.split(/\r?\n/))
  const rows = pictures(body).filter((row) => targets.has(row.id))
  const cover = targets.has(d.fields.cover)
  if ((cover || rows.length) && info.removeReferences !== true) throw Error('请先确认同时移除正文或封面引用。')
  if (cover) Object.assign(d.fields, { cover: '', coverAlt: '', featured: false })
  if (rows.length) {
    let next = body
    for (const { from, to } of removalRanges(body, rows).reverse()) next = next.replace(from, to, Text.empty)
    d.text = next.toString()
  }
  // Hand-written Markdown can reference a photo outside the lines the editor recognizes.
  const { used } = await renderPost(root, d)
  if (used.some((id) => targets.has(id))) throw Error('正文仍有这张照片的引用，请先在 Markdown 源码中移除。')
  checkDoc(root, info)
  for (const id of targets) delete d.photos[id.split('/')[1]]
  storeDoc(root, d)
  let warning = ''
  for (const file of files) {
    try {
      rmSync(join(rootOf(root, d.id), 'media', file), { force: true })
    } catch {
      warning = '已从草稿移除，部分本地文件未能清理。'
    }
  }
  return { doc: d, warning }
}

const sessions = new Map()
const renderer = await createSatteriMarkdownProcessor({
  shikiConfig: { theme: 'github-dark' },
  hastPlugins: [photographPlugin((id, ctx) => sessions.get(ctx.data.astro.frontmatter.request)(id))]
})
export async function renderPost(root, d) {
  const data = albums(root, d)
  const used = new Set()
  const resolve = (id) => {
    used.add(id)
    return picture(id, data.get(id.split('/')[0]))
  }
  const request = uid()
  sessions.set(request, resolve)
  try {
    const cover = d.fields.cover ? resolve(d.fields.cover) : null
    const { code } = await renderer.render(d.text, { frontmatter: { request } })
    if (/<img\b[^>]*\bsrc="photo:/i.test(code)) throw Error('请在照片上下各留一个空行。')
    return {
      html: code,
      cover:
        cover && d.fields.section === 'travel'
          ? toHtml(figure(cover, d.fields.coverAlt || '封面', '', 'wide'))
          : '',
      used: [...used]
    }
  } finally {
    sessions.delete(request)
  }
}
export function preview(root, body) {
  return renderPost(root, editable(readDoc(root, body.id), body))
}
export async function publication(root, d) {
  if (d.example) throw Error('示例仅在本机展示。可新建文章或先转为个人草稿。')
  const f = fields(d.fields)
  for (const k of Object.keys(f)) if (typeof f[k] === 'string') f[k] = f[k].trim()
  if (!f.title || !d.text.trim()) throw Error('请填写标题和正文。')
  if (!f.description || !f.topic) throw Error('请在文章设置中填写主题和摘要。')
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(f.date) ||
    !Number.isFinite(Date.parse(f.date)) ||
    new Date(f.date).toISOString().slice(0, 10) !== f.date
  )
    throw Error('请检查文章日期。')
  if (
    !/^[\p{L}\p{N}][\p{L}\p{N}._()-]{0,95}$/u.test(f.slug) ||
    reserved.test(f.slug) ||
    f.slug.endsWith('.') ||
    Buffer.byteLength(f.slug) > 200
  )
    throw Error('请使用有效的文章网址，建议用英文和短横线。')
  if (f.cover && !f.coverAlt) throw Error('请填写封面描述。')
  if (f.featured && !f.cover) throw Error('首页精选需要封面照片。')
  const posts = articles(root)
  const source = posts.find((p) => p.file === d.source)
  if (d.source && (!source || source.hash !== d.sourceHash || source.meta.slug !== f.slug))
    throw Error('原文已在其他位置更改。请保留这份草稿，先核对原文。')
  const file = d.source || f.date + '-' + f.slug + '.md'
  if (
    posts.some(
      (p) =>
        p.file !== d.source &&
        (p.meta.slug.toLowerCase() === f.slug.toLowerCase() || p.file.toLowerCase() === file.toLowerCase())
    )
  )
    throw Error('这个文章网址已被使用，请另取一个。')
  const { used } = await renderPost(root, d)
  const keys = used.filter((id) => id.startsWith(d.album + '/')).map((id) => id.split('/')[1])
  const photos = Object.fromEntries(keys.map((k) => {
    const { variants, exif } = d.photos[k]
    return [k, exif ? { variants, exif } : { variants }]
  }))
  const variants = Object.values(photos).flatMap((p) => p.variants)
  const meta = { ...source?.meta, ...f, draft: false }
  for (const k of ['subtitle', 'headline', 'cover', 'coverAlt']) if (!meta[k]) delete meta[k]
  const markdown = '---\n' + stringify(meta, { lineWidth: 0 }) + '---\n\n' + d.text.trimEnd() + '\n'
  return { file, markdown, keys, photos, variants, used, bytes: variants.reduce((n, v) => n + v.bytes, 0) }
}

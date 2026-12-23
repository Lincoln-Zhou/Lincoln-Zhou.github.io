import { readFileSync } from 'node:fs'
import { join } from 'node:path'

// The same syntax and renderer are used by Astro and the local split preview.
// One image per paragraph, or two on consecutive lines for a paired row.
export const photoID = /^[a-z0-9]+(?:-[a-z0-9]+)*\/[\p{L}\p{N}][\p{L}\p{N}._-]*$/u
const element = (tagName, properties, children = []) => ({ type: 'element', tagName, properties, children })
const isPhoto = (n) => n.tagName === 'img' && String(n.properties?.src).startsWith('photo:')

export function picture(id, manifest) {
  if (!photoID.test(id)) throw Error('无效照片编号 ' + id)
  const variants = manifest?.photos[id.split('/')[1]]?.variants
  if (!variants?.length) throw Error('找不到照片 ' + id)
  const url = (v) => manifest.base + '/' + encodeURIComponent(v.file)
  const full = variants.at(-1)
  return {
    id,
    width: full.width,
    height: full.height,
    full: url(full),
    thumb: url(variants[0]),
    src: url(variants.find((v) => Math.max(v.width, v.height) >= 1050) ?? full),
    srcset: variants.map((v) => url(v) + ' ' + v.width + 'w').join(', ')
  }
}
function fromDisk(id) {
  const file = join('src/content/albums', id.split('/')[0] + '.json')
  return picture(id, JSON.parse(readFileSync(file, 'utf8')))
}
export function figure(img, alt, caption, size, paired = false) {
  const { width, height, src, srcset, full, id } = img
  const sizes = paired
    ? '(max-width:620px) 92vw, min(65vw,920px)'
    : size === 'panorama'
      ? 'min(96vw,1560px)'
      : size === 'wide'
        ? 'min(92vw,1160px)'
        : 'min(87vw,710px)'
  const link = element(
    'a',
    {
      className: ['zoom'],
      href: full,
      'data-pswp-width': width,
      'data-pswp-height': height,
      'data-caption': caption || alt,
      'aria-label': '放大照片 · ' + alt
    },
    [element('img', { src, srcSet: srcset, sizes, width, height, alt, loading: 'lazy', decoding: 'async' })]
  )
  const children = [link]
  if (caption) children.push(element('figcaption', {}, [{ type: 'text', value: caption }]))
  return element(
    'figure',
    { className: ['print', size], style: '--ratio:' + width / height, 'data-photo': id },
    children
  )
}
export function photographPlugin(resolve = fromDisk) {
  return {
    name: 'journal-photographs',
    element: {
      filter: ['p'],
      visit(node, ctx) {
        if (node.tagName !== 'p' || !node.children.some(isPhoto)) return
        const photos = node.children.filter((c) => !(c.type === 'text' && !c.value.trim()) && c.tagName !== 'br')
        if (photos.length > 2 || !photos.every(isPhoto)) throw Error('每组最多两张照片，图文之间请空一行。')
        const row = photos.map((n) => {
          const { src, alt = '', title = '' } = n.properties
          const [id, mode = 'normal', ...rest] = decodeURIComponent(src.slice(6)).split('#')
          if (rest.length || !photoID.test(id) || !['normal', 'wide', 'panorama'].includes(mode))
            throw Error('请检查照片和版式 ' + src)
          return figure(resolve(id, ctx), alt, title, photos.length === 2 ? 'normal' : mode, photos.length === 2)
        })
        ctx.replaceNode(node, row.length === 2 ? element('div', { className: ['pair'] }, row) : row[0])
      }
    }
  }
}

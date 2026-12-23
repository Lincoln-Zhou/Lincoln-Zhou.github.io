import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, copyFileSync, readdirSync, statSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { parse } from 'yaml'
import { createSatteriMarkdownProcessor } from '@astrojs/markdown-satteri'
import { photographPlugin } from './markdown-photos.mjs'
import { siteOrigin as site, siteHost } from './site.mjs'

const dist = 'dist'
const read = (name) => readFileSync(join(dist, name), 'utf8')
const legacy = JSON.parse(readFileSync('tests/legacy.json', 'utf8'))
copyFileSync(join(dist, 'privacy/index.html'), join(dist, 'privacy.html'))
const feed = read('feed.xml')
const map = read('sitemap.xml')
assert.equal(read('CNAME').trim(), siteHost, 'Missing or incorrect Pages custom domain')
assert.equal(read('robots.txt').trim(), 'Sitemap: ' + site + '/sitemap.xml')
assert(feed.includes('<link rel="self" href="' + site + '/feed.xml"'), 'Incorrect feed URL')
assert(feed.includes('<id>https://lincoln-zhou.github.io/</id>'), 'Changed Atom feed ID')
function codeDigest(html) {
  const code = [...html.matchAll(/<pre\b[^>]*>([\s\S]*?)<\/pre>/g)].map(([, block]) =>
    block
      .replace(/<[^>]*>/g, '')
      .replaceAll('&lt;', '<')
      .replaceAll('&gt;', '>')
      .replaceAll('&quot;', '"')
      .replaceAll('&#39;', "'")
      .replaceAll('&amp;', '&')
      .replace(/^[ \t]+$/gm, '')
      .trim()
  )
  return createHash('sha256').update(code.join('\0')).digest('hex')
}
// Keep the Jekyll snapshot for untouched articles. For intentional edits, check the
// generated page against the revised Markdown, keeping the original permalink and Atom ID.
let processor
async function expectations(item) {
  const src = readFileSync(join('src/content/posts', item.date + '-' + item.path + '.md'), 'utf8').replaceAll(
    '\r\n',
    '\n'
  )
  if (createHash('sha256').update(src).digest('hex') === item.sourceSHA256) return { ...item, section: 'tech' }
  const [, header, markdown] = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(src)
  const meta = parse(header)
  assert.equal(meta.slug, item.path, 'Changed legacy URL')
  processor ??= await createSatteriMarkdownProcessor({
    shikiConfig: { theme: 'github-dark' },
    hastPlugins: [photographPlugin()]
  })
  const { code, metadata } = await processor.render(markdown)
  return {
    title: meta.title.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;'),
    date: meta.date,
    section: meta.section,
    blocks: code.match(/<pre\b/g)?.length ?? 0,
    codeSHA256: codeDigest(code),
    images: (code.match(/<img\b/g)?.length ?? 0) + Number(meta.section === 'travel' && !!meta.cover),
    anchors: metadata.headings.map((h) => h.slug)
  }
}
for (const item of legacy) {
  const html = read(item.path + '/index.html')
  const body = html.split('id="frames"')[1]?.split('<footer')[0]
  const expected = await expectations(item)
  assert(body, 'Missing article ' + item.path)
  assert(html.includes('>' + expected.title + '</h1>'), 'Changed legacy title ' + item.path)
  if (expected.codeSHA256) assert.equal(codeDigest(body), expected.codeSHA256, 'Changed code ' + item.path)
  assert.equal(body.match(/<pre\b/g)?.length ?? 0, expected.blocks, 'Changed code block count: ' + item.path)
  assert.equal(body.match(/<img\b/g)?.length ?? 0, expected.images, 'Changed image count: ' + item.path)
  for (const anchor of expected.anchors)
    assert(body.includes('id="' + anchor + '"'), 'Lost heading ' + item.path + '#' + anchor)
  assert(feed.includes('<id>' + item.id + '</id>'), 'Lost Atom ID ' + item.id)
  assert(html.includes('datetime="' + expected.date + '"'), 'Lost date ' + expected.date)
  const url = site + '/' + encodeURIComponent(item.path) + '/'
  assert(map.includes('<loc>' + url + '</loc>'), 'Lost sitemap URL ' + url)
  assert(feed.includes('<link rel="alternate" href="' + url + '"'), 'Lost article URL ' + url)
  assert(html.includes('data-url="' + item.id + '/"'), 'Changed Disqus URL ' + item.id)
  assert(
    read(expected.section + '/index.html').includes('href="/' + encodeURIComponent(item.path) + '/"'),
    'Unlisted article ' + item.path
  )
}
const referenced = new Set()
function check(ref, source) {
  if (!ref || ref.startsWith('#') || ref.startsWith('data:')) return
  const u = new URL(ref, new URL('/' + source, site))
  assert(u.protocol !== 'photo:', 'Place each photo or group in its own paragraph: ' + source)
  if (u.origin !== site) return
  let resolved = join(dist, decodeURIComponent(u.pathname))
  if (existsSync(resolved) && statSync(resolved).isDirectory()) resolved = join(resolved, 'index.html')
  referenced.add(resolved)
  assert(existsSync(resolved), 'Missing ' + ref + ' referenced from ' + source)
}
for (const route of [
  '/.nojekyll',
  '/404.html',
  '/about/',
  '/travel/',
  '/tech/',
  '/privacy.html',
  '/feed.xml',
  '/sitemap.xml'
])
  check(route, 'index.html')
const pages = readdirSync(dist, { recursive: true }).filter((f) => f.endsWith('.html'))
for (const page of pages) {
  const html = read(page)
  const canonical = html.match(/<link rel="canonical" href="([^"]+)"/)?.[1]
  assert(canonical?.startsWith(site + '/'), 'Incorrect canonical URL for ' + page)
  assert(html.includes('property="og:url" content="' + canonical + '"'), 'Incorrect share URL for ' + page)
  assert(!html.includes('<dialog'), 'Unexpected modal ' + page)
  assert.equal(html.match(/<h1\b/g)?.length, 1, 'Missing or duplicate title: ' + page)
  for (const m of html.matchAll(/\s(?:src|href)="([^"]+)"/g)) check(m[1], page)
  for (const m of html.matchAll(/\ssrcset="([^"]+)"/g))
    for (const part of m[1].split(',')) check(part.trim().split(' ')[0], page)
}
for (const f of readdirSync(join(dist, '_astro')).filter((f) => f.endsWith('.css'))) {
  for (const match of read('_astro/' + f).matchAll(/url\(["']?([^"')]+)/g)) check(match[1], '_astro/' + f)
}
// Remove unused derivatives from the build only. Draft-only and R2 photos stay off Pages.
const photos = join(dist, 'photographs')
if (existsSync(photos)) {
  for (const file of readdirSync(photos, { recursive: true })) {
    if (/-\d+-[a-f0-9]{16}\.webp$/.test(file) && !referenced.has(join(photos, file)))
      unlinkSync(join(photos, file))
  }
}
console.log(
  'Verified ' +
    pages.length +
    ' HTML pages, ' +
    legacy.length +
    ' legacy article URLs, headings, dates, code blocks, images, Atom IDs and local links.'
)

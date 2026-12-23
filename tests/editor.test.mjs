import { test } from 'node:test'
import { Readable } from 'node:stream'
import { makeServer } from '../editor/server.mjs'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, cpSync, mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  addPhoto,
  library,
  openDoc,
  readDoc,
  saveDoc,
  renderPost,
  publication,
  present,
  rootOf,
  convertExample
} from '../editor/workspace.mjs'
import { r2Settings } from '../editor/publish.mjs'

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'journal-draft-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  mkdirSync(join(root, 'src'))
  cpSync('src/content', join(root, 'src/content'), { recursive: true })
  return root
}
const date = '2026-12-23'
test('an edited first-run sample reopens with its layout and caption without touching the public posts', async (t) => {
  const root = fixture(t)
  const before = library(root).posts
  assert.equal(before.length, 9)
  const a = openDoc(root, { date, example: true })
  const text = '正文\n\n![电路](photo:editorial/board#panorama "桌边的电路板")\n\n' + a.text
  const b = saveDoc(root, { ...a, text })
  assert.deepEqual(
    library(root).drafts.map((d) => d.id),
    [b.id]
  )
  const next = openDoc(root, { date, example: true })
  assert.equal(next.text, text)
  const { html } = await renderPost(root, next)
  assert.match(html, /class="print panorama"/)
  assert.match(html, /<figcaption>桌边的电路板<\/figcaption>/)
  assert.match(html, /class="pair"/)
  assert.match(html, /srcset=/)
  assert.throws(() => saveDoc(root, a), /另一窗口/)
  await assert.rejects(publication(root, next), /示例/)
  const working = convertExample(root, next)
  const draft = saveDoc(root, { ...working, fields: { ...working.fields, slug: 'window' } })
  assert.equal((await publication(root, draft)).keys.length, 0)
  assert.deepEqual(library(root).posts, before)
  assert.throws(() => rootOf(root, '../public'))
})
test('a local edit keeps the existing URL and rejects external changes or duplicate new URLs', async (t) => {
  const root = fixture(t)
  const article = library(root).posts[0]
  const doc = openDoc(root, { source: article.source })
  const edit = saveDoc(root, { ...doc, text: doc.text + '\n\nHello', fields: { ...doc.fields, slug: 'changed' } })
  assert.equal(edit.fields.slug, article.slug)
  assert.equal(openDoc(root, { source: article.source }).id, edit.id)
  const copy = openDoc(root, { date })
  await assert.rejects(publication(root, { ...copy, text: edit.text, fields: edit.fields }), /已被使用/)
  await assert.rejects(
    publication(root, { ...copy, text: 'abc', fields: { ...edit.fields, slug: '../unsafe' } }),
    /网址/
  )
  const file = join(root, 'src/content/posts', article.source)
  const prior = readFileSync(file, 'utf8')
  assert.ok(!prior.endsWith('Hello'))
  writeFileSync(file, prior + '\n\nExternal change')
  await assert.rejects(publication(root, edit), /原文已/)
})
test('an import keeps only the derivatives, ignores duplicate files, and resolves only real Markdown photos', async (t) => {
  const root = fixture(t)
  const doc = openDoc(root, { date })
  const bytes = readFileSync('public/images/mbp13.jpeg')
  let { doc: d, key } = await addPhoto(root, { ...doc, name: 'A 01.jpg' }, bytes)
  assert.equal(key, 'A-01')
  assert.equal((await addPhoto(root, { ...d, name: 'B.jpg' }, bytes)).key, key)
  const item = present(root, d).media.find((i) => i.local)
  assert.ok(item.thumb.startsWith('/media/' + d.id))
  assert.equal(existsSync(join(root, 'public')), false)
  assert.equal(existsSync(join(rootOf(root, d.id), 'A 01.jpg')), false)
  assert.equal(readDoc(root, d.id).rev, d.rev)
  const text = '~~~md\n![例子](photo:album/ignored)\n~~~\n\n![飞行](photo:' + item.id + '#wide "日落")'
  const rendered = await renderPost(root, { ...d, text })
  assert.deepEqual(rendered.used, [item.id])
  assert.match(rendered.html, /print wide/)
  await assert.rejects(renderPost(root, { ...d, text: '![坏图](photo:unknown/photo)' }), /找不到/)
  await assert.rejects(renderPost(root, { ...d, text: '![图](photo:editorial/window) 同一行' }), /空一行/)
  assert.equal(JSON.stringify(present(root, d)).includes('fingerprint'), false)
  assert.ok(typeof r2Settings(root).ready === 'boolean')
})

test('the editor API accepts local files only for its own UI and blocks writes from other origins', async (t) => {
  const root = fixture(t)
  const server = await makeServer(root)
  const host = '127.0.0.1:4322'
  server.address = () => ({ port: 4322 })
  let token
  const call = (url, body, headers = {}) =>
    new Promise((resolve) => {
      const req = Readable.from(body ? [Buffer.isBuffer(body) ? body : Buffer.from(JSON.stringify(body))] : [])
      req.method = body ? 'POST' : 'GET'
      req.url = url
      req.headers = { host, origin: 'http://' + host, 'x-paper-token': token, ...headers }
      const res = {
        setHeader() {},
        writeHead(status) {
          res.status = status
        },
        end(bytes) {
          resolve({ status: res.status, output: bytes, json: () => JSON.parse(bytes) })
        }
      }
      server.emit('request', req, res)
    })
  assert.equal((await call('/api/state', {})).status, 403)
  assert.equal((await call('/', null, { host: 'other.example' })).status, 403)
  const index = await call('/')
  token = index.output.match(/name="paper-token" content="([^"]+)"/)[1]
  assert.equal((await call('/api/state', {})).json().siteHost, 'blog.lincolnzhou.us')
  assert.equal((await call('/api/open', { date }, { origin: 'https://other.example' })).status, 403)
  assert.equal((await call('/.env.local')).status, 404)
  const a = (await call('/api/open', { date })).json()
  const photo = await call(
    '/api/import?name=frame.jpg&id=' + a.id + '&rev=' + a.rev,
    readFileSync('public/images/mbp13.jpeg')
  )
  assert.equal(photo.status, 200)
  const { item, rev } = photo.json()
  const preview = await call(item.thumb)
  assert.equal(preview.status, 200)
  assert.equal(preview.output.slice(8, 12).toString(), 'WEBP')
  const text = '## 摄影\n\n![测试](photo:' + item.id + '#wide)'
  const saved = (await call('/api/save', { id: a.id, fields: a.fields, rev, text })).json()
  assert.ok(saved.rev > rev)
  assert.equal((await call('/api/state', {})).json().drafts[0].id, a.id)
  assert.equal((await call('/api/document', { id: a.id })).json().text, text)
  assert.match(
    (await call('/api/preview', { id: a.id, fields: a.fields, text })).json().html,
    /class="print wide"/
  )
  assert.equal((await call('/api/publish', { id: a.id, rev: saved.rev, dry: false, mode: 'pages' })).status, 400)
})

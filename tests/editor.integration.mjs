// Explicit end-to-end rehearsal using a new local bare Git remote and no Cloudflare account.
import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import {
  cpSync,
  symlinkSync,
  writeFileSync,
  readFileSync,
  mkdtempSync,
  mkdirSync,
  rmSync,
  existsSync
} from 'node:fs'
import { addPhoto, openDoc, saveDoc, readDoc } from '../editor/workspace.mjs'
import { publish } from '../editor/publish.mjs'
import sharp from 'sharp'
const cwd = process.cwd()
const photo = readFileSync('public/images/mbp13.jpeg')
const unused = readFileSync('public/images/mbp16.jpeg')
test('editor publishes one draft to an isolated remote and aborts both refs if R2 validation fails', async (t) => {
  const base = mkdtempSync(join(tmpdir(), 'paper-integration-'))
  t.after(() => rmSync(base, { force: true, recursive: true }))
  const remote = join(base, 'origin.git'),
    root = join(base, 'dev')
  mkdirSync(root)
  const git = (...args) =>
    execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
  git('init', '--bare', '-b', 'master', remote)
  git('init', '-b', 'astro')
  git('config', 'user.name', 'Local test')
  git('config', 'user.email', 'test@localhost')
  git('config', 'commit.gpgSign', 'false')
  git('remote', 'add', 'origin', remote)
  for (const item of [
    'public',
    'src',
    'scripts',
    'tests',
    'editor',
    'package.json',
    'package-lock.json',
    'tsconfig.json',
    'astro.config.mjs',
    '.gitignore'
  ]) {
    cpSync(join(cwd, item), join(root, item), { recursive: true })
  }
  git('add', '.')
  git('commit', '-m', 'Test source')
  git(
    'push',
    'origin',
    'HEAD:astro',
    git('commit-tree', '-m', 'Previous pages', git('write-tree', '--prefix=public/')) + ':refs/heads/master'
  )
  symlinkSync(resolve('node_modules'), join(root, 'node_modules'), 'junction')
  writeFileSync(
    join(root, '.env.local'),
    'R2_ACCOUNT_ID=' +
      'b'.repeat(32) +
      '\nR2_BUCKET=unused\nR2_ACCESS_KEY_ID=test\nR2_SECRET_ACCESS_KEY=local\nR2_PUBLIC_URL=https://img.example.org\n'
  )
  let doc = openDoc(root, { date: '2026-12-23' })
  const add = async (name, bytes) => {
    const result = await addPhoto(root, { ...doc, name }, bytes)
    doc = result.doc
    return doc.album + '/' + result.key
  }
  const tagged = await sharp(photo).withExif({
    IFD0: { Model: 'Test camera', Artist: 'Private author' },
    IFD2: { FNumber: '28/10', ExposureTime: '1/500', ISOSpeedRatings: '125', BodySerialNumber: 'Secret serial' }
  }).jpeg().toBuffer()
  const used = await add('飞机.jpg', tagged)
  await add('unused.jpg', unused)
  doc = saveDoc(root, {
    ...doc,
    fields: {
      ...doc.fields,
      title: '海岸',
      topic: '摄影',
      slug: 'coast',
      description: '沿海',
      cover: used,
      coverAlt: '测试'
    },
    text:
      '## 独立文章\n\n![照片](photo:' +
      used +
      '#panorama "飞行")\n\n![左](photo:editorial/drawers)\n![右](photo:editorial/prints)\n\n' +
      '![甲](photo:editorial/drawers)\n![乙](photo:editorial/prints)\n![丙](photo:editorial/window "窗前")'
  })
  const opts = { localOrigin: remote }
  const old = openDoc(root, { source: '2022-10-24-Download-Reddit-Saved-Posts.md' })
  const edit = saveDoc(root, {
    ...old,
    fields: { ...old.fields, title: '更新标题' },
    text: old.text + '\n\n## 附录\n\n![工作台](photo:editorial/window#wide)'
  })
  await publish(root, { ...edit, dry: true, mode: 'pages' }, () => {}, opts)
  await publish(root, { ...doc, dry: true, mode: 'pages' }, () => {}, opts)
  assert.equal(git('status', '--porcelain'), '')
  let res = await publish(root, { ...doc, dry: false, mode: 'pages' }, () => {}, opts)
  assert.equal(git('rev-parse', 'HEAD'), res.source)
  const output = git('show', 'origin/master:coast/index.html')
  assert.equal(git('show', 'origin/master:CNAME'), 'blog.lincolnzhou.us')
  assert.equal(res.url, 'https://blog.lincolnzhou.us/coast/')
  assert(output.includes('data-url="' + res.url + '"'))
  assert(git('show', 'origin/master:feed.xml').includes('<id>https://blog.lincolnzhou.us/coast</id>'))
  assert.match(output, /class="print panorama"/)
  assert.match(output, /class="pair"/)
  assert.match(output, /class="photo-set"/)
  assert.match(output, /<figcaption>窗前<\/figcaption>/)
  assert.match(output, /data-pswp-width/)
  // Only the cover and the standalone photo have EXIF. The other five do not.
  assert.equal(output.match(/data-exif=/g)?.length, 2)
  assert.equal(output.match(/1\/500 s  ·  ISO 125/g)?.length, 2)
  const album = git('show', 'origin/astro:src/content/albums/' + doc.album + '.json')
  assert.equal(JSON.parse(album).photos['飞机'].exif.camera, 'Test camera')
  assert.doesNotMatch(album + output, /Private author|Secret serial|fingerprint/)
  assert.doesNotMatch(output, /photo:roll-/)
  for (const branch of ['astro', 'master'])
    assert.doesNotMatch(git('ls-tree', '-r', '--name-only', 'origin/' + branch), /\.env\.local|unused-|\.drafts\//)
  assert.match(git('show', 'origin/master:feed.xml'), /coast/)
  doc = readDoc(root, doc.id)
  assert.ok(doc.source)
  doc = saveDoc(root, { ...doc, text: doc.text + '\n\n![新照片](photo:' + doc.album + '/unused#wide)' })
  const original = git('ls-remote', 'origin')
  const mock = {
    ...opts,
    send: async () => {},
    probe: async () => {
      throw Error('not readable')
    }
  }
  await assert.rejects(
    publish(root, { ...doc, dry: false, mode: 'r2' }, () => {}, mock),
    /not readable/
  )
  assert.equal(git('ls-remote', 'origin'), original)
  assert.equal(git('status', '--porcelain'), '')
  const sent = []
  res = await publish(root, { ...doc, dry: false, mode: 'r2' }, () => {}, {
    ...opts,
    send: async (o) => sent.push(o.Key),
    probe: async (url) => assert.match(url, /unused-/)
  })
  assert.ok(sent.length)
  assert.equal(git('show', 'origin/master:CNAME'), 'blog.lincolnzhou.us')
  assert.match(git('show', 'origin/master:coast/index.html'), /https:\/\/img.example.org\/photographs/)
  for (const branch of ['astro', 'master'])
    assert.doesNotMatch(git('ls-tree', '-r', '--name-only', 'origin/' + branch), /unused-.*\.webp/)
  assert.equal(git('status', '--porcelain'), '')
  assert.ok(existsSync(join(root, 'src/content/posts', doc.source)))
  assert.equal(git('worktree', 'list').split('\n').length, 1)
})

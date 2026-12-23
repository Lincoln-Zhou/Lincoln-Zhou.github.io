import { createServer } from 'node:http'
import { randomBytes } from 'node:crypto'
import { join, extname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { readFileSync, statSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { rolldown } from 'rolldown'
import {
  library,
  openDoc,
  readDoc,
  saveDoc,
  convertExample,
  present,
  preview,
  addPhoto,
  deletePhotos,
  mediaPath
} from './workspace.mjs'
import { r2Settings, summary, publish } from './publish.mjs'
import { siteHost } from '../scripts/site.mjs'

const dir = fileURLToPath(new URL('./ui/', import.meta.url))
const fonts = {
  'news.woff2': '@fontsource-variable/newsreader/files/newsreader-latin-wght-normal.woff2',
  'italic.woff2': '@fontsource-variable/newsreader/files/newsreader-latin-wght-italic.woff2',
  'manrope.woff2': '@fontsource-variable/manrope/files/manrope-latin-wght-normal.woff2',
  'mono.woff2': '@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-400-normal.woff2'
}
const types = {
  '.woff2': 'font/woff2',
  '.css': 'text/css',
  '.html': 'text/html',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.js': 'text/javascript'
}
async function bundle() {
  const b = await rolldown({ input: join(dir, 'app.js'), platform: 'browser' })
  try {
    return (await b.generate({ format: 'es', minify: true })).output[0].code
  } finally {
    await b.close()
  }
}
async function receive(req, limit) {
  if (Number(req.headers['content-length']) > limit) throw Error('文件过大，单张图片最多 64 MB。')
  const chunks = []
  let total = 0
  for await (const part of req) {
    total += part.length
    if (total > limit) throw Error('已超过单次请求大小限制。')
    chunks.push(part)
  }
  return Buffer.concat(chunks)
}
export async function makeServer(root) {
  const secret = randomBytes(32).toString('hex')
  const js = await bundle()
  let job = null,
    busy = false
  const server = createServer(async (req, res) => {
    const reply = (data, type = 'application/json', status = 200) => {
      res.writeHead(status, {
        'Content-Type': type + (type.includes('text') || type.includes('json') ? '; charset=utf-8' : '')
      })
      res.end(type === 'application/json' ? JSON.stringify(data) : data)
    }
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    const host = req.headers.host
    const localPort = server.address().port
    if (!['127.0.0.1:' + localPort, 'localhost:' + localPort].includes(host))
      return reply({ error: '只允许本机访问' }, undefined, 403)
    const origin = 'http://' + host
    try {
      const url = new URL(req.url, origin)
      const path = decodeURIComponent(url.pathname)
      if (path.includes('\\') || path.includes('\0') || path.split('/').includes('..')) throw Error('无效路径')
      const script = path === '/frame.html' ? "'none'" : "'self'"
      res.setHeader(
        'Content-Security-Policy',
        "default-src 'none'; script-src " +
          script +
          "; style-src 'self' 'unsafe-inline'; img-src 'self' https: data:; font-src 'self'; connect-src 'self'; frame-src " +
          script +
          '; frame-ancestors ' +
          (path === '/frame.html' ? "'self'" : "'none'") +
          "; form-action 'none'; base-uri 'none'"
      )
      if (path.startsWith('/api/')) {
        if (req.method !== 'POST' || req.headers.origin !== origin || req.headers['x-paper-token'] !== secret)
          return reply({ error: '请在本机刷新编辑器后重试。' }, undefined, 403)
        const importing = path === '/api/import'
        const body = importing
          ? {
              id: url.searchParams.get('id'),
              rev: Number(url.searchParams.get('rev')),
              name: url.searchParams.get('name')
            }
          : JSON.parse((await receive(req, 2400000)).toString())
        if (path === '/api/state') return reply({ ...library(root), siteHost, r2: r2Settings(root).ready, job })
        if (path === '/api/document') return reply(present(root, readDoc(root, body.id)))
        if (path === '/api/preview') return reply(await preview(root, body))
        if (path === '/api/status') return reply({ job })
        if (path === '/api/summary') return reply(await summary(root, body))
        if (busy || job?.running) return reply({ error: '正在处理照片或发布，请稍后再试。' }, undefined, 409)
        busy = true
        try {
          if (path === '/api/open') return reply(present(root, openDoc(root, body)))
          if (path === '/api/convert') return reply(present(root, convertExample(root, body)))
          if (path === '/api/delete-photos') {
            const { doc, warning } = await deletePhotos(root, body)
            return reply({ doc: present(root, doc), warning })
          }
          if (path === '/api/save') {
            const { rev, updated } = saveDoc(root, body)
            return reply({ rev, updated })
          }
          if (importing) {
            const { doc, key } = await addPhoto(root, body, await receive(req, 64 * 1024 * 1024))
            const item = present(root, doc).media.find((p) => p.id === doc.album + '/' + key)
            return reply({ item, rev: doc.rev })
          }
          if (path === '/api/publish') {
            if (typeof body.dry !== 'boolean' || (!body.dry && body.confirm !== 'publish'))
              throw Error('请先确认发布内容。')
            job = { id: body.id, running: true, dry: body.dry, message: '准备中' }
            publish(
              root,
              { id: body.id, rev: body.rev, dry: body.dry, mode: body.mode },
              (msg) => (job.message = msg)
            )
              .then((result) => (job.result = result))
              .catch((e) => (job.error = e.message))
              .finally(() => (job.running = false))
            return reply({ job })
          }
        } finally {
          busy = false
        }
      } else if (req.method === 'GET') {
        if (path === '/')
          return reply(readFileSync(join(dir, 'index.html'), 'utf8').replace('PAPER_TOKEN', secret), 'text/html')
        if (path === '/app.js') return reply(js, 'text/javascript')
        if (path === '/blog.css')
          return reply(
            readFileSync(join(root, 'src/styles/global.css'), 'utf8').replace(/^@import .*$/gm, ''),
            'text/css'
          )
        let file
        if (['/editor.css', '/fonts.css', '/frame.html'].includes(path)) file = join(dir, path)
        else if (path.startsWith('/type/') && Object.hasOwn(fonts, path.slice(6)))
          file = join(root, 'node_modules', fonts[path.slice(6)])
        else if (/^\/media\/[a-f0-9]{16}\/[^/]+\.webp$/.test(path))
          file = mediaPath(root, ...path.split('/').slice(2))
        else if (
          /^\/(?:sun\.svg|fonts\/[^/]+\.woff2|images\/[^/]+\.(?:jpe?g|gif|png)|photographs\/[a-z0-9-]+\/[^/]+\.webp)$/i.test(
            path
          )
        )
          file = join(root, 'public', path)
        if (file && statSync(file).isFile()) {
          if (/\.(woff2|webp)$/.test(file)) res.setHeader('Cache-Control', 'private,max-age=86400')
          return reply(await readFile(file), types[extname(file).toLowerCase()])
        }
      }
      reply({ error: '找不到资源' }, undefined, 404)
    } catch (e) {
      if (e.code === 'ENOENT') return reply({ error: '找不到草稿或文件' }, undefined, 404)
      reply({ error: e.message }, undefined, 400)
    }
  })
  return server
}
export async function start(root, port = 4322) {
  const server = await makeServer(root)
  await new Promise((ok, fail) => {
    server.once('error', fail)
    server.listen(port, '127.0.0.1', ok)
  })
  return server
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const arg = process.argv.indexOf('--port')
  const port = Number(arg < 0 ? process.env.PORT || 4322 : process.argv[arg + 1])
  const server = await start(process.cwd(), port)
  console.log(
    '\n  Lincoln Zhou · 本地编辑器   http://127.0.0.1:' + server.address().port + '/\n  按 Ctrl+C 退出\n'
  )
}

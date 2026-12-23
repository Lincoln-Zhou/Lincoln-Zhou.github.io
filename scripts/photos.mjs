import { createHash } from 'node:crypto'
import { mkdir, readdir, readFile, rename, writeFile } from 'node:fs/promises'
import { basename, dirname, extname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import sharp from 'sharp'
import { readExif } from './photo-exif.mjs'

const digest = (bytes) => createHash('sha256').update(bytes).digest('hex')
const albumName = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const keyName = /^[\p{L}\p{N}][\p{L}\p{N}._-]*$/u
function paths(root, album) {
  if (!albumName.test(album)) throw new Error('Use a lowercase album slug, e.g. japan-2026')
  return {
    manifest: join(root, 'src/content/albums', album + '.json'),
    files: join(root, 'public/photographs', album)
  }
}
async function save(file, value) {
  await mkdir(dirname(file), { recursive: true })
  await writeFile(file + '.tmp', JSON.stringify(value, null, 2) + '\n')
  await rename(file + '.tmp', file)
}

// The local editor imports one buffer at a time, without saving a copy of the original.
export async function develop(files, key, input) {
  if (!keyName.test(key)) throw new Error('Invalid photo name')
  await mkdir(files, { recursive: true })
  const raster = sharp(input, { limitInputPixels: 150000000 }).autoOrient()
  const metadata = await raster.metadata()
  const { width, height } = metadata.autoOrient
  const exif = readExif(metadata.exif)
  const longest = Math.min(2880, Math.max(width, height))
  const sizes = [480, 1280, 1920].filter((x) => x < longest * 0.94).concat(longest)
  const variants = []
  for (const size of sizes) {
    const { data, info } = await raster
      .clone()
      .resize({ width: size, height: size, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: size < 1000 ? 80 : size < 1700 ? 84 : 88, effort: 4 })
      .toBuffer({ resolveWithObject: true })
    const sha256 = digest(data)
    const name = key + '-' + size + '-' + sha256.slice(0, 16) + '.webp'
    await writeFile(join(files, name), data)
    variants.push({ file: name, width: info.width, height: info.height, bytes: data.length, sha256 })
  }
  return exif ? { variants, exif } : { variants }
}

// JPEGs exported from Lightroom are inputs only. Sharp auto-rotates and strips metadata.
export async function prepare(root, album, directory) {
  const { manifest, files } = paths(root, album)
  const inputs = (await readdir(directory, { withFileTypes: true }))
    .filter((f) => f.isFile() && /\.(jpe?g|png|webp|avif)$/i.test(f.name))
    .map((f) => f.name)
    .sort()
  if (!inputs.length) throw new Error('No JPEG, PNG, WebP or AVIF photos found')
  let previous
  try {
    previous = JSON.parse(await readFile(manifest, 'utf8'))
  } catch (e) {
    if (e.code !== 'ENOENT') throw e
  }
  const next = { base: '/photographs/' + album, photos: {} }
  const names = new Set()
  await mkdir(files, { recursive: true })
  for (const file of inputs) {
    const key = basename(file, extname(file)).normalize('NFC').replace(/\s+/g, '-')
    if (!keyName.test(key) || names.has(key.toLowerCase())) throw new Error('Invalid or duplicate name: ' + file)
    names.add(key.toLowerCase())
    next.photos[key] = await develop(files, key, join(directory, file))
  }
  for (const key of Object.keys(previous?.photos ?? {})) {
    if (!Object.hasOwn(next.photos, key))
      throw new Error('Existing image missing from input folder: ' + key + '. Use the complete album folder.')
  }
  // Caption metadata changes don't require another upload of identical WebPs.
  if (previous?.base?.startsWith('https://') && Object.entries(next.photos).every(
    ([key, p]) => JSON.stringify(p.variants) === JSON.stringify(previous.photos[key]?.variants)
  ))
    next.base = previous.base
  await save(manifest, next)
  return next
}

export async function upload(root, album, { dry = false, env = process.env, send, probe, onProgress } = {}) {
  const { files, manifest } = paths(root, album)
  const data = JSON.parse(await readFile(manifest, 'utf8'))
  const list = Object.values(data.photos).flatMap((v) => v.variants)
  if (!list.length) throw new Error('Empty album')
  const checked = async (variant) => {
    if (!keyName.test(variant.file) || !variant.file.endsWith('.webp')) throw new Error('Invalid file path')
    const bytes = await readFile(join(files, variant.file))
    if (digest(bytes) !== variant.sha256) throw new Error('Local image changed: ' + variant.file)
    return bytes
  }
  for (const item of list) await checked(item)
  if (dry) return { count: list.length, bytes: list.reduce((n, v) => n + v.bytes, 0), dry: true }
  for (const name of ['R2_ACCOUNT_ID', 'R2_BUCKET', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_PUBLIC_URL']) {
    if (!env[name]) throw new Error('Missing ' + name + ' in .env.local')
  }
  if (!/^[a-f0-9]{32}$/i.test(env.R2_ACCOUNT_ID)) throw new Error('Invalid R2 account ID')
  const host = new URL(env.R2_PUBLIC_URL)
  if (
    host.protocol !== 'https:' ||
    host.username ||
    host.password ||
    host.pathname !== '/' ||
    host.search ||
    host.hash
  )
    throw new Error('Use an HTTPS public image origin without a path')
  const base = host.origin + '/photographs/' + album
  if (!send) {
    const { S3Client, PutObjectCommand } = await import('@aws-sdk/client-s3')
    const client = new S3Client({
      region: 'auto',
      endpoint: 'https://' + env.R2_ACCOUNT_ID + '.r2.cloudflarestorage.com',
      requestChecksumCalculation: 'WHEN_REQUIRED',
      credentials: { accessKeyId: env.R2_ACCESS_KEY_ID, secretAccessKey: env.R2_SECRET_ACCESS_KEY }
    })
    send = async (input) => client.send(new PutObjectCommand(input))
  }
  probe ??= async (url, item) => {
    const response = await fetch(url, { method: 'HEAD', redirect: 'error', signal: AbortSignal.timeout(20000) })
    if (
      !response.ok ||
      !response.headers.get('content-type')?.startsWith('image/webp') ||
      (response.headers.has('content-length') && Number(response.headers.get('content-length')) !== item.bytes)
    ) {
      throw new Error('Verify public access to ' + url + ' (' + response.status + ')')
    }
  }
  let sent = 0
  for (const item of list) {
    const Key = 'photographs/' + album + '/' + item.file
    try {
      await send({
        Bucket: env.R2_BUCKET,
        Key,
        Body: await checked(item),
        ContentType: 'image/webp',
        CacheControl: 'public, max-age=31536000, immutable',
        IfNoneMatch: '*'
      })
    } catch (e) {
      if (e?.$metadata?.httpStatusCode !== 412) throw e
    }
    await probe(base + '/' + encodeURIComponent(item.file), item)
    onProgress?.(++sent, list.length)
  }
  // Never point the blog at a partially uploaded or private album.
  data.base = base
  await save(manifest, data)
  return { count: list.length, base }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const [command, album, arg, ...rest] = process.argv.slice(2)
  try {
    if (command === 'prepare' && album && arg && !rest.length) {
      const value = await prepare(process.cwd(), album, arg)
      console.log('Prepared ' + Object.keys(value.photos).length + ' photos')
      for (const [key, p] of Object.entries(value.photos))
        console.log(album + '/' + key, p.variants.reduce((n, v) => n + v.bytes, 0) + ' bytes')
    } else if (command === 'upload' && album && (!arg || arg === '--dry-run') && !rest.length) {
      console.log(await upload(process.cwd(), album, { dry: arg === '--dry-run' }))
    } else throw new Error('npm run photos -- prepare <album> <folder> | upload <album> [--dry-run]')
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}

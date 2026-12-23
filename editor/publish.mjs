import { execFile } from 'node:child_process'
import { promisify, parseEnv } from 'node:util'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { existsSync, readFileSync } from 'node:fs'
import { mkdtemp, cp, writeFile, mkdir, symlink, rm, unlink } from 'node:fs/promises'
import { upload } from '../scripts/photos.mjs'
import { siteOrigin } from '../scripts/site.mjs'
import { publication, checkDoc, rootOf, completeDoc } from './workspace.mjs'

const run = promisify(execFile)
const keys = ['R2_ACCOUNT_ID', 'R2_BUCKET', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_PUBLIC_URL']
export function r2Settings(root) {
  const file = join(root, '.env.local')
  const loaded = existsSync(file) ? parseEnv(readFileSync(file, 'utf8')) : {}
  const env = Object.fromEntries(keys.map((k) => [k, process.env[k] || loaded[k] || '']))
  let host
  try {
    host = new URL(env.R2_PUBLIC_URL)
  } catch {}
  const ready = Boolean(
    keys.every((k) => env[k]) &&
      /^[0-9a-f]{32}$/i.test(env.R2_ACCOUNT_ID) &&
      host?.protocol === 'https:' &&
      !host.username &&
      !host.password &&
      host.pathname === '/' &&
      !host.search &&
      !host.hash
  )
  return { env, ready, origin: ready ? host.origin : '' }
}

const allowed =
  /^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)Lincoln-Zhou\/Lincoln-Zhou\.github\.io(?:\.git)?\/?$/i
async function command(cwd, exe, ...args) {
  const env = { ...process.env, GIT_TERMINAL_PROMPT: '0', ASTRO_TELEMETRY_DISABLED: '1' }
  for (const k of keys) delete env[k]
  try {
    const { stdout } = await run(exe, args, {
      cwd,
      env,
      maxBuffer: 8 * 1024 * 1024,
      windowsHide: true,
      timeout: 5 * 60 * 1000
    })
    return stdout.trim()
  } catch (err) {
    const detail = String(err.stderr || err.stdout || err.message)
      .replace(/https?:\/\/[^/\s]+@/gi, 'https://')
      .trim()
    throw Error(
      (exe === 'git' ? 'Git 操作失败，请检查本机登录和分支状态。\n' : '构建未通过。\n') + detail.slice(-1600)
    )
  }
}
const git = (cwd, ...args) => command(cwd, 'git', ...args)
const clean = async (root) => {
  if ((await git(root, 'branch', '--show-current')) !== 'astro') throw Error('请在 astro 源码分支启动编辑器。')
  if (await git(root, 'status', '--porcelain'))
    throw Error('仓库有其他未提交的修改，请先处理这些修改。编辑器不会代你提交它们。')
}
const assertRemote = async (root, localOrigin) => {
  for (const args of [[], ['--push']]) {
    const urls = await git(root, 'remote', 'get-url', ...args, '--all', 'origin')
    if (localOrigin ? urls !== localOrigin : !allowed.test(urls))
      throw Error('请检查 origin，当前目标不是博客仓库。')
  }
}
export async function summary(root, data) {
  const plan = await publication(root, checkDoc(root, data))
  return {
    photos: plan.used.length,
    added: plan.keys.length,
    files: plan.variants.length,
    bytes: plan.bytes,
    r2: r2Settings(root).ready,
    filename: plan.file
  }
}

// Build exactly the selected draft in a disposable worktree. No staging in the user's checkout.
// Test transports are injected only by local integration tests, never by the HTTP request.
export async function publish(root, data, progress = () => {}, test = {}) {
  const { mode, dry } = data
  if (!['r2', 'pages'].includes(mode) || typeof dry !== 'boolean') throw Error('发布选项无效')
  progress('正在检查文章和 Git 分支')
  const d = checkDoc(root, data)
  const plan = await publication(root, d)
  const remote = mode === 'r2' && plan.keys.length > 0
  const { env, ready, origin } = r2Settings(root)
  if (remote && !ready) throw Error('R2 尚未配置完成。请检查 .env.local，或选择 GitHub Pages 存图。')
  await clean(root)
  const base = await git(root, 'rev-parse', 'HEAD')
  let previous
  if (!dry) {
    await assertRemote(root, test.localOrigin)
    await git(
      root,
      'fetch',
      'origin',
      'refs/heads/master:refs/remotes/origin/master',
      'refs/heads/astro:refs/remotes/origin/astro'
    )
    if ((await git(root, 'rev-parse', 'origin/astro')) !== base)
      throw Error('本机与远程 astro 分支不同步。请先同步源码，再重新发布。')
    previous = await git(root, 'rev-parse', 'origin/master')
    if (!(await git(root, 'show', previous + ':README.md')).includes('/tree/astro'))
      throw Error('master 的发布目录已改变，请核对仓库。')
  }
  const temp = await mkdtemp(join(tmpdir(), 'paper-editor-'))
  const project = join(temp, 'source'),
    site = join(temp, 'site')
  const works = []
  const checkout = async (dir, sha) => {
    await git(root, 'worktree', 'add', '--detach', dir, sha)
    works.push(dir)
  }
  try {
    await checkout(project, base)
    await symlink(join(root, 'node_modules'), join(project, 'node_modules'), 'junction')
    const relative = 'src/content/posts/' + plan.file
    const manifest = 'src/content/albums/' + d.album + '.json'
    const assets = 'public/photographs/' + d.album
    await writeFile(join(project, relative), plan.markdown)
    if (plan.keys.length) {
      if (existsSync(join(project, manifest))) throw Error('相册名冲突，请重新导入照片。')
      await mkdir(join(project, assets), { recursive: true })
      for (const v of plan.variants)
        await cp(join(rootOf(root, d.id), 'media', v.file), join(project, assets, v.file))
      const baseURL = (remote ? origin : '') + '/photographs/' + d.album
      await writeFile(
        join(project, manifest),
        JSON.stringify({ base: baseURL, photos: plan.photos }, null, 2) + '\n'
      )
      await upload(project, d.album, { dry: true })
    }
    progress('正在用 Astro 构建网站，检查旧文章、链接和图片')
    // Render again when only an album changed. Astro caches posts by Markdown content.
    await command(project, process.execPath, 'node_modules/astro/bin/astro.mjs', 'build', '--force')
    await command(project, process.execPath, 'scripts/verify.mjs')
    const page = join(project, 'dist', d.fields.slug.trim(), 'index.html')
    if (!existsSync(page)) throw Error('没有生成文章页，请检查网址。')
    const output = readFileSync(page, 'utf8')
    for (const k of plan.keys) {
      if (!output.includes(encodeURIComponent(plan.photos[k].variants.at(-1).file)))
        throw Error('输出页面缺少照片 ' + k)
    }
    if (dry) return { dry: true, message: '构建通过，未上传照片，也未推送 Git。' }
    await git(project, 'add', '--', relative)
    if (plan.keys.length) {
      await git(project, 'add', '--', manifest)
      if (!remote) await git(project, 'add', '-f', '--', assets)
    }
    if (await git(project, 'diff', '--cached', '--name-only'))
      await git(project, 'commit', '-m', 'Publish ' + d.fields.slug)
    const source = await git(project, 'rev-parse', 'HEAD')
    await checkout(site, previous)
    await git(site, 'rm', '-q', '-r', '--', '.')
    await cp(join(project, 'dist'), site, { recursive: true })
    await git(site, 'add', '-f', '--', '.')
    if (await git(site, 'diff', '--cached', '--name-only'))
      await git(site, 'commit', '-m', 'Publish Astro site from ' + source.slice(0, 8))
    const master = await git(site, 'rev-parse', 'HEAD')
    checkDoc(root, data)
    await clean(root)
    await assertRemote(root, test.localOrigin)
    if (remote) {
      progress('正在上传照片到 R2 并检查公开网址')
      await upload(project, d.album, {
        env,
        send: test.send,
        probe: test.probe,
        onProgress: (n, count) => progress('已验证 R2 图片 ' + n + ' / ' + count)
      })
    }
    progress('正在将源码和网页一起推送到 GitHub')
    await git(root, 'push', '--atomic', 'origin', source + ':refs/heads/astro', master + ':refs/heads/master')
    let warning = ''
    try {
      if ((await git(root, 'rev-parse', 'HEAD')) !== base) throw Error()
      await clean(root)
      await git(root, 'merge', '--ff-only', source)
      completeDoc(root, d, plan)
    } catch {
      warning = '远程推送成功，但本机有变动。请检查本机 astro 分支并同步后再继续编辑。'
    }
    return {
      source,
      master,
      warning,
      url: siteOrigin + '/' + encodeURIComponent(d.fields.slug.trim()) + '/',
      message: '已推送到 GitHub，Pages 正在部署。'
    }
  } finally {
    // Remove the dependency link first, including on Windows.
    await unlink(join(project, 'node_modules')).catch(() => {})
    for (const dir of works.reverse()) await git(root, 'worktree', 'remove', '--force', dir).catch(() => {})
    await rm(temp, { recursive: true, force: true }).catch(() => {})
  }
}

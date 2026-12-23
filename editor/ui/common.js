import {
  createElement,
  FolderOpen,
  ArrowUpRight,
  ChevronDown,
  Plus,
  Image,
  ImagePlus,
  CheckCheck,
  Settings2,
  LayoutGrid,
  PanelLeftClose,
  PanelLeft,
  GripVertical,
  X,
  Bold,
  Italic,
  Quote,
  List,
  ListOrdered,
  Code,
  Link2,
  Undo2,
  Redo2,
  Eye,
  Monitor,
  Smartphone,
  Maximize2,
  Minimize2,
  Check,
  SlidersHorizontal,
  FileText,
  PenLine,
  Trash2,
  ArrowUp,
  ArrowDown,
  Rows2,
  Columns2,
  Upload,
  ImageOff,
  BookOpen,
  GalleryVertical,
  RectangleHorizontal,
  Scan
} from 'lucide'
const icons = {
  FolderOpen,
  ArrowUpRight,
  ChevronDown,
  Plus,
  Image,
  ImagePlus,
  CheckCheck,
  Settings2,
  LayoutGrid,
  PanelLeftClose,
  PanelLeft,
  GripVertical,
  X,
  Bold,
  Italic,
  Quote,
  List,
  ListOrdered,
  Code,
  Link2,
  Undo2,
  Redo2,
  Eye,
  Monitor,
  Smartphone,
  Maximize2,
  Minimize2,
  Check,
  SlidersHorizontal,
  FileText,
  PenLine,
  Trash2,
  ArrowUp,
  ArrowDown,
  Rows2,
  Columns2,
  Upload,
  ImageOff,
  BookOpen,
  GalleryVertical,
  RectangleHorizontal,
  Scan
}
export const $ = (s, scope = document) => scope.querySelector(s)
export const $$ = (s, scope = document) => Array.from(scope.querySelectorAll(s))
export const icon = (name) => createElement(icons[name], { 'aria-hidden': 'true' })
export function decorate(scope = document) {
  for (const node of $$('[data-icon]', scope)) {
    const svg = icon(node.dataset.icon)
    if (node.getAttribute('class')) svg.setAttribute('class', node.getAttribute('class'))
    node.replaceWith(svg)
  }
  for (const node of $$('button[title]', scope))
    if (!node.textContent.trim() && !node.hasAttribute('aria-label')) node.setAttribute('aria-label', node.title)
}
export const esc = (s) =>
  String(s ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
export const sizeLabel = { normal: '正文', wide: '跨栏', panorama: '全景' }
export const friendly = (id) =>
  ({
    'editorial/window': '窗边书桌',
    'editorial/prints': '相机与相纸',
    'editorial/board': '电路板',
    'editorial/drawers': '木质抽屉'
  })[id] || id.split('/').at(-1)
export const fmtBytes = (n) => (n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.ceil(n / 1024) + ' KB')
export const today = () => {
  const d = new Date()
  return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
}
const token = $('meta[name=paper-token]').content
export async function api(path, data = {}, file) {
  const response = await fetch('/api/' + path, {
    method: 'POST',
    headers: { 'X-Paper-Token': token, 'Content-Type': file ? 'application/octet-stream' : 'application/json' },
    body: file || JSON.stringify(data)
  })
  const body = await response.json()
  if (!response.ok) throw Error(body.error || '请求未完成')
  return body
}
let timer
export function toast(message) {
  const node = $('#toast')
  node.innerText = message
  node.hidden = false
  clearTimeout(timer)
  timer = setTimeout(() => (node.hidden = true), 3100)
}
export function error(err) {
  const message = err?.message || String(err)
  if ($('#dialog').open && $('#dialogError')) {
    $('#dialogError').textContent = message
    $('#dialogError').scrollIntoView({ block: 'nearest' })
  } else toast(message)
}
export const run =
  (fn) =>
  (...args) =>
    Promise.resolve()
      .then(() => fn(...args))
      .catch(error)
export function modal(title, html) {
  const dlg = $('#dialog')
  $('#dialogHeading').textContent = title
  $('#content').innerHTML = html + '<div id="dialogError" role="alert"></div>'
  $('#content').scrollTop = 0
  decorate($('#content'))
  if (!dlg.open) dlg.showModal()
  const cancel = $('#cancel')
  if (cancel) cancel.onclick = () => dlg.close()
}

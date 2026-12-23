import DOMPurify from 'dompurify'
import { $, icon, api } from './common.js'

export function createPreview({ getDoc, photoSettings }) {
  const frame = $('#frame'),
    stage = $('#stage'),
    desk = $('#desk'),
    paper = $('#paper')
  let device = 'desktop',
    sync = true,
    sequence = 0,
    timer
  let frameDoc
  const sizing = () => {
    if (!stage.clientWidth || !stage.clientHeight) return
    const cs = getComputedStyle(stage)
    const w = stage.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)
    const h = stage.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom)
    const width = device === 'mobile' ? 390 : Math.max(850, w)
    const scale = Math.min(1, w / width)
    const height = Math.min(h / scale, device === 'mobile' ? 844 : Infinity)
    Object.assign($('#sheet').style, { width: width * scale + 'px', height: height * scale + 'px' })
    Object.assign(frame.style, { width: width + 'px', height: height + 'px', transform: 'scale(' + scale + ')' })
  }
  new ResizeObserver(sizing).observe(stage)
  const resize = (next) => {
    device = next
    desk.classList.toggle('phone', next === 'mobile')
    for (const name of ['desktop', 'mobile']) $('#' + name).setAttribute('aria-pressed', next === name)
    sizing()
  }
  const expand = () => {
    const full = desk.classList.toggle('full')
    $('#expand').replaceChildren(icon(full ? 'Minimize2' : 'Maximize2'))
    $('#expand').title = full ? '退出全屏预览' : '展开预览'
    $('#expand').setAttribute('aria-label', $('#expand').title)
    sizing()
  }
  const scroll = () => {
    if (!sync || !frameDoc) return
    const range = paper.scrollHeight - paper.clientHeight
    if (range < 2) return
    const target = frameDoc.scrollingElement
    target.scrollTop = ((target.scrollHeight - target.clientHeight) * paper.scrollTop) / range
  }
  paper.addEventListener('scroll', scroll, { passive: true })
  $('#sync').onclick = () => {
    sync = !sync
    $('#sync').setAttribute('aria-pressed', sync)
    scroll()
  }
  $('#desktop').onclick = () => resize('desktop')
  $('#mobile').onclick = () => resize('mobile')
  $('#expand').onclick = $('#openPreview').onclick = $('#closePreview').onclick = expand
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && desk.classList.contains('full') && !$('#dialog').open) expand()
  })
  const ready = () => {
    if (!frame.contentDocument?.getElementById('article') || frameDoc === frame.contentDocument) return
    frameDoc = frame.contentDocument
    frameDoc.addEventListener('click', (e) => {
      e.preventDefault()
      const figure = e.target.closest('[data-photo]')
      if (figure)
        photoSettings(figure.dataset.photo, [...frameDoc.querySelectorAll('[data-photo]')].indexOf(figure))
    })
    sizing()
    if (getDoc()) render(true)
  }
  const replace = (node, html) => {
    if (node._last === html) return
    node.innerHTML = DOMPurify.sanitize(html, {
      FORBID_TAGS: [
        'form',
        'input',
        'button',
        'select',
        'textarea',
        'audio',
        'video',
        'source',
        'object',
        'iframe',
        'style',
        'svg',
        'math'
      ],
      SANITIZE_NAMED_PROPS: true
    })
    node._last = html
  }
  const render = (immediate = false) => {
    clearTimeout(timer)
    const seq = ++sequence
    const doc = getDoc()
    if (!frameDoc || !doc) return
    const f = doc.fields,
      travel = f.section === 'travel'
    const find = (s) => $(s, frameDoc)
    const text = (s, v) => {
      find(s).textContent = v
    }
    find('#article').className = 'article ' + (travel ? 'journal' : 'technical')
    text('#heading', f.title || '文章标题')
    text('#folio', (travel ? '游记' : '技术') + (f.topic ? '　·　' + f.topic : ''))
    text('#sub', f.subtitle)
    find('#sub').style.display = f.subtitle ? '' : 'none'
    text('time', f.date.replaceAll('-', '.'))
    text('#end', travel ? '全部游记' : '全部技术文章')
    find('#heading').lang = find('.prose').lang = f.lang
    find(travel ? '#travel' : '#tech').setAttribute('aria-current', 'page')
    find(travel ? '#tech' : '#travel').removeAttribute('aria-current')
    if (immediate) frameDoc.scrollingElement.scrollTop = 0
    timer = setTimeout(
      async () => {
        try {
          const res = await api('preview', { id: doc.id, text: doc.text, fields: f })
          if (seq !== sequence) return
          const pos = frameDoc.scrollingElement.scrollTop
          const frames = find('#frames'),
            body = find('.prose')
          if (frames._cover !== res.cover) {
            for (const el of [...frames.children]) if (el !== body) el.remove()
            if (res.cover) body.insertAdjacentHTML('beforebegin', DOMPurify.sanitize(res.cover))
            frames._cover = res.cover
          }
          replace(body, res.html)
          frameDoc.scrollingElement.scrollTop = pos
          $('#issue').hidden = true
          $('#live').classList.remove('off')
        } catch (err) {
          if (seq !== sequence) return
          $('#issue').textContent = err.message
          $('#issue').hidden = false
          $('#live').classList.add('off')
        }
      },
      immediate ? 0 : 155
    )
  }
  frame.addEventListener('load', ready)
  ready()
  return { render }
}

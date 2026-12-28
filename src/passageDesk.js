import { catalogGrid, partLabel } from './catalogGrid.js'

export const timed = (w) => w.kind === 'Vídeo' || w.kind === 'Escuta'
export function jumpPosition(w, hit) {
  return Math.max(0, Number(timed(w) ? hit.position : hit.line) || 0)
}
function location(w, hit) {
  const n = Math.floor(jumpPosition(w, hit))
  return timed(w)
    ? Math.floor(n / 60) + ':' + String(n % 60).padStart(2, '0')
    : (w.kind === 'Mangá' ? 'Página ' : 'Trecho ') + (n + 1)
}
const norm = (s) => s.normalize('NFKC').toLowerCase().trim()
export function mountPassages(root, { works, settings, state, index, load, open }) {
  const model = catalogGrid(works, [], settings)
  const byId = new Map(works.map((w) => [w.id, w]))
  const labels = new Map(
    works.map((w) => [w.id, [w.title, partLabel(model.get(w.id))].filter(Boolean).join(' · ')]),
  )
  root.innerHTML = `<section class="ng-catalog ng-passages">
    <div class="ng-shelf-head"><h1>Trechos</h1><small>Busca local</small></div>
    <form class="ng-fields">
      <input type="search" placeholder="Palavra ou trecho em japonês" aria-label="Palavra ou trecho">
      <select aria-label="Origem"><option value="">Formatos</option></select>
      <input type="search" placeholder="Filtrar por título" aria-label="Filtrar por título">
      <select aria-label="Buscar em"></select>
    </form>
    <div class="ng-shelf-line"><small role="status"></small><div class="ng-spacer"></div>
      <div class="ng-pagination"><button aria-label="Página anterior">‹</button><span></span><button aria-label="Próxima página">›</button></div>
    </div>
    <div class="ng-hits"></div>
  </section>`
  const [input, title] = root.querySelectorAll('input'),
    [kind, work] = root.querySelectorAll('select')
  const results = root.querySelector('.ng-hits'),
    status = root.querySelector('[role=status]')
  const nav = root.querySelector('.ng-pagination'),
    [prev, next] = nav.querySelectorAll('button')
  for (const k of new Set(works.map((w) => w.kind))) kind.add(new Option(k, k))
  input.value = state.query || ''
  title.value = state.title || ''
  kind.value = state.kind || ''
  let timer,
    serial = 0,
    dead = false,
    options = [],
    coverage
  const present = (t) => !dead && root.isConnected && serial === t
  const limit = Math.max(2, Math.min(9, Math.floor((innerHeight - 285) / (innerWidth < 550 ? 116 : 92))))
  function sources() {
    options = works.filter(
      (w) =>
        (!kind.value || w.kind === kind.value) &&
        norm(labels.get(w.id) + ' ' + (model.get(w.id)?.family.title || '')).includes(norm(title.value)),
    )
    work.replaceChildren(new Option('Todas as obras · ' + options.length, ''))
    for (const w of options) work.add(new Option(labels.get(w.id), w.id))
    work.value = options.some((w) => w.id === state.work) ? state.work : ''
    state.work = work.value
    state.title = title.value
    state.kind = kind.value
  }
  function schedule(delay = 0, page = 0, focus = false) {
    clearTimeout(timer)
    const t = ++serial
    state.page = page
    state.query = input.value
    nav.hidden = true
    results.replaceChildren()
    status.textContent = 'Consultando índice…'
    timer = setTimeout(async () => {
      try {
        const query = input.value.trim()
        const ids = work.value ? [work.value] : options.map((w) => w.id)
        coverage ??= Promise.resolve(index()).then((rows) => new Set(rows))
        const ready = await coverage
        if (!present(t)) return
        const searchable = ids.filter((id) => ready.has(id))
        const label = searchable.length + ' de ' + ids.length + ' com texto pesquisável'
        if (!ids.length) {
          status.textContent = 'Nenhuma obra para estes filtros.'
          return
        }
        if (!searchable.length) {
          status.textContent = 'Sem índice local. Prepare o texto, as legendas ou o OCR da obra.'
          return
        }
        if (!query) {
          status.textContent = label
          return
        }
        const hits = await load(query, searchable, page * limit, limit + 1, () => present(t))
        if (!present(t)) return
        if (!hits.length && page) {
          schedule(0, 0)
          return
        }
        status.textContent =
          (hits.length ? '' : 'Nenhuma ocorrência. ') +
          label +
          (hits.skipped ? ' · Falha ao ler ' + hits.skipped + ' arquivo(s)' : '')
        prev.disabled = !page
        next.disabled = hits.length <= limit
        nav.hidden = !page && next.disabled
        nav.querySelector('span').textContent = String(page + 1)
        for (const hit of hits.slice(0, limit)) {
          const w = byId.get(hit.work)
          if (!w) continue
          const button = document.createElement('button'),
            text = document.createElement('b'),
            info = document.createElement('small')
          button.type = 'button'
          const id = JSON.stringify([w.id, hit.line, hit.position])
          button.disabled = !hit.online
          info.textContent = [
            labels.get(w.id),
            w.kind,
            location(w, hit),
            hit.online ? '' : 'Arquivo indisponível',
          ]
            .filter(Boolean)
            .join(' · ')
          text.lang = 'ja'
          const n = hit.body.indexOf(query)
          if (n < 0) text.textContent = hit.body
          else {
            const mark = document.createElement('mark')
            mark.textContent = query
            text.append(
              (n > 20 ? '…' : '') + hit.body.slice(Math.max(0, n - 20), n),
              mark,
              hit.body.slice(n + query.length, n + query.length + 55),
            )
          }
          button.append(text, info)
          button.onclick = () => {
            state.hit = id
            results.querySelector('[aria-current]')?.removeAttribute('aria-current')
            button.setAttribute('aria-current', 'true')
            open(w, jumpPosition(w, hit))
          }
          results.append(button)
          if (state.hit === id) button.setAttribute('aria-current', 'true')
        }
        if (focus)
          (results.querySelector('[aria-current]') || results.querySelector('button:enabled'))?.focus()
      } catch {
        if (!present(t)) return
        coverage = null
        status.textContent = 'Índice indisponível. Pressione Enter para tentar novamente.'
      }
    }, delay)
  }
  root.querySelector('form').onsubmit = (e) => {
    e.preventDefault()
    schedule()
  }
  input.oninput = (e) => {
    if (!e.isComposing) schedule(220)
  }
  title.oninput = (e) => {
    if (!e.isComposing) {
      sources()
      schedule(220)
    }
  }
  kind.onchange = () => {
    sources()
    schedule()
  }
  work.onchange = () => {
    state.work = work.value
    schedule()
  }
  prev.onclick = () => schedule(0, Math.max(0, state.page - 1), true)
  next.onclick = () => schedule(0, state.page + 1, true)
  sources()
  if (!state.hit) input.focus({ preventScroll: true })
  schedule(0, state.page || 0, !!state.hit)
  return () => {
    dead = true
    clearTimeout(timer)
  }
}

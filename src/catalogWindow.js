// Positions belong to a title (and, for the airing schedule, an episode).
// Indexes alone become stale after a refresh or a change to the watchlist.
export function itemId(item) {
  return item ? JSON.stringify([item.key, item.episode || 0]) : ''
}

export function pageWindow(count, position, size) {
  const width = Math.max(1, Math.trunc(size) || 1)
  const total = Math.max(0, Math.trunc(count) || 0)
  const at = Math.max(0, Math.min(total - 1, Math.trunc(position) || 0))
  const start = Math.floor(at / width) * width
  const end = Math.min(start + width, total)
  return { at, start, end, page: Math.floor(start / width), pages: Math.ceil(total / width) }
}

export function currentPage(items, cursor, width) {
  const found = cursor.id ? items.findIndex(item => itemId(item) === cursor.id) : -1
  const view = pageWindow(items.length, found < 0 ? cursor.at : found, width)
  return { ...view, items: items.slice(view.start, view.end) }
}

export function shelfWidth(width, landscape = false) {
  if (width < 480) return landscape ? 2 : 3
  if (width < 740) return landscape ? 3 : 4
  if (width < 1080) return landscape ? 4 : 5
  return landscape ? 5 : width < 1500 ? 6 : 7
}

const genresOf = item => Array.isArray(item.genres) ? item.genres : String(item.genres||'').split(/[,·|]/).map(g=>g.trim()).filter(Boolean)
export function recommend(rows, saved, profile) {
  const sources = [...rows.season, ...rows.manga, ...rows.recent]
  const watched = new Set([...profile.keys, ...saved.map(x => x.key)])
  const weights = profile.weights.size ? profile.weights :
    new Map(saved.flatMap(item => genresOf(item).map(genre => [genre, 1])))
  const unique = new Map()
  for (const item of sources) {
    if (watched.has(item.key) || unique.has(item.key)) continue
    const score = genresOf(item).reduce((sum, g) => sum + (weights.get(g) || 0), 0)
    if (score > 0) unique.set(item.key, { item, score })
  }
  return [...unique.values()].sort((a,b) => b.score - a.score).map(x => x.item)
}

// Keep the controls in place while an adjacent page is rendered. This also
// lets a keyboard user advance several pages without traversing every card.
export function pager(node, view, change) {
  const {page, pages, start, end}=view
  const active=node.contains(document.activeElement) ? document.activeElement.dataset.step : ''
  node.hidden=pages<2
  node.replaceChildren()
  if(node.hidden)return
  node.innerHTML='<button type="button" data-step="back" aria-label="Página anterior">‹</button>'+
    '<span aria-live="polite">'+(page+1)+' / '+pages+'</span>'+
    '<button type="button" data-step="next" aria-label="Próxima página">›</button>'
  const back=node.firstElementChild, next=node.lastElementChild
  back.disabled=page===0
  next.disabled=page+1===pages
  back.onclick=()=>change(start-1)
  next.onclick=()=>change(end)
  if(active){
    const target=active==='back' ? back : next
    const other=active==='back' ? next : back
    const selected=target.disabled ? other : target
    selected.focus({preventScroll:true})
  }
}

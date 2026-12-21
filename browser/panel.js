const el = (id) => document.getElementById(id)
let started = 0,
  video = ''
function display(clips) {
  el('notes').replaceChildren()
  for (const c of clips.slice(0, 25)) {
    const note = document.createElement('article')
    note.textContent = c.title + ' · ' + c.at + 's — ' + c.body
    const remove = document.createElement('button')
    remove.textContent = 'Remover'
    remove.onclick = async () => {
      const { clips: all } = await chrome.storage.local.get({ clips: [] })
      const rest = all.filter((v) => v.stamp !== c.stamp)
      await chrome.storage.local.set({ clips: rest })
      display(rest)
    }
    note.append(remove)
    el('notes').append(note)
  }
  el('out').disabled = !clips.length
}
chrome.storage.local.get({ clips: [] }).then(({ clips }) => display(clips))
async function identifyTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
  if (!tab?.url || !/^https?:/.test(tab.url)) {
    el('status').textContent =
      'Abra o painel pelo ícone da extensão nessa aba ou informe o título manualmente.'
    return
  }
  const u = new URL(tab.url)
  el('title').value = (tab.title || u.hostname).slice(0, 240)
  const h = u.hostname
  el('site').value = /(^|\.)youtube\.com$/.test(h)
    ? 'YouTube'
    : /(^|\.)netflix\.com$/.test(h)
      ? 'Netflix'
      : /(^|\.)primevideo\.com$/.test(h)
        ? 'Prime Video'
        : 'Navegador'
  video =
    el('site').value === 'YouTube' && /^[\w-]{11}$/.test(u.searchParams.get('v') || '')
      ? u.searchParams.get('v')
      : ''
  return tab
}
el('site').onchange = () => {
  video = ''
}
el('clock').onclick = () => {
  started = started ? 0 : Date.now()
  el('clock').textContent = started ? 'Cancelar cronômetro' : 'Iniciar cronômetro'
}
el('add').onclick = async () => {
  const { clips } = await chrome.storage.local.get({ clips: [] })
  const body = el('body').value.trim(),
    title = el('title').value.trim(),
    at = Number(el('at').value),
    stamp = Date.now()
  if (!body || !title || !el('at').checkValidity() || !Number.isInteger(at)) {
    el('status').textContent = 'Confira título, posição e frase.'
    return
  }
  if (clips.length >= 500) {
    el('status').textContent = 'Exporte as 500 notas e remova as importadas.'
    return
  }
  clips.unshift({
    title,
    body,
    at,
    site: el('site').value,
    stamp,
    video,
    seconds: started ? Math.min(86400, Math.floor((stamp - started) / 1000)) : 0,
  })
  await chrome.storage.local.set({ clips })
  started = 0
  el('clock').textContent = 'Iniciar cronômetro'
  el('body').value = ''
  el('status').textContent = 'Marcador salvo neste navegador.'
  display(clips)
}
el('out').onclick = async () => {
  const { clips } = await chrome.storage.local.get({ clips: [] })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(
    new Blob([JSON.stringify({ format: 'nagi-browser/1', clips })], { type: 'application/json' }),
  )
  a.download = 'nagi-marcadores.json'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}

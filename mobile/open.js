// Parse the exported data only. Never execute scripts or mount markup from a study file.
const field = document.querySelector('#file'),
  statusLine = document.querySelector('#status')
const session = document.querySelector('#session'),
  chooser = document.querySelector('#chooser')
function decode(html) {
  const line = html.match(/(?:^|\n)const pack=(\{[^\r\n]*\})\r?\nconst get=/)
  if (!line) throw Error('Abra o arquivo HTML exportado pelo Nagi.')
  const pack = JSON.parse(line[1])
  if (
    !/^[a-f0-9-]{36}$/i.test(pack.id) ||
    !Array.isArray(pack.cards) ||
    !pack.cards.length ||
    pack.cards.length > 200
  )
    throw Error('Sessão inválida.')
  for (const c of pack.cards) {
    if (
      typeof c.term !== 'string' ||
      typeof c.id !== 'string' ||
      !Array.isArray(c.examples) ||
      !c.examples.length
    )
      throw Error('Cartão incompleto.')
    for (const e of c.examples) {
      if (
        typeof e.sentence !== 'string' ||
        typeof e.target !== 'string' ||
        (e.prompt && typeof e.prompt !== 'string')
      )
        throw Error('Exemplo inválido.')
      for (const src of [e.voice, e.image, c.word])
        if (src && !/^data:(image|audio)\/[\w+.-]+;base64,/.test(src)) throw Error('Mídia inválida.')
    }
  }
  return pack
}
function storePack(mode, pack, name = 'current') {
  return new Promise((ok, fail) => {
    const open = indexedDB.open('nagi-session', 1)
    open.onupgradeneeded = () => open.result.createObjectStore('offline')
    open.onerror = () => fail(open.error)
    open.onsuccess = () => {
      const db = open.result,
        tx = db.transaction('offline', mode === 'load' ? 'readonly' : 'readwrite'),
        s = tx.objectStore('offline')
      const r = mode === 'load' ? s.get(name) : mode === 'clear' ? s.delete(name) : s.put(pack, name)
      tx.oncomplete = () => {
        db.close()
        ok(r.result)
      }
      tx.onabort = () => {
        db.close()
        fail(tx.error)
      }
    }
  })
}
function begin(pack, manual = false) {
  // Older HTML sessions may already contain embedded speech synthesis.
  for (const card of pack.cards) {
    if (card.synthetic) delete card.word
    delete card.synthetic
    for (const ex of card.examples) {
      if (ex.synth) delete ex.voice
      delete ex.synth
    }
  }
  session.hidden = false
  chooser.hidden = true
  review(pack, manual)
  if (manual) {
    document.querySelector('#out').textContent = 'Exportar cartões e respostas'
    document.querySelector('#end p').textContent =
      'Exporte os cartões e as respostas para continuar no computador.'
    document.querySelector('#remove').textContent = 'Apagar baralho local'
    document.querySelector('#change').textContent = 'Voltar ao início'
  }
  document.querySelector('#change').onclick = () => location.reload()
  document.querySelector('#remove').onclick = async () => {
    if (
      !confirm(
        manual
          ? 'Apagar todos os cartões e respostas do baralho Nagi Mobile deste aparelho? Exporte os cartões primeiro.'
          : 'Remover a sessão e as respostas deste aparelho? Salve as respostas primeiro.',
      )
    )
      return
    try {
      await storePack('clear', null, manual ? 'created' : 'current')
      localStorage.removeItem('nagi-' + pack.id)
      location.reload()
    } catch {
      document.querySelector('#message').textContent = 'Não foi possível remover a sessão local.'
    }
  }
}
field.onchange = async () => {
  const file = field.files[0]
  if (!file) return
  try {
    if (file.size > 200 * 1024 * 1024) throw Error('Exporte uma sessão menor.')
    const pack = decode(await file.text())
    try {
      await storePack('save', pack)
    } catch {
      document.querySelector('#message').textContent =
        'Salve as respostas antes de fechar. Não há espaço para guardar a sessão.'
    }
    begin(pack)
  } catch (e) {
    statusLine.textContent = e.message
    field.value = ''
  }
}
storePack('load')
  .then((pack) => {
    if (!pack || session.hidden === false) return
    const resume = document.querySelector('#resume')
    document.querySelector('#resume-info').textContent =
      pack.cards.length + (pack.cards.length === 1 ? ' cartão disponível.' : ' cartões disponíveis.')
    resume.hidden = false
    resume.onclick = () => begin(pack)
  })
  .catch(() => {})
if ('serviceWorker' in navigator)
  navigator.serviceWorker
    .register('./worker.js')
    .then(() => navigator.serviceWorker.ready)
    .then(() => {
      statusLine.textContent = 'Disponível offline neste aparelho.'
    })
    .catch(() => {
      statusLine.textContent = 'O modo offline requer HTTPS ou localhost.'
    })

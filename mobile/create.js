const byId = (id) => document.getElementById(id)
const form = byId('editor')
const library = byId('library')
let personal
function answers(pack) {
  const votes = JSON.parse(localStorage.getItem('nagi-' + pack.id) || '[]')
  if (!Array.isArray(votes) || !votes.every((vote, i) => vote.card === pack.cards[i]?.id))
    throw Error('Respostas locais inconsistentes. Preserve os dados deste aparelho.')
  return votes
}
function exportCards(pack, votes) {
  const cards = pack.cards.map(({ id, term, reading, definition, created, examples }) => ({
    id,
    term,
    reading,
    definition,
    created,
    sentence: examples[0].sentence,
  }))
  const content = JSON.stringify({ kind: 'nagi-mobile-cards', version: 1, id: pack.id, cards, votes })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([content], { type: 'application/json' }))
  a.download = 'Nagi-cartoes-' + pack.id.slice(0, 8) + '.json'
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 60000)
  byId(library.hidden || chooser.hidden ? 'message' : 'status').textContent =
    'No computador, escolha Importar cartões do celular em Revisar.'
}
function updateHome(pack) {
  personal = pack
  if (!pack?.cards.length) return
  const total = pack.cards.length,
    left = total - answers(pack).length
  byId('overview').textContent =
    total + (total === 1 ? ' cartão neste aparelho.' : ' cartões neste aparelho.')
  byId('remaining').textContent = left ? left + ' para revisar' : 'Em dia'
  byId('study').hidden = false
  byId('study').textContent = left ? 'Revisar' : 'Gerenciar'
  byId('send').hidden = false
  byId('new').classList.toggle('sub', left > 0)
}
function fields() {
  const values = new FormData(form)
  const term = values.get('term').trim()
  const sentence = values.get('sentence').trim() || term
  return {
    term,
    reading: values.get('reading').trim(),
    definition: values.get('definition').trim(),
    sentence,
  }
}
function preview() {
  const { term, sentence, definition } = fields()
  const text = byId('preview-text')
  const idx = sentence.indexOf(term)
  byId('editor-error').textContent = ''
  if (!term || idx < 0) text.textContent = sentence || '…'
  else {
    const mark = document.createElement('mark')
    mark.textContent = term
    text.replaceChildren(sentence.slice(0, idx), mark, sentence.slice(idx + term.length))
  }
  byId('preview-definition').textContent = definition
}
function edit(active) {
  library.hidden = active
  form.hidden = !active
  if (active) {
    preview()
    form.elements.term.focus()
  } else {
    form.reset()
    byId('new').focus()
  }
}
byId('new').onclick = () => edit(true)
byId('cancel').onclick = () => edit(false)
byId('open-pack').onclick = () => field.click()
byId('study').onclick = () => begin(personal, true)
byId('send').onclick = () => exportCards(personal, answers(personal))
form.oninput = preview
async function appendCard() {
  const { term, sentence, reading, definition } = fields()
  if (!term || !definition) throw Error('Preencha o termo e a definição.')
  const offset16 = sentence.indexOf(term)
  if (offset16 === -1) throw Error('Inclua o termo na frase ou deixe a frase em branco.')
  const pack = (await storePack('load', null, 'created')) || { id: crypto.randomUUID(), cards: [] }
  answers(pack)
  if (pack.cards.length >= 200)
    throw Error('O baralho chegou a 200 cartões. Exporte-o e limpe o baralho local para recomeçar.')
  const id = 'mobile:' + crypto.randomUUID()
  pack.cards.push({
    id,
    term,
    reading,
    definition,
    created: Date.now(),
    examples: [{ id, sentence, target: term, offset16, title: 'Nagi Mobile' }],
  })
  const bytes = JSON.stringify(pack)
  if (new Blob([bytes]).size > 850000)
    throw Error('Exporte o baralho e libere espaço antes de adicionar novos cartões.')
  await storePack('save', pack, 'created')
  updateHome(pack)
  edit(false)
  statusLine.textContent = 'Cartão salvo neste aparelho.'
}
form.onsubmit = async (ev) => {
  ev.preventDefault()
  byId('create').disabled = true
  byId('cancel').disabled = true
  try {
    if (navigator.locks) await navigator.locks.request('nagi-add-card', appendCard)
    else await appendCard()
  } catch (e) {
    byId('editor-error').textContent = e.message
  } finally {
    byId('cancel').disabled = false
    byId('create').disabled = false
  }
}
storePack('load', null, 'created')
  .then(updateHome)
  .catch(() => {
    statusLine.textContent = 'Não foi possível recuperar o baralho do aparelho.'
  })

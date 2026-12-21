// Manual editing and per-tab activation for the Shift dictionary.
const field = (id) => el(id).value.trim()
const status = (text) => (el('status').textContent = text)
let source,
  occurrence = 0,
  serial = 0
async function send(op, fields = {}) {
  if (!chrome.runtime?.sendNativeMessage) throw Error('Abra a extensão no Edge.')
  let result
  try {
    result = await chrome.runtime.sendNativeMessage('local.nagi.immersao', { op, ...fields })
  } catch {
    throw Error('Abra Configurações → Edge no Nagi e clique em Conectar ao Edge.')
  }
  if (result?.error) throw Error(result.error)
  return result.data
}
async function connect() {
  try {
    const decks = await send('decks')
    el('decks').replaceChildren(...decks.map(({ deck }) => new Option(deck, deck)))
    el('connect').textContent = 'Conectado'
    el('connection').textContent = ''
  } catch (e) {
    el('connection').textContent = e.message
    el('connect').textContent = 'Reconectar'
  }
}
el('connect').onclick = connect
if (chrome.runtime?.id) connect()
else el('markers').open = true

// Executed only on the active page after the user clicks "Ler legenda ou seleção".
function readPage() {
  const selected = window.getSelection()?.toString().trim()
  const player = [...document.querySelectorAll('video,audio')].sort(
    (a, b) => Number(a.paused) - Number(b.paused) || b.clientWidth - a.clientWidth,
  )[0]
  const pos = Math.floor(player?.currentTime || 0)
  const captions = [
    '.player-timedtext .player-timedtext-text-container',
    '.player-timedtext',
    '.atvwebplayersdk-captions-text',
    '.atvwebplayersdk-captions-overlay',
    '.ytp-caption-segment',
    '.vjs-text-track-cue',
    '.shaka-text-container',
  ]
  for (const selector of captions) {
    const sentence = [...document.querySelectorAll(selector)]
      .filter((node) => node.getClientRects().length)
      .map((node) => node.innerText.trim())
      .join('')
      .trim()
    if (sentence) return { sentence, selected, pos }
  }
  for (const track of player?.textTracks || []) {
    if (track.mode !== 'showing') continue
    const sentence = Array.from(
      track.activeCues || [],
      (cue) => cue.text?.replace(/<[^>]+>/g, '') || '',
    ).join('')
    if (sentence) return { sentence, selected, pos }
  }
  return { sentence: selected, selected, pos }
}
function resetEntry() {
  source = null
  serial++
  occurrence = 0
  for (const id of ['term', 'reading', 'query', 'target', 'definition']) el(id).value = ''
  el('entries').replaceChildren()
  el('saved').textContent = ''
}
el('use').onclick = async () => {
  try {
    const tab = await identifyTab()
    if (!tab || !chrome.scripting) return
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: readPage,
    })
    if (!result?.sentence) {
      status('Nenhuma legenda acessível. Selecione o texto na página ou cole a frase.')
      return
    }
    resetEntry()
    setMedia('frame', '')
    setMedia('sound', '')
    const sentence = (
      result.selected && !result.sentence.includes(result.selected) ? result.selected : result.sentence
    )
      .trim()
      .slice(0, 1400)
    el('body').value = sentence
    el('at').value = String(result.pos)
    const q = result.selected || sentence
    el('query').value = Array.from(q).slice(0, 24).join('')
    occurrence = sentence.indexOf(result.selected || '')
    await lookup()
  } catch {
    status('Abra o painel pelo ícone do Nagi nesta aba ou insira a frase manualmente.')
  }
}
function chooseEntry(item, button) {
  source = item
  el('reading').value = item.reading || item.term
  el('term').value = item.term
  el('definition').value = item.definition
  el('target').value = field('body').includes(item.surface) ? item.surface : item.term
  for (const b of el('entries').children) b.setAttribute('aria-pressed', String(b === button))
}
async function lookup() {
  const query = field('query')
  if (!query) return
  const id = ++serial
  status('Consultando…')
  el('entries').replaceChildren()
  source = null
  el('term').value = el('target').value = query
  el('reading').value = el('definition').value = ''
  try {
    const list = await send('lookup', { query })
    if (id !== serial) return
    status(list.length ? '' : 'Sem resultados. Você pode preencher os campos abaixo.')
    for (const item of list) {
      const b = document.createElement('button')
      const title = document.createElement('b')
      title.textContent = [item.term, item.reading, item.level, item.source].filter(Boolean).join(' · ')
      b.append(title, document.createTextNode(item.definition))
      b.onclick = () => chooseEntry(item, b)
      el('entries').append(b)
      if (!source) chooseEntry(item, b)
    }
    el('entries').scrollTop = 0
  } catch (e) {
    if (id === serial) status(e.message)
  }
}
el('lookup').onsubmit = (e) => {
  e.preventDefault()
  lookup()
}
function selection(prefix = false) {
  const box = el('body')
  const phrase = box.value
  const start = box.selectionStart,
    end = box.selectionEnd
  const q = phrase.slice(start, prefix ? start + 24 : end).trim()
  if (!q) return
  occurrence = start - phrase.length + phrase.trimStart().length
  el('query').value = q.slice(0, 80)
  lookup()
}
el('body').onmouseup = () => selection()
el('body').onkeydown = (e) => {
  if (
    e.key === 'Shift' &&
    !e.repeat &&
    !e.ctrlKey &&
    el('body').selectionStart === el('body').selectionEnd
  )
    selection(true)
}
el('body').oninput = () => {
  occurrence = 0
  el('saved').textContent = ''
}
el('definition').oninput = () => (source = null)

let stream, recorder, stopTimer
function setMedia(id, url) {
  const element = el(id)
  if (url) element.src = url
  else element.removeAttribute('src')
  element.hidden = !url
  el(id === 'frame' ? 'discardFrame' : 'discardSound').hidden = !url
  el('attachments').hidden = el('frame').hidden && el('sound').hidden
}
el('discardFrame').onclick = () => setMedia('frame', '')
el('discardSound').onclick = () => setMedia('sound', '')
function finish() {
  clearTimeout(stopTimer)
  if (recorder?.state === 'recording') recorder.stop()
  stream?.getTracks().forEach((track) => track.stop())
  stream = undefined
}
window.addEventListener('pagehide', finish)
el('record').onclick = async () => {
  if (stream) {
    finish()
    return
  }
  el('save').disabled = true
  el('use').disabled = true
  el('record').disabled = true
  const player = document.createElement('video')
  player.muted = true
  try {
    stream = await navigator.mediaDevices.getDisplayMedia({
      video: { displaySurface: 'browser' },
      audio: true,
      monitorTypeSurfaces: 'exclude',
      selfBrowserSurface: 'exclude',
    })
    const video = stream.getVideoTracks()[0]
    if (video.getSettings().displaySurface !== 'browser')
      throw Error('Escolha uma aba do Edge para capturar.')
    video.addEventListener('ended', finish, { once: true })
    stopTimer = setTimeout(finish, 12000)
    player.srcObject = stream
    await player.play()
    const canvas = document.createElement('canvas')
    if (!player.videoWidth || !player.videoHeight) throw Error('Imagem indisponível.')
    const ratio = Math.min(1, 1100 / player.videoWidth, 900 / player.videoHeight)
    canvas.width = player.videoWidth * ratio
    canvas.height = player.videoHeight * ratio
    canvas.getContext('2d').drawImage(player, 0, 0, canvas.width, canvas.height)
    setMedia('frame', canvas.toDataURL('image/jpeg', 0.86))
    setMedia('sound', '')
    if (!stream.getAudioTracks().length) {
      status('Imagem capturada. Para gravar o som, ative o áudio da aba no compartilhamento.')
      return
    }
    const audio = new MediaStream(stream.getAudioTracks())
    recorder = new MediaRecorder(audio, {
      mimeType: 'audio/webm;codecs=opus',
      audioBitsPerSecond: 96000,
    })
    const chunks = []
    const done = new Promise((resolve, reject) => {
      recorder.ondataavailable = (e) => {
        if (e.data.size) chunks.push(e.data)
      }
      recorder.onstop = resolve
      recorder.onerror = () => reject(Error('A gravação de áudio falhou.'))
    })
    recorder.start()
    status('Gravando até 6 segundos. Reproduza o trecho agora.')
    el('record').textContent = 'Parar gravação'
    el('record').disabled = false
    clearTimeout(stopTimer)
    stopTimer = setTimeout(finish, 6000)
    await done
    finish()
    const clip = new Blob(chunks, { type: 'audio/webm' })
    // A track can stop before the recorder receives any audio packets.
    const header = new TextDecoder().decode(await clip.slice(0, 4096).arrayBuffer())
    if (!header.includes('A_OPUS')) {
      status(
        'Imagem capturada, mas a aba não enviou áudio. Reproduza o trecho e tente novamente ou salve sem som.',
      )
      return
    }
    const url = await new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result)
      reader.onerror = () => reject(Error('Falha ao ler o áudio.'))
      reader.readAsDataURL(clip)
    })
    setMedia('sound', url)
    status(
      'Confira a prévia. Alguns serviços bloqueiam a imagem ou o som. Remova anexos vazios antes de salvar.',
    )
  } catch (e) {
    status(
      e.name === 'NotAllowedError'
        ? 'Compartilhamento cancelado ou bloqueado. Ainda é possível salvar a frase.'
        : e.message,
    )
  } finally {
    finish()
    player.srcObject = null
    recorder = undefined
    el('record').textContent = 'Capturar aba'
    el('record').disabled = el('save').disabled = el('use').disabled = false
  }
}
el('save').onclick = async () => {
  const sentence = field('body'),
    target = field('target') || field('term'),
    term = field('term')
  const offset16 = sentence.startsWith(target, occurrence) ? occurrence : sentence.indexOf(target)
  const message = el('saved')
  if (
    !sentence ||
    !term ||
    !field('reading') ||
    !field('definition') ||
    !field('deck') ||
    !field('title') ||
    !el('at').checkValidity()
  ) {
    message.textContent = 'Preencha obra, posição, frase, termo, leitura, definição e baralho.'
    return
  }
  if (offset16 < 0) {
    message.textContent = 'O trecho destacado precisa aparecer na frase.'
    return
  }
  el('save').disabled = el('record').disabled = true
  message.textContent = 'Salvando…'
  try {
    const result = await send('capture', {
      sentence,
      term,
      reading: field('reading'),
      definition: field('definition'),
      site: field('site'),
      title: field('title'),
      deck: field('deck'),
      target,
      offset16,
      pos: Number(field('at')),
      source: source?.source || 'Pessoal',
      ref: source?.ref || '',
      image: el('frame').getAttribute('src') || '',
      recording: el('sound').getAttribute('src') || '',
    })
    message.textContent = result.duplicate
      ? 'Este exemplo já existe.'
      : result.created
        ? 'Cartão salvo no Nagi.'
        : 'Exemplo adicionado ao cartão.'
  } catch (e) {
    message.textContent = e.message
  } finally {
    el('save').disabled = el('record').disabled = false
  }
}

// Use activeTab only. No persistent access to all websites or background injection.
function shiftState(enabled) {
  el('shift').setAttribute('aria-pressed', String(enabled))
  el('shift').textContent = enabled ? 'Desativar Shift nesta aba' : 'Ativar Shift nesta aba'
}
async function updateQuick(toggle = false) {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
  if (!tab?.id) return
  const sendTab = (action) =>
    chrome.tabs.sendMessage(
      tab.id,
      {
        channel: 'nagi-panel',
        action,
        media: el('autoMedia').checked,
        deck: field('deck') || 'Imersão',
      },
      { frameId: 0 },
    )
  let enabled = !!(await sendTab('status').catch(() => null))?.enabled
  if (toggle) {
    if (!enabled)
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['hover.js'] })
    enabled = (await sendTab(enabled ? 'disable' : 'enable')).enabled
  } else if (enabled) await sendTab('options')
  shiftState(enabled)
}
if (chrome.tabs?.sendMessage && chrome.runtime?.id) {
  el('shift').onclick = async () => {
    el('shift').disabled = true
    try {
      await updateQuick(true)
      status('')
    } catch {
      status('Nesta aba, clique no ícone do Nagi e tente novamente. Use uma página comum do navegador.')
    } finally {
      el('shift').disabled = false
    }
  }
  const refreshQuick = () => updateQuick().catch(() => shiftState(false))
  const savePreferences = async () => {
    await chrome.storage.local.set({
      quickDeck: field('deck') || 'Imersão',
      quickMedia: el('autoMedia').checked,
    })
    refreshQuick()
  }
  el('deck').addEventListener('change', savePreferences)
  el('autoMedia').onchange = savePreferences
  chrome.storage.local.get({ quickDeck: 'Imersão', quickMedia: true }).then((v) => {
    el('deck').value = v.quickDeck
    el('autoMedia').checked = v.quickMedia
    refreshQuick()
  })
  chrome.tabs.onActivated.addListener(refreshQuick)
  chrome.tabs.onUpdated.addListener((_id, change) => {
    if (change.status === 'complete') refreshQuick()
  })
} else el('quick').hidden = true

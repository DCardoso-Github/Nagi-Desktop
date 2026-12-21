// Isolated world, installed only on the page the user selects in the panel.
;(() => {
  if (globalThis.__nagiHover) return
  globalThis.__nagiHover = true
  let enabled = false,
    media = false,
    deck = 'Imersão',
    mouse,
    active,
    host,
    timer,
    buffer
  const captions = [
    '.player-timedtext-text-container',
    '.player-timedtext',
    '.atvwebplayersdk-captions-text',
    '.atvwebplayersdk-captions-overlay',
    '.ytp-caption-segment',
    '.vjs-text-track-cue',
    '.shaka-text-container',
  ]
  const player = () =>
    [...document.querySelectorAll('video,audio')].sort(
      (a, b) => Number(a.paused) - Number(b.paused) || b.clientWidth - a.clientWidth,
    )[0]
  const inside = (r, x, y) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom
  const jp = /[\p{Script=Han}\p{Script=Katakana}\p{Script=Hiragana}ー々]/u
  const message = async (request) => {
    const r = await chrome.runtime.sendMessage({ channel: 'nagi-hover', request })
    if (!r || r.error) throw Error(r?.error || 'Não foi possível conectar ao Nagi.')
    return r.data
  }
  // Captions often have pointer-events:none. Hit-test their text ranges directly,
  // including the last half of a glyph and captions split over multiple spans.
  function at(node, x, y) {
    if (
      node.nodeType !== Node.TEXT_NODE ||
      !node.data ||
      node.parentElement?.closest('rt,script,style,textarea,[contenteditable=true]')
    )
      return
    const range = document.createRange()
    range.selectNodeContents(node)
    if (![...range.getClientRects()].some((r) => inside(r, x, y))) return
    let start = 0,
      end = node.length
    while (end - start > 1) {
      const mid = (start + end) >> 1
      range.setStart(node, start)
      range.setEnd(node, mid)
      if ([...range.getClientRects()].some((r) => inside(r, x, y))) end = mid
      else start = mid
    }
    if (start && /[\uDC00-\uDFFF]/.test(node.data[start])) start--
    return { node, start }
  }
  function textAt(x, y) {
    for (const selector of captions) {
      const lines = [...document.querySelectorAll(selector)].filter((n) => n.getClientRects().length)
      for (const line of lines) {
        if (!inside(line.getBoundingClientRect(), x, y)) continue
        const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT)
        while (walker.nextNode()) {
          const hit = at(walker.currentNode, x, y)
          if (hit) return context(hit, lines)
        }
      }
    }
    const point = document.caretPositionFromPoint?.(x, y)
    const node = point?.offsetNode || document.caretRangeFromPoint?.(x, y)?.startContainer
    if (node) {
      const hit = at(node, x, y)
      if (hit) {
        const parent =
          node.parentElement.closest('p,li,h1,h2,h3,blockquote,td,div,article,body') ||
          node.parentElement
        return context(hit, [parent])
      }
    }
    const selected = String(getSelection()).trim().slice(0, 1400)
    if (jp.test(selected)) return { sentence: selected, offset16: 0 }
    const v = player()
    if (v && inside(v.getBoundingClientRect(), x, y)) {
      for (const track of v.textTracks || []) {
        if (track.mode !== 'showing') continue
        const sentence = Array.from(
          track.activeCues || [],
          (cue) => cue.text?.replace(/<[^>]+>/g, '') || '',
        )
          .join('')
          .trim()
          .slice(0, 1400)
        if (jp.test(sentence)) return { sentence, offset16: sentence.search(jp), cue: true }
      }
    }
  }
  function context({ node, start }, lines) {
    let text = '',
      offset = -1
    for (const line of lines) {
      const walk = document.createTreeWalker(line, NodeFilter.SHOW_TEXT)
      while (walk.nextNode()) {
        const n = walk.currentNode
        if (n.parentElement?.closest('rt,script,style,textarea,[hidden]')) continue
        if (n === node) offset = text.length + start
        text += n.data
        if (offset >= 0 && text.length > offset + 700) break
      }
    }
    if (offset < 0 || !jp.test(String.fromCodePoint(text.codePointAt(offset)))) return
    const before = text
      .slice(Math.max(0, offset - 600), offset)
      .split(/[。！？!?\n]/)
      .pop()
      .trimStart()
    const after = text
      .slice(offset, offset + 700)
      .match(/^[^。！？!?\n]*[。！？!?]?/)[0]
      .trimEnd()
    return { sentence: before + after, offset16: before.length }
  }
  function frame(v) {
    if (!v?.videoWidth || v.mediaKeys) return ''
    try {
      const scale = Math.min(1, 1080 / v.videoWidth, 800 / v.videoHeight)
      const c = document.createElement('canvas')
      c.width = v.videoWidth * scale
      c.height = v.videoHeight * scale
      c.getContext('2d').drawImage(v, 0, 0, c.width, c.height)
      return c.toDataURL('image/jpeg', 0.85)
    } catch {
      return ''
    }
  }
  // Overlap two short recordings so the selected clip has its own playable WebM header.
  // Use only audio exposed by the player, never the microphone or another tab.
  function clearBuffer() {
    if (!buffer) return
    for (const r of buffer.clips) if (r.state !== 'inactive') r.stop()
    for (const t of buffer.stream.getTracks()) t.stop()
    buffer = undefined
  }
  function sample() {
    const v = player()
    if (!enabled || !media || document.hidden || !v?.captureStream || v.mediaKeys || v.ended)
      return clearBuffer()
    if (buffer && (v !== buffer.v || buffer.src !== v.currentSrc || v.seeking || !buffer.stream.active))
      clearBuffer()
    if (v.paused || v.seeking || v.readyState < 2) return
    try {
      if (!buffer) {
        const stream = v.captureStream()
        for (const t of stream.getVideoTracks()) t.stop()
        const tracks = stream.getAudioTracks()
        if (!tracks.length) return
        buffer = { v, src: v.currentSrc, stream: new MediaStream(tracks), clips: [] }
      }
      const b = buffer
      for (const r of b.clips)
        if (
          v.currentTime - r.from >= 5.6 ||
          v.currentTime < r.from ||
          performance.now() - r.time >= 5700
        )
          r.stop()
      b.clips = b.clips.filter((r) => r.state !== 'inactive')
      if (b.clips.length && performance.now() - b.clips.at(-1).time < 2600) return
      const r = new MediaRecorder(b.stream, {
        mimeType: 'audio/webm;codecs=opus',
        audioBitsPerSecond: 96000,
      })
      r.from = v.currentTime
      r.time = performance.now()
      r.start()
      b.clips.push(r)
    } catch {
      clearBuffer()
    }
  }
  function clip(v) {
    if (!buffer || buffer.v !== v || buffer.src !== v.currentSrc || v.mediaKeys || v.seeking) return ''
    const r = buffer.clips.find(
      (r) => r.state !== 'inactive' && v.currentTime - r.from > 0.1 && v.currentTime - r.from < 6.5,
    )
    if (!r) return ''
    buffer.clips = buffer.clips.filter((c) => c !== r)
    return new Promise((resolve) => {
      const timer = setTimeout(() => resolve(''), 2200)
      r.ondataavailable = async (e) => {
        const blob = e.data
        if (
          blob.size < 500 ||
          blob.size > 2800000 ||
          !(await blob.slice(0, 4096).text()).includes('A_OPUS')
        )
          return resolve('')
        const reader = new FileReader()
        reader.onload = () => {
          clearTimeout(timer)
          resolve(reader.result)
        }
        reader.onerror = () => resolve('')
        reader.readAsDataURL(new Blob([blob], { type: 'audio/webm' }))
      }
      r.stop()
    })
  }
  function close() {
    active = null
    host?.remove()
    host = null
  }
  function el(tag, text, cls) {
    const node = document.createElement(tag)
    if (text) node.textContent = text
    if (cls) node.className = cls
    return node
  }
  function button(label, click, cls) {
    const b = el('button', label, cls)
    b.type = 'button'
    b.onclick = (e) => {
      if (e.isTrusted) click()
    }
    return b
  }
  function draw(state) {
    if (state !== active) return
    const { box, entries, index } = state,
      item = entries[index]
    box.replaceChildren()
    const top = el('header')
    top.append(el('strong', 'Nagi'), el('span', deck), button('×', close, 'exit'))
    box.append(top)
    const sentence = el('div', null, 'sentence')
    sentence.lang = 'ja'
    const { offset16: p, sentence: s } = state
    const length = item?.surface?.length || item?.term?.length || 1
    sentence.append(s.slice(0, p), el('mark', s.slice(p, p + length)), s.slice(p + length))
    if (state.cue) {
      sentence.replaceChildren()
      let i = 0
      for (const char of s) {
        const pos = i
        sentence.append(
          button(
            char,
            () => {
              state.offset16 = pos
              lookup(state)
            },
            i === p ? 'accent' : '',
          ),
        )
        i += char.length
      }
    }
    box.append(sentence)
    if (item) {
      const title = el('div', null, 'word')
      title.append(el('b', item.term), el('span', item.reading), el('small', item.level))
      box.append(title)
      const list = el('div', null, 'list')
      for (const [i, entry] of entries.entries()) {
        const b = button('', () => {
          state.index = i
          state.info = ''
          draw(state)
        })
        b.lang = 'ja'
        b.setAttribute('aria-pressed', String(i === index))
        b.append(el('small', entry.source + ' · ' + entry.term), el('div', entry.definition))
        list.append(b)
      }
      box.append(list)
      const chosen = list.children[index]
      if (index) list.scrollTop = chosen.offsetTop - list.children[0].offsetTop
      if (media && state.video) {
        const labels = [state.image ? 'Imagem' : '', state.audio ? 'Áudio recente' : ''].filter(Boolean)
        if (labels.length) {
          const line = el('label', labels.join(' + '))
          const check = el('input')
          check.type = 'checkbox'
          check.checked = state.attach
          check.onchange = () => {
            state.attach = check.checked
          }
          line.prepend(check)
          box.append(line)
        } else
          box.append(el('small', 'Mídia indisponível neste trecho. O cartão pode ser salvo com texto.'))
      }
      const save = button('Criar cartão   ·   Enter', () => saveQuick(state), 'save')
      save.disabled = state.busy || state.saved
      box.append(save)
    }
    if (state.info) box.append(el('div', state.info, 'info'))
    const { x, y } = state
    const h = box.offsetHeight
    host.style.setProperty(
      'left',
      Math.max(6, Math.min(x - 32, innerWidth - box.offsetWidth - 8)) + 'px',
      'important',
    )
    host.style.setProperty(
      'top',
      Math.max(6, Math.min(y + 30 + h < innerHeight ? y + 30 : y - 26 - h, innerHeight - h - 8)) + 'px',
      'important',
    )
  }
  async function lookup(state) {
    const offset = state.offset16
    state.entries = []
    state.index = 0
    state.info = 'Consultando…'
    draw(state)
    try {
      const query = Array.from(state.sentence.slice(offset)).slice(0, 24).join('')
      const result = await message({ op: 'lookup', query })
      if (state !== active || offset !== state.offset16) return
      state.entries = result.filter((e) => query.startsWith(e.surface || e.term))
      state.info = state.entries.length ? '' : 'Nenhum verbete para esta posição.'
    } catch (e) {
      state.info = e.message
    }
    draw(state)
  }
  async function saveQuick(state) {
    const item = state.entries[state.index]
    if (!item || state.busy || state.saved || state !== active) return
    state.busy = true
    state.info = 'Salvando…'
    draw(state)
    try {
      const site = /(^|\.)youtube\.com$/.test(location.hostname)
        ? 'YouTube'
        : /(^|\.)netflix\.com$/.test(location.hostname)
          ? 'Netflix'
          : /(^|\.)primevideo\.com$/.test(location.hostname)
            ? 'Prime Video'
            : 'Navegador'
      const result = await message({
        op: 'capture',
        site,
        deck,
        title: state.title,
        pos: state.pos,
        term: item.term,
        reading: item.reading || item.term,
        source: item.source || 'Pessoal',
        ref: item.ref || '',
        definition: item.definition,
        target: item.surface || item.term,
        offset16: state.offset16,
        sentence: state.sentence,
        image: state.attach ? state.image : '',
        recording: state.attach ? await state.audio : '',
      })
      state.saved = true
      state.info = result.duplicate
        ? 'Este exemplo já existe.'
        : result.created
          ? 'Cartão salvo no Nagi.'
          : 'Exemplo adicionado ao cartão.'
      setTimeout(() => {
        if (active === state) close()
      }, 1600)
    } catch (e) {
      state.info = e.message
    }
    state.busy = false
    draw(state)
  }
  function open(point, hit) {
    close()
    host = el('div')
    host.style.cssText =
      'all:initial!important;position:fixed!important;z-index:2147483647!important;display:block!important;'
    const shadow = host.attachShadow({ mode: 'closed' })
    const box = el('section')
    box.setAttribute('role', 'dialog')
    box.setAttribute('aria-label', 'Dicionário Nagi')
    shadow.append(el('style', styles), box)
    ;(document.fullscreenElement || document.documentElement).append(host)
    const v = player()
    const state = (active = {
      ...point,
      ...hit,
      box,
      video: !!v,
      attach: media,
      pos: Math.floor(v?.currentTime || 0),
      title: document.title.trim().slice(0, 240) || location.hostname,
      image: media ? frame(v) : '',
      audio: media ? clip(v) : '',
    })
    lookup(state)
  }
  function keys(e) {
    if (
      !enabled ||
      !e.isTrusted ||
      e.isComposing ||
      e.ctrlKey ||
      e.metaKey ||
      e.altKey ||
      e.target?.closest?.('input,select,textarea,[contenteditable=true],[role=textbox]')
    )
      return
    if (e.key === 'Shift' && mouse && !e.repeat && !active?.busy && e.target !== host) {
      const hit = textAt(mouse.x, mouse.y)
      if (hit) open(mouse, hit)
      return
    }
    if (!active || !['Escape', 'Enter', 'ArrowDown', 'ArrowUp'].includes(e.key)) return
    e.preventDefault()
    e.stopImmediatePropagation()
    if (e.key === 'Escape') return close()
    if (active.busy || active.saved || !active.entries.length) return
    if (e.key === 'Enter') {
      if (!e.repeat) saveQuick(active)
      return
    }
    active.index =
      (active.index + (e.key === 'ArrowDown' ? 1 : -1) + active.entries.length) % active.entries.length
    draw(active)
  }
  function configure(msg) {
    enabled = msg.action !== 'disable' && (enabled || msg.action === 'enable')
    media = enabled && !!msg.media
    deck = msg.deck || 'Imersão'
    clearInterval(timer)
    close()
    clearBuffer()
    if (media) {
      sample()
      timer = setInterval(sample, 240)
    }
  }
  chrome.runtime.onMessage.addListener((msg, sender, reply) => {
    if (sender.id !== chrome.runtime.id || msg?.channel !== 'nagi-panel') return
    if (msg.action !== 'status') configure(msg)
    reply({ enabled })
  })
  window.addEventListener(
    'pointermove',
    (e) => {
      if (enabled && e.isTrusted && e.target !== host) mouse = { x: e.clientX, y: e.clientY }
    },
    true,
  )
  window.addEventListener(
    'pointerdown',
    (e) => {
      if (active && e.target !== host) close()
    },
    true,
  )
  window.addEventListener('keydown', keys, true)
  window.addEventListener('pagehide', () => configure({ action: 'disable' }))
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      clearBuffer()
      close()
    }
  })
  document.addEventListener('fullscreenchange', close)
  const styles =
    '*{box-sizing:border-box}section{font:14px/1.5 system-ui,sans-serif;color:#201e39;background:#fff;border:1px solid #dcdbea;border-radius:16px;box-shadow:0 12px 52px #15152e36;padding:14px;width:min(420px,96vw);max-height:80vh;display:flex;flex-direction:column;gap:9px;overflow:auto;overflow-wrap:anywhere}header,.word,label{display:flex;align-items:center;gap:10px}header strong,.info,small{color:#6943cf}header span,small,label{font-size:12px}header span{opacity:.75}button{border:0;color:inherit;background:none;cursor:pointer;font:inherit;padding:1px}button:hover,button:focus-visible{background:#eeeaff}.exit{margin-left:auto;font-size:21px;line-height:1}.sentence{font-size:16px;max-height:74px;overflow:auto}mark,.accent{color:#6330c4;background:#ebe4ff;font-weight:700}.word{border-top:1px solid #eeedf6;padding-top:5px}.word b{font-size:24px}.list{overflow:auto;overscroll-behavior:contain;min-height:64px;max-height:34vh}.list button{padding:9px 10px;text-align:left;width:100%;white-space:pre-wrap;font-size:15px;border-radius:9px;border:1px solid transparent}.list button[aria-pressed=true]{border-color:#a993ed;background:#f5f2ff}.save{padding:9px;background:#6944d7;color:white;border-radius:9px;font-weight:600}.save:hover,.save:focus-visible{background:#522cbf}.save:disabled{opacity:.6}.info{font-size:13px;text-align:center}input{accent-color:#6944d7}@media(prefers-color-scheme:dark){section{background:#232230;color:#f5f5ff;border-color:#555267}.list button[aria-pressed=true],button:hover,button:focus-visible,mark,.accent{background:#3a3450;color:#eeeaff}header strong,.info,small{color:#c6b1ff}}'
})()

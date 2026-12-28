// Run after npm run build. Uses a temporary browser profile and an in-memory bridge.
import { chromium } from '@playwright/test'
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
const browser = await chromium.launch({ executablePath: process.env.NAGI_CHROMIUM_PATH, headless: true })
const out = '.test-output/v01'
await mkdir(out, { recursive: true })
const page = await browser.newPage({ viewport: { width: 1366, height: 860 } })
page.setDefaultTimeout(5500)
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
const demo = {
  cards: ['日本語', '日本語::N2', 'イマージョン'].map((deck, i) => ({
    id: 'c' + i,
    deck,
    kind: 'term',
    term: '強い',
    reading: 'つよい',
    definition: 'forte',
    due: 0,
    created: 1,
    reps: i,
    stability: i,
    mastery: '',
    source: 'Teste',
    word_audio: '',
    word_synth: 0,
  })),
  examples: [
    {
      id: 'e0',
      work: 'sandbox',
      card: 'c0',
      target: '強い',
      offset16: 2,
      sentence: '風が強い。',
      voice: 'clip.wav',
      created: 1,
      image: '',
    },
  ],
  audio: {
    'clip.wav': 'data:audio/wav;base64,UklGRiYAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQIAAACAgA==',
  },
}
await page.addInitScript((fixture) => {
  const db = {
    sources: [],
    works: [
      {
        id: 'sandbox',
        kind: 'Novel',
        added: Date.now(),
        metadata: '{}',
        cover: '',
        subtitle: '',
        progress: '',
        title: 'Teste de leitura',
        path: 'local.txt',
        status: 'Em andamento',
        position: 0,
        changed: Date.now(),
        lastRead: Date.now(),
      },
    ],
    cards: fixture?.cards ?? [],
    examples: fixture?.examples ?? [],
    sessions: [{ id: 's', work: 'sandbox', stamp: Date.now(), seconds: 60, manual: 0, note: '' }],
    packages: [],
    reviews: [],
    levels: [],
    settings: [],
  }
  const setting = (key, value) => {
    db.settings = db.settings.filter((s) => s.key !== key)
    db.settings.push({ key, value })
  }

  window.db = db
  window.actions = []
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => {} }
  window.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } },
    transformCallback: () => 1,
    unregisterCallback: () => {},
    invoke: async (cmd, { action, payload: p } = {}) => {
      if (cmd === 'plugin:event|listen') return 1
      if (cmd === 'plugin:dialog|open')return window.nextFile||'C:/samples/Stars - 04.mkv'
      if(action==='explore'){
        ;(window.queries??=[]).push(p.query)
        if(p.query==='昔')await new Promise(resolve=>setTimeout(resolve,650))
        return [{key:'anilist:1',kind:'Anime',title:p.query,format:'TV',year:2020}]
      }
      if (action === 'jimaku') {
        if(p.op==='jimakuSave')window.hasJimaku=!!p.key
        if(p.op==='jimakuClear')window.hasJimaku=false
        if(p.op.startsWith('jimaku'))return {saved:!!window.hasJimaku}
        if(p.op==='search'&&!p.key&&!window.hasJimaku)throw Error()
        if(p.op==='search')return [{id:81,name:'星の旅'}]
        if(p.op==='files'&&p.entry===81&&p.episode===4)return [{name:'Official',url:'https://jimaku.cc/entry/81/download/Stars.srt'}]
        if(p.op==='preview')return {path:'C:/samples/Stars.srt'}
      }
      if (action==='addWork'){window.downloadImport=p;return 'new-video'}
      if (action==='identify'&&p.work==='new-video'){window.linkedVideo=p;return true}
      window.actions.push(action)
      if (action === 'snapshot') return structuredClone(db)
      if (action === 'homeSummary') return structuredClone({ ...db, due: 2, fresh: 1, answers: [] })
      if(action==='stream'){
        if(p.op==='feed'){
          const work={id:271,title:{native:'星の旅',romaji:'A trip'},type:'ANIME',countryOfOrigin:'JP',isAdult:false,episodes:145,studios:{nodes:[{name:'Studio A'}]},duration:24,genres:['Drama'],startDate:{year:2026,month:4,day:6}}
          return {season:{media:[work,...(p.page===2?[{...work,id:272}]:[])],pageInfo:{hasNextPage:p.page===1}},manga:{media:[{...work,id:99,type:'MANGA',episodes:null,title:{native:'空の旅'}}]},releases:{airingSchedules:[{airingAt:Date.now()/1000-5,episode:4,media:work},{airingAt:Date.now()/1000+3600,episode:5,media:work}]}}
        }
        if(p.op==='nyaa'&&p.manga){
          window.mangaRequest=p
          return '<rss xmlns:nyaa="https://nyaa.si/xmlns/nyaa"><channel><item><title>空の旅 第3話</title><nyaa:infoHash>'+'c'.repeat(40)+'</nyaa:infoHash></item></channel></rss>'
        }
        if(p.op==='nyaa')return '<rss xmlns:nyaa="https://nyaa.si/xmlns/nyaa"><channel><item><title>&lt;img&gt; - 04</title><nyaa:infoHash>'+'a'.repeat(40)+'</nyaa:infoHash></item><item><title>inválido</title><nyaa:infoHash>invalid</nyaa:infoHash></item></channel></rss>'
        if(p.op==='magnet')return p.hash==='a'.repeat(40)||p.hash==='c'.repeat(40)
        throw Error('unexpected '+p.op)
      }
      if (action === 'catalogDetail') {
        if(window.catalogOffline)throw Error('Offline')
        if(p.section==='parts')return {data:[{mal_id:1,title_japanese:'未来の題名'}]}
        return {data:{mal_id:49918,title_japanese:'僕のヒーローアカデミア',episodes:25,studios:[{name:window.studio||'Bones'}],genres:[{name:'Action'}]}}
      }
      if (action === 'mpv' && p.tile) return 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
      if (action === 'collectionV2') {
        for (const op of p.ops) if (op.data?.dossier) {
          db.works.find(w=>w.id===op.work).path='media/test.mp4'
        }
        for(const row of p.create)db.works.push({...row,path:'',status:'Planejada',progress:'',position:0,changed:Date.now()})
        for(const op of p.ops)setting('v02:'+op.id, JSON.stringify(op))
      }
      if (action === 'setting') setting(p.key, p.value)
      if (action === 'preview')
        return (window.grades || [1, 3]).map((grade) => ({ grade, delay: 60 * grade }))
      if (action === 'openWork') return { path: 'local.txt', content: '強い風が吹く。\n今日は晴れ。' }
      if (action === 'capture') {
        db.examples.push({ ...p, id: 'captured' })
        return { card: p.card, example: 'captured' }
      }
      if (action === 'library') {
        if (p.op==='next')return null
        if (p.op==='scan')return false
        if (p.op==='reset')return 0
        return { folders: [], jobs: [], proposals: [], problems: [] }
      }
      if (action === 'jlpt') return { grammar: [], words: [] }
      if (action === 'frequencies')
        return [
          {
            dict: 'Teste',
            kind: 'pitch',
            info: JSON.stringify({ reading: 'つよい', pitches: [{ position: 2 }] }),
          },
        ]
      if (action === 'lookup')
        return [
          {
            term: '強い',
            reading: 'つよい',
            kind: 'term',
            definition: 'つよ・い【強い】\n① 力がある。「風が強い」\n② 丈夫だ。',
            source: 'Teste',
            ref: '1',
          },
        ]

      return []
    },
    convertFileSrc: (s) => fixture.audio[s] || s,
  }
}, demo)
const timings = {}
const time = async (name, task) => {
  const start = performance.now()
  await task()
  timings[name] = Math.round(performance.now() - start)
}
const shot = async (name) => {
  await page.waitForTimeout(220)
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), name)
  return page.screenshot({ path: out + '/' + name + '.png' })
}
const click = (name) => page.getByRole('button', { name, exact: true }).first().click()
const key = (key) => page.keyboard.press(key)
const stable = () =>
  page.evaluate(() => JSON.stringify([db.cards, db.reviews, db.examples, db.sessions]))
try {
  await page.route('https://nagi.invalid/**', async (route) => {
    const name = new URL(route.request().url()).pathname.slice(1) || 'index.html'
    if (!/^(?:assets\/[-.A-Za-z0-9_]+|index\.html)$/.test(name)) return route.abort()
    return route.fulfill({ path: 'dist/' + name })
  })
  await page.goto('https://nagi.invalid/')

  await page.locator('[data-origin=playsandbox]').first().waitFor()
  await click('Descobrir')
  await shot('catalogo')
  await page.getByLabel('Ano do anime').selectOption('2020')
  await page.locator('[data-quarter="3"]').click()
  await page.getByLabel('Próxima estação').click()
  assert.equal(await page.getByLabel('Ano do anime').inputValue(),'2021')
  await page.locator('[data-quarter="0"][aria-pressed="true"]').waitFor()
  await page.locator('[data-hub=more]').click()
  assert.equal(await page.locator('[data-band=season] .hub-tile').count(),2)
  await page.locator('[data-hub=prevSeason]').click()
  await page.locator('[data-hub=nextSeason]').click()
  assert.equal(await page.locator('[data-band=season] .hub-tile').count(),2)
  await page.locator('[data-hub=today]').click()
  const finder=page.getByLabel('Buscar por título')
  await finder.dispatchEvent('compositionstart')
  await finder.fill('muka')
  await page.waitForTimeout(480)
  assert.equal(await page.evaluate(()=>window.queries?.length||0),0)
  await finder.fill('昔')
  await finder.dispatchEvent('compositionend')
  await page.waitForFunction(()=>window.queries?.includes('昔'))
  await finder.fill('今')
  await finder.press('Enter')
  await page.locator('.find-grid .found').filter({hasText:'今'}).waitFor()
  await page.waitForTimeout(800)
  assert.deepEqual(await page.locator('.find-grid .found b').allTextContents(),['今'])
  await finder.fill('')
  await page.locator('[data-filter=manga]').click()
  assert.equal(await page.locator('.hub-band').count(),1)
  await page.locator('.hub-tile').first().click()
  await page.locator('[data-hub=manga]').click()
  await page.locator('[data-hub=chapter]').click()
  await page.getByLabel('Capítulo',{exact:true}).fill('3')
  await click('Buscar no Nyaa')
  await page.locator('.hub-result').filter({hasText:'Capítulo 3'}).waitFor()
  assert.equal(await page.locator('.hub-sub').count(),0)
  assert.equal(await page.evaluate(()=>window.mangaRequest.raw),true)
  await shot('manga')
  await page.locator('[data-hub=get]').click()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await page.locator('.hub-pending summary').click()
  await page.locator('[data-resume]').click()
  assert.equal(await page.getByLabel('Capítulo',{exact:true}).inputValue(),'3')
  await page.evaluate(()=>window.nextFile='C:/samples/空の旅 第3話.cbz')
  await page.locator('[data-hub=import]').click()
  await page.locator('.hub-pending summary').waitFor({state:'detached'})
  assert.deepEqual(await page.evaluate(()=>[window.downloadImport.kind,window.linkedVideo.local.chapter,window.downloadImport.title]),['Mangá',3,'空の旅 第3話'])
  await page.evaluate(()=>window.nextFile='')
  await page.keyboard.press('Escape')
  await page.locator('[data-filter=all]').click()
  await page.locator('.hub-strip.wide .hub-tile').first().click()
  assert.equal(await page.locator('.hub-strip.wide .hub-tile').count(),1)
  await page.locator('dialog .stream-meta').filter({hasText:'Studio A'}).waitFor()
  await page.locator('[data-hub=later]').click()
  await page.locator('[data-ep="13"]').waitFor()
  await page.getByLabel('Ir ao episódio').fill('145')
  await page.getByLabel('Ir ao episódio').press('Tab')
  await page.locator('[data-ep="145"]').waitFor()
  assert.equal(await page.locator('[data-ep]').count(),1)
  await page.locator('[data-hub=save]').click()
  await page.locator('[data-hub=one]').click()
  await page.locator('.hub-result article').first().waitFor()
  assert.equal(await page.locator('.hub-result article').count(),1)
  assert.equal(await page.locator('.hub-result img').count(),0)
  assert.equal(await page.locator('input[aria-label=Episódio]').inputValue(),'4')
  await page.locator('[data-hub=get]').click()
  await page.locator('.hub-result [data-chosen=true]').waitFor()
  await page.locator('[data-hub=batch]').click()
  assert(await page.locator('input[aria-label=Episódio]').isDisabled())
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await page.getByRole('heading',{name:'Ver depois'}).waitFor()
  await page.locator('.hub-pending summary').click()
  await page.locator('[data-resume]').click()
  assert.equal(await page.locator('input[aria-label=Episódio]').inputValue(),'4')
  await page.locator('.hub-sub input').fill('test-value')
  await click('Salvar neste aparelho')
  await page.locator('.hub-key').filter({hasText:'Chave salva neste aparelho'}).waitFor()
  assert.equal(await page.locator('.hub-sub input').inputValue(),'')
  await page.locator('[data-hub=subs]').click()
  await page.locator('.hub-files button').filter({hasText:'星の旅'}).click()
  await page.locator('.hub-files button').filter({hasText:'Official'}).click()
  await page.locator('.hub-files').filter({hasText:'Legenda baixada'}).waitFor()
  await click('Apagar chave')
  await page.locator('.hub-key').filter({hasText:'Sem salvar'}).waitFor()
  await page.locator('[data-hub=import]').click()
  await page.locator('.hub-pending summary').waitFor({state:'detached'})
  const imported=await page.evaluate(()=>[window.downloadImport.subtitle,window.linkedVideo.local.episode,window.linkedVideo.result.key])
  assert.deepEqual(imported,['C:/samples/Stars.srt',4,'anilist:271'])
  await page.keyboard.press('Escape')
  await click('Biblioteca')
  await click('Meu histórico')
  await page.locator('[data-cv=new]').click()
  await page.locator('dialog [name=title]').fill('青空テスト')
  await page.locator('dialog [name=unit]').selectOption('Episódio')
  await page.locator('dialog [name=numbers]').fill('1-2')
  await page.locator('dialog [name=complete]').check()
  await page.locator('dialog [name=to]').fill('600')
  await page.locator('.cv-dialog button[type=submit]').click()
  await page.locator('.cv-card').filter({hasText:'青空テスト 第1話'}).waitFor()
  await shot('collection')
  await page.locator('.cv-filterbar [name=search]').fill('青空テスト')
  await click('Diário')
  await page.locator('[data-log]').first().click()
  await page.locator('dialog [name=to]').fill('450')
  await click('Salvar registro')
  await page.locator('.cv-summary').filter({hasText:'17 min 30 s'}).waitFor()
  await click('Calendário')
  await page.locator('[data-day]').first().click()
  await click('Estante')
  await page.locator('.cv-card').filter({hasText:'青空テスト'}).first().click()
  await page.getByText('Gerenciar obra',{exact:true}).click()
  await page.locator('[data-cv=all]').click()
  await click('Zerar progresso')
  await page.locator('.cv-summary').filter({hasText:'0 registros'}).waitFor()
  await page.locator('.cv-card').filter({hasText:'青空テスト 第1話'}).first().click()
  await page.locator('[data-cv=open]').click()
  await click('Explorar obra')
  await click('Revisar identificação')
  await page.locator('.ds-form [name=key]').fill('mal:anime:49918')
  await click('Conferir e salvar')
  await click('Confirmar identificação')
  await page.locator('.ds-panel').filter({hasText:'Bones'}).waitFor()
  await shot('ficha')
  await page.evaluate(()=>{window.studio='Estúdio novo'})
  await page.locator('[data-ds=refresh]').click()
  await click('Comparar com os catálogos')
  await page.locator('.ds-diff').filter({hasText:'Nenhuma diferença'}).waitFor()
  await page.locator('.ds-panel input[type=checkbox]').first().uncheck()
  await click('Aplicar selecionados')
  await page.locator('[data-ds=undo]').waitFor()
  await page.locator('[data-ds=close]').click()
  await page.locator('.ds-panel').filter({hasText:'Estúdio novo'}).waitFor()
  await page.locator('[data-ds=refresh]').click()
  await click('Desfazer última atualização')
  await page.locator('.ds-panel').filter({hasText:'Fichas restauradas'}).waitFor()
  await page.locator('[data-ds=close]').click()
  await page.locator('.ds-panel').filter({hasText:'Bones'}).waitFor()
  await page.locator('.ds-navigation .work-return').click()
  await page.locator('.ds-parts .is-current').filter({hasText:'Nº 114'}).waitFor()
  await page.locator('.ds-parts article').nth(24).waitFor()
  assert.equal(await page.locator('.ds-parts article').count(),25)
  await page.getByText('MyAnimeList · Anime #49918',{exact:false}).last().waitFor()
  await shot('episodios')
  assert.equal(await page.locator('[data-ds=spoilers]').count(),0)
  assert.ok(await page.locator('.ep-card img[data-still]').count()>0)
  await page.locator('.ep-card.is-current img[data-still][src]').waitFor()
  await page.getByText('未来の題名').waitFor()
  await page.evaluate(()=>{window.catalogOffline=true})
  await click('Explorar obra')
  await page.locator('.ds-panel').filter({hasText:'Bones'}).waitFor()
  assert.equal(await page.getByText(/Arquivos e fontes|Créditos e edições/).count(),0)
  await click('Início')
  const before = await stable()
  await click('Revisar')
  await shot('review')
  await page.locator('.titlebar button[aria-label*=Tema]').first().click()
  await shot('review-theme')
  assert.equal(await page.locator('#review-plan,.v1-modes').count(), 0)
  for (const grades of [
    [1, 3],
    [1, 2, 3, 4],
  ]) {
    await page.evaluate((g) => (window.grades = g), grades)
    await time('revisar-' + grades.length, async () => {
      await click('Começar revisão')
      await page.locator('.review-focus').waitFor()
    })
    await key('Space')
    await page
      .locator('.grades button')
      .nth(grades.length - 1)
      .waitFor()
    assert.equal(await page.locator('.grades button').count(), grades.length)
    await key('Escape')
    await page.getByRole('button', { name: 'Começar revisão' }).waitFor()
  }
  await time('treinar', async () => {
    await key('Control+7')
    await page.locator('.v1-modes').waitFor()
  })
  await shot('train')
  await page.locator('.titlebar button[aria-label*=Tema]').first().click()
  await shot('train-alt')
  await page.locator('.titlebar button[aria-label*=Tema]').first().click()

  await click('Shadowing')
  await page.locator('.n-voice').waitFor()
  await shot('desk-shadow')
  await page.evaluate(() => {
    const context = (window.mic = new AudioContext())
    const stream = context.createMediaStreamDestination().stream
    window.track = stream.getAudioTracks()[0]
    navigator.mediaDevices.getUserMedia = async () => stream
  })
  await page.locator('.n-voice summary').click()
  await page.locator('.n-voice').getByText('Gravar tentativa').click()
  await page.locator('.n-voice').getByText('Parar gravação').waitFor()
  await click('Todos os treinos')
  await page.waitForFunction(() => track.readyState === 'ended')
  await page.evaluate(() => mic.close())
  await click('Retomar shadowing')
  await click('Todos os treinos')
  await click('Ditado')
  await page.locator('.dictation textarea').fill('風が強い')
  await click('Conferir escrita')
  await page.getByText('A escrita confere.').waitFor()
  await click('Frase avulsa')
  await page.locator('textarea[name=sentence]').fill('星が見える。')
  await page
    .locator('[name=audio]')
    .setInputFiles({
      name: 'test.wav',
      mimeType: 'audio/wav',
      buffer: Buffer.from(demo.audio['clip.wav'].split(',')[1], 'base64'),
    })
  await click('Usar no treino')
  await page.waitForFunction(() =>
    document.querySelector('.listening-practice audio')?.src.startsWith('blob:'),
  )
  await click('Revelar frase')
  await page.getByText('星が見える。').first().waitFor()
  await click('Todos os treinos')
  assert.ok(
    !(await page.evaluate(() => localStorage.getItem('nagi.practice.last.v1')?.includes('blob:'))),
  )
  await click('Reforço')
  await click('Todos os treinos')
  await click('Escuta')
  await click('Todos os treinos')
  assert.equal(await stable(), before)
  await page.keyboard.press('Control+8')
  await shot('desk-catalog')
  await page.keyboard.press('Control+3')
  await shot('desk-tasks')
  await page.keyboard.press('Control+5')
  await click('Gerenciar cartões')
  await shot('desk-manage')
  await key('Escape')

  assert.equal(await page.evaluate(() => actions.includes('grade')), false)
  await time('ajustes', async () => {
    await click('Ajustes')
    await page.getByRole('searchbox', { name: 'Filtrar ajustes' }).fill('Revisão')
    await page.locator('.n-rail button').filter({ hasText: 'Memória e intervalos' }).first().waitFor()
  })
  await click('Início')
  await page.locator('[data-origin=playsandbox]').first().waitFor()
  await time('retomar', async () => {
    await page.locator('[data-origin=playsandbox]').first().click()
    await page.locator('.reader [data-character]').first().waitFor()
  })
  await time('consultar', async () => {
    await page.locator('.reader [data-character]').first().hover()
    await key('Shift')
    await page.locator('.minipop').waitFor()
  })
  await time('criar', async () => {
    await click('Adicionar cartão')
    await page.waitForFunction(() => actions.includes('capture'))
  })
  assert.deepEqual(errors, [])
  console.log('V01 · duração em ms com ponte simulada', timings)
} catch (e) {
  console.error(
    (await page.locator('body').innerText()).slice(0, 450),
    await page.evaluate(() => [db.works, actions.slice(-8)]),
    timings,
    errors,
  )
  throw e
} finally {
  await browser.close()
}

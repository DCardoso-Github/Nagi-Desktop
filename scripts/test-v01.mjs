// Run after npm run build. Uses a temporary browser profile and an in-memory bridge.
import { zipSync } from 'fflate'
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
const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64')
const pages = zipSync({'01.png':pixel,'02.png':pixel})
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

  if(location.search==='?study') db.examples[0].image='data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="100" height="240"><rect width="100" height="240" fill="#389998"/></svg>')
  const stageTest = location.search.startsWith('?stage')
  if(stageTest){
    const episode = { ...db.works[0], kind:'Vídeo', title:'僕のヒーローアカデミア 第7期', part:2, position:231,
      path:'local.mp4', playback:{duration:1430} }
    db.works=[episode,{...episode,id:'next',part:3,position:0,added:Date.now()+1,path:'next.mp4'},
      {...db.works[0],id:'book',title:'戯言シリーズ',part:7}]
    db.cards=location.search.includes('empty') ? [] : Array.from({length:23},(_,i)=>({
      ...db.cards[0], id:'c'+i, reps:2, stability:1, term:'語'+i
    }))
  }
  if(location.search==='?stage-grid'){
    const sample=db.works[0]
    db.works=Array.from({length:14},(_,i)=>({...sample,id:'series-'+i,title:'星の旅 '+String(i).padStart(2,'0')+' 第1期 第1話',part:1,changed:100-i}))
    const last = db.works.at(-1)
    for(let part=1;part<=11;part++)db.works.push({...last,id:'season2-'+part,
      title:'星の旅 13 第2期 第'+part+'話',part,path:'part-'+part+'.mp4',changed:12-part,position:part===1?45:0})
    db.sessions=[]
  }
  const readerCase=new URLSearchParams(location.search).get('reader')
  if(readerCase==='tracks')Object.assign(db.works[0],{
    kind:'Escuta',title:'街の音',path:'audio.m4a',chapterCount:27,position:850
  })
  if(readerCase==='manga')Object.assign(db.works[0],{kind:'Mangá',path:'sample.cbz',title:'テスト 第1巻'})
  if(readerCase==='video')Object.assign(db.works[0],{kind:'Vídeo',path:'sample.mp4',title:'テスト 第1期 第1話',position:2})
  if(readerCase==='narrated'){
    // Eight seconds of silent PCM for the real HTML audio clock in the reader.
    const sample=new Uint8Array(44+64000)
    sample.set(Uint8Array.from(atob(fixture.audio['clip.wav'].split(',')[1]),c=>c.charCodeAt(0)))
    sample.fill(128,44)
    const sizes=new DataView(sample.buffer)
    sizes.setUint32(4,sample.length-8,true)
    sizes.setUint32(40,sample.length-44,true)
    fixture.audio['reading.wav']=URL.createObjectURL(new Blob([sample],{type:'audio/wav'}))
  }
  const callbacks=[]
  let state
  window.seeks=[]
  window.db = db
  window.actions = []
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => {} }
  window.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } },
    transformCallback: fn => callbacks.push(fn),
    unregisterCallback: () => {},
    invoke: async (cmd, { action, payload: p, event, handler } = {}) => {
      if (cmd === 'plugin:event|listen') {
        if(event==='mpv-state')state=callbacks[handler-1]
        return 1
      }
      if(readerCase==='video'&&action==='mpv'&&!p.tile){
        const emit=(name,value)=>state?.({payload:{key:p.key,name,value}})
        if(p.op==='start'){emit('duration',180);emit('time-pos',p.time)}
        if(p.op==='pause')emit('pause',p.value)
        if(p.op==='time'){window.seeks.push(p.value);emit('time-pos',p.value)}
        return true
      }
      if(readerCase==='video'&&action==='openWork')return {path:'sample.mp4',
        linked:Array.from({length:12},(_,i)=>({s:1+i*10,e:8+i*10,body:'星を見た。'+(i+1)}))}
      if(readerCase==='tracks'&&action==='annotations')return {
        chapters:Array.from({length:27},(_,i)=>({start:i*60,title:'物語 '+(i+1)}))
      }
      if(readerCase==='narrated'&&action==='annotations')return {
        audio:'reading.wav',chapters:[],pages:[],items:[{field:'sync',value:JSON.stringify([
          {s:0,e:3,body:'強い風が吹く。'},{s:4,e:7,body:'今日は晴れ。'}
        ])}]}
      if(readerCase==='manga'&&action==='openWork')return {path:'sample.cbz'}
      if(readerCase==='manga'&&action==='pageLayout')return null
      if(readerCase==='manga'&&action==='annotations')return {items:[],pages:[{number:1,body:'夕方'}],chapters:[]}
      if (action==='levels')return [{term:'強い',reading:'つよい',level:'N4'}]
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
      if (action === 'instant') return null
      if (action === 'jlpt') return {grammar:[],words:[]}
      if (action === 'snapshot') return structuredClone(db)
      if(action==='readerWindow'){window.readerRequest=p;return true}
      if(location.search==='?stage-grid' && action==='mpv' && p.tile) {
        const canvas=document.createElement('canvas')
        canvas.width=16
        canvas.height=9
        const ctx=canvas.getContext('2d')
        ctx.fillStyle='hsl('+((Number(p.id.split('-').at(-1))*31+175)%360)+' 45% 47%)'
        ctx.fillRect(0,0,16,9)
        return canvas.toDataURL()
      }
      if(stageTest && action==='mpv' && p.tile)await new Promise(resolve=>setTimeout(resolve,400))
      if(stageTest && action==='homeSummary')return structuredClone({...db,due:db.cards.length,fresh:0,answers:[]})
      if (action === 'homeSummary') return structuredClone({ ...db, due: 2, fresh: 1, answers: [] })
      if(action==='torrent'){
        const season=p.hash==='b'.repeat(40)
        if(p.op==='pause'&&season){window.btContinue?.(null);return true}
        if(p.op==='status')return {bytes:2048,total:8192,speed:300,checking:false}
        const names=season?['旅 S02E02.mkv','旅 S02E01.mkv','旅 S03E01.mkv']:p.manga?['空の旅 第2話.cbz','空の旅 第3話.cbz']:['Stars - 04.mkv']
        const files=names.map((name,index)=>({name,index,size:4096}))
        if(p.op==='inspect')return files
        if(p.op==='download'){
          if(season&&!window.btContinue)return new Promise(r=>window.btContinue=r)
          window.btChosen=p.indices
          return files.filter(f=>p.indices.includes(f.index)).map(f=>({...f,path:'C:/samples/'+f.name}))
        }
        return true
      }
      if(action==='stream'){
        if(p.op==='feed'){
          const work={id:271,title:{native:'星の旅',romaji:'A trip'},type:'ANIME',countryOfOrigin:'JP',isAdult:false,episodes:145,studios:{nodes:[{name:'Studio A'}]},duration:24,genres:['Drama'],startDate:{year:2026,month:4,day:6}}
          if(window.simulateFeedOutage)throw Error('Feed offline')
          if(p.year===2019){
            if(p.season==='WINTER')await new Promise(resolve=>setTimeout(resolve,360))
            const media=Array.from({length:16},(_,i)=>({...work,id:600+i,title:{native:p.season+' '+(i+1)},genres:i%2?['Drama']:['Action']}))
            return {season:{media}}
          }
          return {season:{media:[work,...(p.page===2?[{...work,id:272,title:{native:'月の道'}}]:[])],pageInfo:{hasNextPage:p.page===1}},manga:{media:[{...work,id:99,type:'MANGA',episodes:null,title:{native:'空の旅'}}]},releases:{airingSchedules:[{airingAt:Date.now()/1000-5,episode:4,media:work},{airingAt:Date.now()/1000+3600,episode:5,media:work}]}}
        }
        if(p.op==='nyaa'&&p.manga){
          window.mangaRequest=p
          return '<rss xmlns:nyaa="https://nyaa.si/xmlns/nyaa"><channel><item><title>空の旅 第3話</title><nyaa:infoHash>'+'c'.repeat(40)+'</nyaa:infoHash></item></channel></rss>'
        }
        if(p.op==='nyaa')return '<rss xmlns:nyaa="https://nyaa.si/xmlns/nyaa"><channel><item><title>&lt;img&gt; - 04</title><nyaa:infoHash>'+'a'.repeat(40)+'</nyaa:infoHash></item><item><title>inválido</title><nyaa:infoHash>invalid</nyaa:infoHash></item></channel></rss>'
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
      if (action === 'grade')return {...p,stamp:Date.now(),due:Date.now()+86400000,stability:2}
      if (action === 'preview')
        return (window.grades || [1, 3]).map((grade) => ({ grade, delay: 60 * grade }))
      if (action === 'annotations') return { items: [], pages: [], chapters: [] }
      if (action === 'openWork') return { path: 'local.txt', content: '強い風が吹く。\n今日は晴れ。' }
      if (action === 'capture') {
        if(window.failClip)throw Error('Recorte de teste indisponível.')
        db.examples.push({ ...p, id: 'captured' })
        return { card: p.card, example: 'captured' }
      }
      if (action === 'library') {
        if(p.op==='passageIndex')return [{work:'sandbox'},{work:'next'},{work:'book'}]
        if(p.op==='find')return [
          {body:'底上げする',work:'sandbox',position:39.25,line:2,online:1},
          {body:'底上げ',work:'next',position:50,line:3,online:0},
          {body:'底上げ',work:'book',position:885,line:0,online:1}
        ].filter(x=>p.ids.includes(x.work)&&x.body.includes(p.query)).slice(p.offset,p.offset+p.limit)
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
const hub = async key=>{
  await page.locator('.ng-brand').click()
  await page.locator('.ng-hub [data-dest="'+key+'"]').click()
}
const click = (name) => page.getByRole('button', { name, exact: true }).first().click()
const key = (key) => page.keyboard.press(key)
const stable = () =>
  page.evaluate(() => JSON.stringify([db.cards, db.reviews, db.examples, db.sessions]))
try {
  await page.route('https://nagi.invalid/**', async (route) => {
    const name = new URL(route.request().url()).pathname.slice(1) || 'index.html'
    if(name==='sample.cbz')return route.fulfill({body:Buffer.from(pages),contentType:'application/zip'})
    if (!/^(?:assets\/[-.A-Za-z0-9_]+|index\.html)$/.test(name)) return route.abort()
    return route.fulfill({ path: 'dist/' + name })
  })
  await page.goto('https://nagi.invalid/')

  await page.locator('[data-origin=home-play]').waitFor()
  const untouched = await stable()
  await shot('stage')
  await page.locator('.ng-review').click()
  await page.locator('[data-origin^="deck:"]').first().click()
  await click('Começar revisão')
  await page.locator('.front button.primary').waitFor()
  // Wake with A already down, then hold a second press across the card flip.
  await page.evaluate(()=>{
    const pad={connected:true,axes:[0,0],buttons:Array.from({length:16},(_,i)=>({pressed:i===0}))}
    Object.defineProperty(navigator,'getGamepads',{configurable:true,value:()=>[pad]})
    window.setPad=i=>pad.buttons.forEach((b,n)=>b.pressed=i===n)
    window.dispatchEvent(new Event('gamepadconnected'))
  })
  const pressPad=async i=>{
    await page.evaluate(n=>window.setPad(n),i)
    await page.waitForTimeout(100)
  }
  await page.waitForTimeout(140)
  assert.ok(await page.locator('.front button.primary').isVisible())
  await pressPad(-1)
  await pressPad(0)
  await page.locator('.grades button').first().waitFor()
  await page.waitForTimeout(440)
  assert.ok(await page.locator('.grades').isVisible())
  assert.equal(await page.evaluate(()=>window.actions.includes('grade')),false)
  await pressPad(-1)
  await pressPad(9)
  await page.locator('dialog.ng-hub').waitFor()
  await pressPad(-1)
  await page.evaluate(()=>{
    delete navigator.getGamepads
    window.dispatchEvent(new Event('gamepaddisconnected'))
  })
  await shot('central')
  await key('Escape')
  assert.ok(await page.locator('.grades').isVisible())
  await key('Escape')
  await hub('home')
  await page.locator('[data-origin=home-play]').waitFor()
  assert.equal(await stable(),untouched)
  await hub('discover')
  await shot('catalogo')
  await page.getByLabel('Ano do anime').selectOption('2020')
  await page.locator('[data-quarter="3"]').click()
  await page.getByLabel('Próxima estação').click()
  assert.equal(await page.getByLabel('Ano do anime').inputValue(),'2021')
  await page.locator('[data-quarter="0"][aria-pressed="true"]').waitFor()
  await page.locator('[data-hub=more]').click()
  assert.equal(await page.locator('[data-band=season] .hub-tile').count(),2)
  await page.locator('.hub-tile').first().focus()
  await page.keyboard.press('ArrowRight')
  assert.equal(await page.locator('.hub-tile[aria-current=true] b').innerText(),await page.locator('.hub-tile b').nth(1).innerText())
  assert.equal(await page.locator('.hub-focus h2').innerText(),await page.locator('.hub-tile b').nth(1).innerText())
  await page.locator('[data-hub=prevSeason]').click()
  await page.locator('[data-hub=nextSeason]').click()
  assert.equal(await page.locator('[data-band=season] .hub-tile').count(),2)
  await page.getByLabel('Ano do anime').selectOption('2019')
  await page.locator('[data-quarter="1"]').click()
  await page.locator('.hub-focus h2').filter({hasText:'SPRING 1'}).waitFor()
  await page.waitForTimeout(440)
  assert.equal(await page.locator('.hub-focus h2').innerText(),'SPRING 1')
  await page.locator('.hub-tile').first().focus()
  await page.keyboard.press('End')
  assert.equal(await page.locator('.hub-focus h2').innerText(),'SPRING 16')
  await page.locator('[data-filter=manga]').click()
  await page.locator('[data-filter=season]').click()
  assert.equal(await page.locator('.hub-focus h2').innerText(),'SPRING 16')
  await page.getByLabel('Filtrar por gênero').selectOption('Drama')
  await page.locator('.hub-tile').first().focus()
  await page.keyboard.press('PageDown')
  const selectedTitle=await page.locator('.hub-focus h2').innerText()
  assert.equal(selectedTitle,'SPRING 14')
  await page.evaluate(()=>window.simulateFeedOutage=true)
  await page.locator('[data-hub=refresh]').click()
  await page.locator('.hub-stamp').filter({hasText:'Sem conexão'}).waitFor()
  assert.equal(await page.locator('.hub-focus h2').innerText(),selectedTitle)
  await page.evaluate(()=>window.simulateFeedOutage=false)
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
  await page.waitForFunction(()=>window.linkedVideo?.local?.chapter===3)
  assert.deepEqual(await page.evaluate(()=>window.btChosen),[1])
  assert.deepEqual(await page.evaluate(()=>[window.downloadImport.kind,window.linkedVideo.local.chapter,window.downloadImport.title]),['Mangá',3,'空の旅 第3話'])
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await page.locator('[data-filter=recent]').click()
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
  await page.waitForFunction(()=>window.linkedVideo?.local?.episode===4)
  await page.locator('[data-hub=single]').click()
  await page.locator('[data-hub=captions]').click()
  assert.equal(await page.locator('.transfer-results').isVisible(),false)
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
  const imported=await page.evaluate(()=>[window.downloadImport.subtitle,window.linkedVideo.local.episode,window.linkedVideo.result.key])
  assert.deepEqual(imported,['C:/samples/Stars.srt',4,'anilist:271'])
  await page.locator('[data-hub=manager]').click()
  await page.locator('.bt-row[data-state=done]').nth(1).waitFor()
  await shot('downloads')
  await click('Adicionar torrent')
  await page.getByLabel('Link magnet ou hash').fill('magnet:?xt=urn:btih:'+'b'.repeat(40))
  await page.getByLabel('Nome da obra').fill('旅')
  await page.getByLabel('Temporada',{exact:true}).fill('2')
  await click('Adicionar à fila')
  await page.locator('.bt-row[data-state=downloading]').waitFor()
  await page.waitForFunction(()=>!!window.btContinue)
  await click('Pausar')
  await page.locator('.bt-row[data-state=paused]').waitFor()
  await click('Retomar')
  await page.locator('.bt-row[data-state=done]').nth(2).waitFor()
  assert.deepEqual(await page.evaluate(()=>window.btChosen),[1,0])
  assert.deepEqual(await page.evaluate(()=>[window.downloadImport.title,window.downloadImport.skipExisting]),['旅 第2期 第2話',true])
  await page.locator('.bt-note').filter({hasText:'2 arquivos importados'}).waitFor()
  await hub('discover')
  await page.locator('[data-filter=saved]').click()
  assert.equal(await page.locator('[data-band=saved] .hub-tile').count(),1)
  await page.getByRole('heading',{name:'Ver depois'}).waitFor()
  await hub('library')
  await hub('immersion')
  await page.locator('.im-level').waitFor()
  await shot('imersao')
  await page.locator('.im-pair [data-words=saved]').click()
  await page.locator('.im-dialog[open]').waitFor()
  await page.getByLabel('Filtrar palavras').fill('sem resultado')
  await page.locator('.im-chips').filter({hasText:'Nenhuma palavra corresponde'}).waitFor()
  await page.getByLabel('Filtrar palavras').fill('')
  await page.locator('.im-chips span').first().waitFor()
  await page.keyboard.press('Escape')
  await page.locator('.im-dialog[open]').waitFor({state:'detached'})
  await page.locator('[data-lens="1"]').click()
  assert.equal(await page.locator('.im-level').isVisible(),false)
  await page.locator('.im-recent').waitFor()
  await shot('por-obra')
  await page.locator('[data-lens="2"]').click()
  await page.locator('.im-distribution').waitFor()
  await page.locator('.im-tabs button').nth(1).click()
  await page.locator('[data-cv=new]').click()
  await page.locator('dialog [name=title]').fill('青空テスト')
  await page.locator('dialog [name=unit]').selectOption('Episódio')
  await page.locator('dialog [name=numbers]').fill('1-2')
  await page.locator('dialog [name=complete]').check()
  await page.locator('dialog [name=to]').fill('600')
  await page.locator('.cv-dialog button[type=submit]').click()
  const groupedStory=page.locator('.cv-card[data-story]').filter({hasText:'青空テスト'}).first()
  if(await groupedStory.isVisible())await groupedStory.click()
  await page.locator('.cv-card').filter({hasText:'青空テスト 第1話'}).first().waitFor()
  await shot('collection')
  await page.locator('.cv-filterbar [name=search]').fill('青空テスト')
  await click('Diário')
  await shot('diario')
  await page.locator('[data-log]').first().click()
  await page.locator('dialog [name=to]').fill('450')
  await click('Salvar registro')
  await page.locator('.cv-summary').filter({hasText:'17 min 30 s'}).waitFor()
  await click('Calendário')
  await page.locator('[data-day]').first().click()
  await shot('calendario')
  await click('Estante')
  if(await groupedStory.isVisible())await groupedStory.click()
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
  const partsPager=page.locator('.ds .ep-tools .ng-pagination select')
  await partsPager.waitFor()
  assert.ok(await page.locator('.ds-parts article').count()<=12)
  await partsPager.selectOption({index:(await partsPager.locator('option').count())-1})
  await page.locator('.ds-parts article').last().filter({hasText:'第25話'}).waitFor()
  await page.locator('[data-ds=now]').click()
  await page.locator('.ds-parts .is-current').waitFor()
  await page.getByText('MyAnimeList · Anime #49918',{exact:false}).last().waitFor()
  assert.equal(await page.locator('.ep-card .ep-cover').count(),0)
  await page.setViewportSize({width:1536,height:826})
  await page.waitForFunction(()=>document.querySelectorAll('.ep-card').length===12)
  await shot('episodios')
  await page.setViewportSize({width:1366,height:860})
  assert.equal(await page.locator('[data-ds=spoilers]').count(),0)
  assert.ok(await page.locator('.ep-card img[data-still]').count()>0)
  await page.locator('.ep-card.is-current img[data-still][src]').waitFor()
  await page.getByText('未来の題名').waitFor()
  await page.evaluate(()=>{window.catalogOffline=true})
  await click('Explorar obra')
  await page.locator('.ds-panel').filter({hasText:'Bones'}).waitFor()
  assert.equal(await page.getByText(/Arquivos e fontes|Créditos e edições/).count(),0)
  await hub('home')
  const before = await stable()
  await hub('review')
  await shot('review')
  await page.locator('.titlebar button[aria-label*=Tema]').first().click()
  await shot('review-theme')
  assert.equal(await page.getByRole('button',{name:'Começar revisão'}).count(),0)
  await page.locator('[data-origin^="deck:"]').first().click()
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
    await hub('settings')
    await page.getByRole('searchbox', { name: 'Filtrar ajustes' }).fill('Revisão')
    await page.locator('.n-rail button').filter({ hasText: 'Memória e intervalos' }).first().waitFor()
  })
  await hub('home')
  await page.locator('[data-origin=home-play]').waitFor()
  await time('retomar', async () => {
    await page.locator('[data-origin=poster-sandbox]').click()
    await page.locator('[data-origin=home-play]').click()
    await page.locator('.reader [data-character]').first().waitFor()
  })
  await time('prévia na obra', async () => {
    const search=page.getByRole('button',{name:'Buscar na obra',exact:true})
    await search.click()
    await page.locator('.scene-find input').fill('晴れ')
    await page.locator('.reader-results [role=option]').filter({hasText:'今日は'}).click()
    await page.locator('.preview-descriptor').filter({hasText:'Trecho 2'}).waitFor()
    await shot('leitor-previa')
    await page.getByRole('button',{name:'Voltar aos resultados'}).click()
    assert.equal(await page.locator('.scene-find input').inputValue(),'晴れ')
    await shot('leitor-busca')
    await key('Escape')
    await page.getByRole('button',{name:'Voltar à leitura'}).click()
    await page.locator('.reader .readtop small').filter({hasText:'Trecho 1'}).waitFor()
    await page.getByRole('button',{name:'Mais opções da obra'}).click()
    await page.locator('.reader-utilities:popover-open').waitFor()
    await key('ArrowDown')
    await shot('leitor-opcoes')
    await key('Escape')
    await page.locator('.reader-utilities').waitFor({state:'hidden'})
    await page.getByRole('button',{name:'Aparência do leitor'}).click()
    await page.locator('.reader-sheet').waitFor()
    await key('ArrowRight')
    assert.equal(await page.evaluate(()=>!!document.activeElement?.closest('.reader-sheet')),true)
    await key('Escape')
    await page.locator('.reader-sheet').waitFor({state:'hidden'})
    assert.doesNotMatch(await page.locator('body').innerText(), /Cannot read properties/)
    await shot('leitor-novel')
    await click('Japonês da obra')
    await page.locator('.jp-part').waitFor()
    await page.locator('.scene-stats').waitFor()
    await shot('leitor-japones')
    await key('Escape')
  })
  await time('consultar', async () => {
    await page.locator('.reader [data-character]').first().hover()
    await key('Shift')
    await page.locator('.minipop').waitFor()
  })
  await page.locator('.mine-choice').filter({hasText:'Acepção 1'}).waitFor()
  await shot('leitor-consulta')
  await page.evaluate(()=>{window.failClip=true})
  await click('Adicionar cartão')
  await page.locator('.minipop [role=alert]').waitFor()
  assert.equal(await page.locator('.mine-choice').innerText().then(text=>text.includes('Acepção 1')),true)
  await page.evaluate(()=>{window.failClip=false})
  await time('criar', async () => {
    await click('Adicionar cartão')
    await page.waitForFunction(() => db.examples.some(x=>x.id==='captured'))
    const added=await page.evaluate(()=>db.examples.filter(x=>x.id==='captured'))
    assert.equal(added.length,1)
    assert.match(added[0].definition,/力がある/)
    assert.doesNotMatch(added[0].definition,/丈夫だ/)
  })
  await page.goto('https://nagi.invalid/?reader=narrated')
  await page.locator('[data-origin=home-play]').click()
  await page.waitForFunction(()=>document.querySelector('.book-player audio')?.duration===8)
  await page.locator('.book-player audio').evaluate(a=>{a.currentTime=1.25})
  await click('Buscar na obra')
  await page.locator('.scene-find input').fill('晴れ')
  await page.locator('.reader-results [role=option]').click()
  await page.waitForFunction(()=>document.querySelector('.book-player audio').currentTime===4)
  await click('Voltar à leitura')
  await page.waitForFunction(()=>document.querySelector('.book-player audio').currentTime===1.25)
  await shot('leitor-narracao')
  await page.goto('https://nagi.invalid/?reader=manga')
  await page.locator('[data-origin=home-play]').click()
  await page.locator('.manga-bar [title="Ampliar"]').click()
  await shot('leitor-manga')
  await click('Buscar na obra')
  await page.locator('.scene-find input').fill('夕方')
  await page.locator('.reader-results [role=option]').click()
  await page.locator('.preview-descriptor').filter({hasText:'Página 2'}).waitFor()
  await click('Voltar à leitura')
  await page.locator('.manga-bar button').filter({hasText:'120%'}).waitFor()
  await page.goto('https://nagi.invalid/?reader=video')
  await page.locator('[data-origin=home-play]').click()
  await page.locator('.cinema .subline').filter({hasText:'星'}).waitFor()
  await shot('leitor-video')
  if(await page.locator('.startbtn[aria-label=Reproduzir]').count())await click('Reproduzir')
  await page.locator('.cinema.faded').waitFor()
  assert.ok(await page.locator('.cinema .subline').isVisible())
  await page.mouse.move(200,220)
  await page.locator('.cinema.faded').waitFor({state:'hidden'})
  await click('Pausar')
  await click('Ajustes de reprodução')
  await page.locator('.reader-sheet').waitFor()
  const seeksBefore=await page.evaluate(()=>seeks.length)
  await key('ArrowRight')
  assert.equal(await page.evaluate(()=>seeks.length),seeksBefore)
  await key('Escape')
  await click('Buscar na obra')
  await page.locator('.scene-find input').fill('星')
  await click('Próximos resultados')
  await page.locator('.reader-results [role=option]').first().click()
  await page.waitForFunction(()=>seeks.at(-1)===51)
  await click('Voltar aos resultados')
  await page.locator('#passage-5[aria-selected=true]').waitFor()
  await key('Escape')
  await click('Voltar à leitura')
  await page.waitForFunction(()=>seeks.at(-1)===2)
  // Local-only resume, including an out-of-order frame and an empty queue.
  await page.goto('https://nagi.invalid/?stage')
  await page.locator('[data-origin=poster-sandbox]').waitFor()
  const checkpoint=await stable()
  assert.equal(await page.locator('.ng-review strong').innerText(),'23')
  assert.match(await page.locator('.ng-copy').innerText(),/7ª TEMPORADA/i)
  assert.match(await page.locator('.ng-copy').innerText(),/Episódio 2/)
  await page.waitForFunction(()=>window.actions.includes('mpv'))
  await key('ArrowRight')
  await page.locator('[data-origin=poster-book][aria-pressed=true]').waitFor()
  await page.waitForTimeout(500)
  assert.equal(await page.locator('.ng-scene').count(),0)
  await key('ArrowLeft')
  await page.locator('.ng-review').click()
  await page.locator('[data-origin^="deck:"]').first().click()
  await click('Começar revisão')
  await page.locator('.front button.primary').waitFor()
  await key('Escape')
  await hub('home')
  await page.locator('[data-origin=poster-sandbox][aria-pressed=true]').waitFor()
  assert.match(await page.locator('.ng-point').innerText(),/3:51/)
  assert.equal(await stable(),checkpoint)
  // Only the dispatch to a separate window uses the native transport in this test.
  await page.evaluate(()=>{window.isTauri=true})
  await page.locator('[data-origin=home-play]').click()
  await page.waitForFunction(()=>window.readerRequest?.id==='sandbox')
  assert.deepEqual(await page.evaluate(()=>[window.readerRequest.play,window.db.works[0].position]),[true,231])
  await page.evaluate(()=>{window.isTauri=false})
  await hub('library')
  await page.locator('.ng-pick').first().waitFor()
  assert.equal(await page.locator('.ng-pick').count(),2)
  await page.getByLabel('Buscar na biblioteca').fill('僕の')
  await page.locator('.ng-pick').filter({hasText:'僕の'}).waitFor()
  await shot('grade')
  await hub('search')
  await page.getByPlaceholder('Buscar obras, palavras e comandos').fill('底上げ')
  await page.getByText('Trechos com “底上げ”').click()
  await page.locator('.ng-hits button').nth(2).waitFor()
  assert.equal(await page.locator('.ng-hits button:disabled').count(),1)
  await page.evaluate(()=>{window.isTauri=true})
  await page.locator('.ng-hits button').first().click()
  await page.waitForFunction(()=>window.readerRequest?.position===39.25)
  await page.locator('.ng-fields select').first().selectOption('Novel')
  await page.locator('.ng-hits button').filter({hasText:'Trecho 1'}).click()
  await page.waitForFunction(()=>window.readerRequest?.id==='book'&&window.readerRequest?.position===0)
  assert.equal(await stable(),checkpoint)
  await shot('trechos')
  await page.goto('https://nagi.invalid/?stage-grid')
  await page.locator('.ng-brand').waitFor()
  await hub('library')
  const filter=page.getByLabel('Buscar na biblioteca')
  await filter.clear()
  const sidebar = page.locator('#primary-menu')
  await sidebar.locator('[aria-current=page]').filter({hasText:'Biblioteca'}).waitFor()
  const toggle = page.locator('.n-menu-toggle')
  await toggle.click()
  await page.waitForFunction(()=>document.querySelector('#primary-menu').dataset.compact==='false')
  await page.waitForFunction(()=>document.querySelector('#primary-menu').offsetWidth>=220)
  await shot('menu-lateral')
  await toggle.click()
  await page.waitForFunction(()=>document.querySelector('#primary-menu').offsetWidth<=74)
  const cover = page.locator('.ng-shelf-grid .ng-cover').first()
  await page.locator('.ng-shelf-grid .ng-options').first().click()
  await page.getByText('Organizar franquia',{exact:true}).first().click()
  await page.locator('.hy-picks input').first().waitFor()
  assert.ok(await page.locator('.hy-picks').evaluate(el=>el.scrollWidth<=el.clientWidth+1 && el.querySelector('input').offsetWidth<=22))
  await shot('franquia')
  await key('Escape')
  const dimensions = () => cover.evaluate(e=>[e.offsetWidth,e.offsetHeight])
  const palette = () => page.locator('.ng-catalog').evaluate(e=>[getComputedStyle(e).backgroundImage,getComputedStyle(e).color])
  const original = await palette()
  const switchTheme = page.locator('.titlebar button[aria-label*=Tema]').first()
  await switchTheme.click()
  const alternate = await palette()
  assert.notEqual(original[0],alternate[0])
  assert.notEqual(original[1],alternate[1])
  await shot('grade-tema')
  await switchTheme.click()
  assert.deepEqual(await palette(),original)
  const fullSize=await dimensions()
  assert.ok(fullSize[1]>fullSize[0]*1.4)
  await filter.fill('星の旅 13')
  await page.locator('.ng-pick').filter({hasText:'2 temporadas'}).waitFor()
  assert.deepEqual(await dimensions(),fullSize)
  await filter.fill('星の旅')
  await page.locator('.ng-formats button').filter({hasText:'Vídeos'}).click()
  const lastPage = await page.locator('.ng-pagination select option').last().getAttribute('value')
  await page.locator('.ng-pagination select').selectOption(lastPage)
  const family=page.locator('.ng-pick').filter({hasText:'2 temporadas'})
  await family.click()
  assert.equal(await page.locator('.ng-pick').count(),2)
  assert.deepEqual(await dimensions(),fullSize)
  await page.locator('.ng-pick').first().focus()
  await key('ArrowRight')
  assert.match(await page.locator('.ng-pick:focus').innerText(),/Temporada 2/)
  await key('Enter')
  await page.locator('.ep-hero').waitFor()
  await page.setViewportSize({width:1536,height:826})
  await page.waitForFunction(()=>document.querySelectorAll('.ep-card img[data-still][src]').length===11)
  assert.equal(await page.locator('.ep-tools .ng-pagination select').count(),0)
  assert.equal(await page.locator('.ep-art img[data-still]').evaluateAll(images=>new Set(images.map(i=>i.src)).size),11)
  const geometry=await page.locator('.ep-art').evaluateAll(tiles=>tiles.map(el=>el.getBoundingClientRect().top))
  assert.equal(new Set(geometry).size,2)
  await switchTheme.click()
  await shot('ficha-temporada')
  await switchTheme.click()
  await page.setViewportSize({width:1366,height:860})
  await page.locator('.chrome[aria-label="Voltar"]').click()
  await page.locator('.ng-pick:focus').filter({hasText:'Temporada 2'}).waitFor()
  await page.getByRole('button',{name:'Voltar à coleção'}).click()
  await page.locator('.ng-pick:focus').filter({hasText:'2 temporadas'}).waitFor()
  assert.equal(await filter.inputValue(),'星の旅')
  assert.equal(await page.locator('.ng-pagination select').inputValue(),lastPage)
  assert.equal(await page.locator('.ng-formats [aria-pressed=true]').innerText(),'Vídeos')
  await page.goto('https://nagi.invalid/?reader=tracks')
  await hub('library')
  await filter.clear()
  await page.locator('.ng-formats button').filter({hasText:'Áudio'}).click()
  await page.locator('.ng-pick').first().click()
  const currentTrack=page.locator('.work-chapters [aria-current=true]')
  await currentTrack.filter({hasText:'物語 15'}).waitFor()
  assert.equal(await page.locator('.parts-grid').count(),0)
  assert.equal(await page.locator('.work-chapters button').count(),12)
  await shot('faixas')
  await page.locator('.chapter-heading select').selectOption('2')
  assert.equal(await page.locator('.work-chapters button').count(),3)
  await click('Ir ao atual')
  await currentTrack.waitFor()
  await page.evaluate(()=>{window.isTauri=true})
  await currentTrack.click()
  await page.waitForFunction(()=>window.readerRequest?.position===840)
  await page.goto('https://nagi.invalid/?study')
  await hub('review')
  await page.locator('[data-origin="deck:日本語"]').click()
  await page.locator('.ng-day h2').filter({hasText:'日本語'}).waitFor()
  assert.deepEqual(await page.locator('.deck-report dd').allTextContents(),['1','0','0','0','0'])
  assert.equal(await page.locator('.deck-shelf').count(),0)
  await shot('baralho')
  await click('Começar revisão')
  await click('Mais')
  await page.getByRole('button',{name:'Adiar até amanhã'}).waitFor()
  await shot('opcoes-revisao')
  await key('Escape')
  await page.locator('.front').waitFor()
  await key('Space')
  await page.locator('.grades button').last().waitFor()
  await key('Escape')
  await page.locator('.ng-resume').click()
  await page.locator('.grades button').last().waitFor()
  await key('2')
  await page.locator('.ng-finish summary').click()
  assert.match(await page.locator('.ng-finish').innerText(),/1 de 1 sem erro/)
  await shot('session-complete')
  await click('Concluir')
  await hub('cards')
  await page.locator('.browser-results tbody tr').first().waitFor()
  await click('Explorar')
  await click('Colunas')
  await page.getByLabel('Posição',{exact:true}).check()
  await key('Escape')
  await click('Explorar')
  await page.getByRole('button',{name:/Estatísticas ·/}).click()
  await page.locator('.ng-analysis .ng-metrics').first().waitFor()
  await shot('analise-cartoes')
  for(const text of ['Atividade','Memória','Diagnóstico','Algoritmos','Simulação'])await page.locator('.ng-tabs').getByText(text,{exact:true}).click()
  await key('Escape')
  await page.locator('.browser-results tbody tr').filter({hasText:'日本語'}).first().click()
  await click('Prévia')
  const portrait=page.locator('.card-photo[data-portrait=true] img').first()
  await portrait.waitFor()
  assert.equal(await portrait.evaluate(img=>getComputedStyle(img).objectFit),'contain')
  assert.equal(await page.locator('.card-edit').count(),0)
  await click('Personalizar cartão')
  await shot('visual')
  for(const section of ['Visual','Texto','Campos']){
    await page.locator('.card-controls nav').getByText(section,{exact:true}).click()
    assert.ok(await page.locator('.card-controls').evaluate(el=>el.scrollWidth<=el.clientWidth+1))
  }
  await click('Concluir personalização')
  await key('Escape')
  assert.equal(await page.locator('.ng-lexicon,[aria-label="Explorar termos"]').count(),0)
  await page.getByLabel('Selecionar página').check()
  assert.equal(await page.locator('.browser-results tbody :checked').count(),3)
  await shot('manage-selection')
  await hub('progress')
  await page.locator('.study-levels button').last().click()
  await shot('goal')
  await page.locator('.study-counts button').first().click()
  await page.getByLabel('Estado de estudo').selectOption('2')
  await click('Histórico de imersão')
  await page.locator('.chrome[aria-label="Voltar"]').click()
  await page.getByLabel('Estado de estudo').waitFor()
  assert.equal(await page.getByLabel('Estado de estudo').inputValue(),'2')
  await page.goto('https://nagi.invalid/?stage-empty')
  await page.locator('.ng-review').waitFor()
  assert.match(await page.locator('.ng-review').innerText(),/Em dia/)
  await page.locator('.ng-review').click()
  await click('Gerenciar')
  assert.equal(await page.locator('.front,.grades').count(),0)
  assert.deepEqual(errors, [])
  console.log('V01 · duração em ms com ponte simulada', timings)
} catch (e) {
  console.error(e,errors)
  console.error(
    (await page.locator('body').innerText().catch(()=>'')).slice(0, 450),
    await page.evaluate(() => [db.works, actions.slice(-8)]),
    timings,
    errors,
  )
  throw e
} finally {
  await browser.close()
}

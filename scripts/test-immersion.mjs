// Run with node scripts/test-immersion.mjs. Uses a temporary browser profile.
import { chromium } from '@playwright/test'
import { createServer } from 'vite'
import assert from 'node:assert/strict'

const server=await createServer({server:{host:'127.0.0.1',port:0,open:false},logLevel:'error'})
let browser
try{
  await server.listen()
  browser=await chromium.launch({channel:'msedge',headless:true,args:['--disable-gpu']})
  for(const [width,height] of [[1366,768],[1920,1080],[740,670],[390,844]]){
    const page=await browser.newPage({viewport:{width,height},reducedMotion:'reduce'})
    const errors=[]
    page.on('pageerror',e=>errors.push(e.message))
    page.setDefaultTimeout(45000)
    await page.route('**/test-immersion',route=>route.fulfill({contentType:'text/html',body:
      '<meta charset="UTF-8"><link rel="stylesheet" href="/src/collectionHistory.css"><link rel="stylesheet" href="/src/immersionLibrary.css"><link rel="stylesheet" href="/src/design/studyPolish.css"><link rel="stylesheet" href="/src/design/workspaces.css"><main class="im-library"></main>'}))
    await page.goto(server.resolvedUrls.local[0]+'test-immersion')
    await page.evaluate(async()=>{
      const {mountImmersion}=await import('/src/immersionLibraryView.js')
      const works=Array.from({length:17},(_,i)=>({
        id:'entry-'+i,kind:'Novel',personal:{},versions:[],changed:100-i,
        status:'Em andamento',title:'物語'+String.fromCodePoint(0x3042+i)
      }))
      const sessions=works.map((w,i)=>{
        const day='2025-'+(i<10?'12':'11')+'-'+String(28-i).padStart(2,'0')
        return {id:'record-'+i,work:w.id,stamp:Date.parse(day+'T12:00:00'),seconds:60,ranges:[[0,60000]]}
      })
      delete works[0].personal
      sessions.push({work:'entry-0',stamp:0,seconds:0})
      const cards=Array.from({length:50},(_,i)=>({id:String(i),term:'単語'+i,reading:'よみ'+i,kind:'term'}))
      mountImmersion(document.querySelector('main'),{
        works,sessions,cards,examples:cards.map(c=>({work:works[0].id,card:c.id})),
        known:()=>()=>false,cover:()=>'',canRelease:()=>false,settings:[],reviews:[],
        open:w=>{window.selectedWork=w.id}
      })
    })
    const $=sel=>page.locator(sel)
    const click=sel=>$(sel).click()
    const next='.im-pager [data-step=next]'
    const fits=async()=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),String(width))
    await click('.im-pair [data-words=saved]')
    assert.equal(await $('.im-chips span').count(),24)
    await click('dialog '+next)
    assert.equal(await $('.im-chips span').first().innerText().then(t=>t.startsWith('単語24')),true)
    await page.getByLabel('Filtrar palavras').fill('よみ49')
    assert.equal(await $('.im-chips span').count(),1)
    await click('[data-close]')
    await click('[data-lens="1"]')
    await click('.im-list '+next)
    await click('.im-recent [data-detail="5"]')
    assert.equal(await $('[data-part]').first().getAttribute('data-work'),'entry-5')
    await click('[data-close]')
    await click('[data-cv=tab0]')
    const size=await $('.cv-card').count()
    assert.ok(size>=4&&size<=16&&size%2===0)
    await click(next)
    await $('.cv-card').first().click()
    await click('[data-cv=open]')
    assert.equal(await page.evaluate(()=>window.selectedWork),'entry-'+size)
    await fits()
    await click('[data-cv=tab1]')
    const journal=await $('.cv-record').count()
    await click(next)
    await $('.cv-record').first().click()
    assert.equal(await $('dialog[open] .cv-body b').first().textContent(),'物語'+String.fromCodePoint(0x3042+journal))
    await click('[data-cv=close]')
    await click('[data-cv=tab2]')
    assert.equal(await $('.cv-journal article').count(),1)
    await click(next)
    assert.match(await $('.cv-journal article h3').textContent(),/novembro/i)
    await $('[data-day]').first().click()
    const selected=await $('.cv-date-rows button').first().getAttribute('data-log')
    assert.equal(selected,'16')
    assert.match(await $('.cv-summary').innerText(),/17 registros.*17 min/)
    await click('[data-cv=tab1]')
    await click('[data-cv=tab2]')
    assert.equal(await $('.cv-date-rows button').first().getAttribute('data-log'),selected)
    await fits()
    await page.evaluate(async()=>{
      const {mountImmersion}=await import('/src/immersionLibraryView.js')
      const works=Array.from({length:25},(_,i)=>({
        id:'hero-'+i,kind:'Vídeo',part:i+1,path:'ep'+i+'.mkv',
        title:'僕のヒーローアカデミア 第6期 第'+(i+1)+'話',status:'Concluída'
      }))
      window.mountSeason=()=>mountImmersion(document.querySelector('main'),{
        works,sessions:[],cards:[],examples:[],cover:()=>'',settings:[],reviews:[],
        open:w=>{window.opened=w.id},save:payload=>{window.confirmed=payload}
      },{mode:'Estante'})
      window.episodes=works
      window.mountSeason()
    })
    assert.equal(await $('.cv-card').count(),1)
    await click('[data-story="0"]')
    assert.match(await $('.cv-collection-head').innerText(),/25 de 25 episódios/)
    assert.equal(await $('.cv-collection-head select').inputValue(),'6')
    await click('[data-cv=sheet]')
    assert.equal(await page.evaluate(()=>window.opened),'hero-0')
    await page.evaluate(()=>{
      window.episodes.forEach((w,i)=>{
        w.status='Em andamento'
        w.position=i?1424:.3
        w.playback={duration:1432}
        if(i!==19&&i!==20)w.title=w.title.replace(' 第6期','６ 第6期')
      })
      window.mountSeason()
    })
    await click('[data-story="0"]')
    assert.match(await $('.cv-collection-head').innerText(),/0 de 25 episódios/)
    await click('[data-confirm-season]')
    await click('[data-cv=cancel]')
    assert.equal(await page.evaluate(()=>window.confirmed),undefined)
    await click('[data-confirm-season]')
    await click('dialog[open] [type=submit]')
    const saved=await page.evaluate(()=>window.confirmed)
    assert.equal(saved.ops.length,25)
    assert.ok(saved.ops.every(op=>op.kind==='personal'&&op.status==='Concluída'&&!op.session&&!op.resume))
    assert.deepEqual(saved.create,[])
    await fits()
    await page.evaluate(async()=>{
      const {mountImmersion}=await import('/src/immersionLibraryView.js')
      const sessions=Array.from({length:55},(_,i)=>({id:'s'+i,work:'hero-0',stamp:Date.parse('2026-12-22T18:00:00')-i*120000,seconds:60}))
      mountImmersion(document.querySelector('main'),{
        works:window.episodes,sessions,cards:[],examples:[],cover:()=>'',settings:[],reviews:[]
      },{mode:'Calendário'})
    })
    assert.equal(await $('.cv-date-rows button').count(),55)
    assert.ok(await $('.cv-date-rows').evaluate(el=>el.scrollHeight>el.clientHeight && el.clientHeight<=380))
    assert.ok(await $('.cv-month article').evaluate(el=>el.clientHeight<1000))
    await fits()
    assert.deepEqual(errors,[])
    await page.close()
    console.log(width,'OK · vocabulário, obra, estante, diário e calendário')
  }
}finally{
  await browser?.close()
  await server.close()
}

import { exerciseDefinition } from './definition.edge.mjs'
import { exerciseQuality } from './quality.edge.mjs'
// The Windows CI runner has Edge. The Rust integration suite independently
// checks the same boundary with real files and a temporary SQLite profile.
import { expect, it } from 'vitest'
import { exerciseImport } from './import.edge.mjs'
import { exerciseSettings } from './settings.edge.mjs'
import { exerciseReader } from './reader.edge.mjs'
const run = process.env.NAGI_BROWSER_TESTS === '1' ||
  (process.platform === 'win32' && process.env.GITHUB_ACTIONS === 'true')

it.runIf(run)('valida coleção, leitura, recortes, prévias e processamento no Edge', async()=>{
  const { createServer }=await import('vite')
  const { chromium, expect:assertUI }=await import('@playwright/test')
  const server=await createServer({server:{host:'127.0.0.1',port:0,open:false},logLevel:'error'})
  let browser
  try {
    await server.listen()
    browser=await chromium.launch({channel:process.env.NAGI_TEST_CHROMIUM?'':'msedge',headless:true,
      executablePath:process.env.NAGI_TEST_CHROMIUM||undefined})
    await exerciseReader(browser,server.resolvedUrls.local[0])
    await exerciseStudio(browser,server.resolvedUrls.local[0])
    await exerciseQuality(browser,server.resolvedUrls.local[0])
    await exerciseImport(browser,server.resolvedUrls.local[0])
    const page=await browser.newPage({viewport:{width:1366,height:768},reducedMotion:'reduce'})
    page.setDefaultTimeout(15000)
    const errors=[]
    page.on('pageerror',e=>errors.push(e.message))
    await page.addInitScript(()=>{
      const files=['５','４','３','２','１'].map(n=>'D:/メダリスト（'+n+'）.epub')
      files.push('D:/メダリスト（３）- cópia.epub','D:/Novel/メダリスト（１）.epub')
      const db={settings:[],cards:[],examples:[],reviews:[],packages:[],levels:[],sources:[],
        sessions:[{id:'s',work:'first',stamp:Date.now(),seconds:90,manual:0}],
        works:[{id:'first',title:'夏の手紙',kind:'Novel',status:'Em andamento',path:'D:/book.txt',
          progress:'Trecho 3',changed:1,position:3,subtitle:'',cover:''}]}
      let saved,failOnce=true
      window.__TAURI_INTERNALS__={
        convertFileSrc:s=>s,
        transformCallback:()=>1,
        invoke:async(cmd,args={})=>{
          if(cmd==='plugin:dialog|open')return files
          const {action,payload:p}=args
          if(action==='snapshot')return structuredClone(db)
          if(action==='explore')return ['メダリスト','メダリスト 外伝'].map((title,i)=>({
            key:'anilist:'+i,provider:'AniList',title,kind:'Mangá',format:'MANGA',year:2020+i,cover:'https://s4.anilist.co/'+i+'.png'
          }))
          if(action==='catalogCover')return 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw=='
          if(action==='identify'&&p.op==='save'&&p.state==='manual'){(window.confirmed??=[]).push(p); return true}
          if(action==='library'&&p.op==='inspectImport'){
            const novel=p.path.includes('/Novel/')
            return {digest:(novel?'n':'m')+p.path.match(/（(.)）/)[1],bytes:48,
              duplicate:'',kind:novel?'Novel':'Mangá'}
          }
          if(action==='library'){
            if(p.op==='saveImport'){saved=structuredClone(p);return 1}
            if(p.op==='batchItems')return db.works.filter(w=>w.batch===p.batch)
              .map(w=>({digest:w.digest,work:w.id,title:w.title,path:w.path,kind:w.kind,trashed:0}))
            if(p.op==='undoImport'){
              if(!p.ids.every(id=>db.works.some(w=>w.id===id&&w.batch===p.batch)))throw Error('Lote incorreto')
              db.works=db.works.filter(w=>!p.ids.includes(w.id))
              return p.ids.length
            }
            if(p.op==='dismissImport')saved=undefined
            if(p.op==='listImports')return {root:'D:/Biblioteca',list:saved?[{
              batch:saved.batch,saved:Date.now(),title:saved.rows[0].plan.title,total:saved.rows.length
            }]:[]}
            if(p.op==='resumeImport')return {...saved,confirmed:db.works.filter(w=>w.batch===p.batch)
              .map(w=>({digest:w.digest,work:w.id,trashed:0}))}
          }
          if(action==='library'&&p.op==='organizeParts'){
            for(const item of p.items){
              const w=db.works.find(w=>w.id===item.work)
              w.partPlan=JSON.stringify(item.plan)
              w.part=item.plan.number
            }
            return p.items.length
          }
          if(action==='addWork'){
            if(failOnce&&p.digest==='m３'){failOnce=false;throw Error('Arquivo indisponível')}
            if(db.works.some(w=>w.digest===p.digest))throw Error('Já importado')
            db.works.push({...db.works[0],...p,id:p.digest,importBatch:p.batch,position:0,progress:'',partPlan:JSON.stringify(p.plan)})
            return p.digest
          }
          if(action==='trash'){db.works=db.works.filter(w=>!p.ids.includes(w.id));return true}
          if(action==='library'&&p.op==='status')return {folders:[],jobs:[],proposals:[],problems:[]}
          return null
        }
      }
    })
    await page.goto(server.resolvedUrls.local[0], { timeout: 60000 })
    const button=name=>page.getByRole('button',{name,exact:true})
    const fits=async()=>expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)
    await button('Continuar').waitFor()
    await exerciseSettings(page)
    await fits()
    await button('Biblioteca').click()
    await page.getByRole('searchbox',{name:'Buscar na biblioteca'}).fill('夏')
    await button('Filtros e ordenação').click()
    await button('Lista').click()
    await button('Ver resultados').click()
    await page.locator('.ng-shelf-list .ng-pick').waitFor()
    await button('Adicionar obra').click()
    await page.locator('.batch-entry').click()
    await button('Adicionar arquivos').click()
    await button('Identificar e importar 6').waitFor()
    await assertUI(button('Por parte')).toHaveAttribute('aria-pressed','true')
    await button('Manter na origem').click()
    await page.setViewportSize({width:920,height:720})
    await fits()
    await button('Identificar e importar 6').click()
    await button('Identificar depois').click()
    await button('Identificar depois').click()
    await button('1 rascunho').click()
    await page.getByText('Arquivo indisponível',{exact:true}).waitFor()
    await button('Salvar rascunho').click()
    await button('Adicionar obra').click()
    await page.locator('.batch-entry').click()
    await button('Retomar lote').click()
    await button('Identificar e importar 1').click()
    await button('Identificar depois').click()
    await page.getByText(/Importação concluída/).waitFor()
    expect(await page.locator('.import-file').count()).toBe(1)
    await assertUI(page.locator('.int-summary')).toContainText('6 itens ativos')
    await button('Desfazer lote').waitFor()
    await button('Desfazer lote').click()
    expect(await page.locator('.import-view .arrange-line').count()).toBe(6)
    await button('Enviar à lixeira').click()
    await page.getByRole('dialog').waitFor({state:'hidden'})
    await fits()
    // A second import exercises the direct shortcut, edits scoped to one
    // edition, a swap, and the route from the result to the source files.
    await button('Filtros e ordenação').click()
    await button('Importar em lote').click()
    await button('Adicionar arquivos').click()
    await button('Identificar e importar 6').waitFor()
    const input=(label,n)=>page.getByLabel(label+' de メダリスト（'+n+'）.epub',{exact:true})
    const selectPart=async n=>page.locator('.int-row').filter({hasText:'メダリスト（'+n+'）.epub'}).first().click()
    await selectPart('２')
    await input('Título','２').fill('Medalist')
    await button('Aplicar título a mais 4 arquivos do grupo').click()
    await button('Confirmar título').click()
    await selectPart('４')
    expect(await input('Título','４').inputValue()).toBe('Medalist')
    await selectPart('２')
    await input('Volume','２').fill('4')
    await assertUI(button('Identificar e importar 4')).toBeEnabled()
    await assertUI(button('2 rascunhos')).toBeVisible()
    await selectPart('４')
    await input('Volume','４').fill('2')
    await button('Identificar e importar 6').click()
    // One confirmation per edition, including covers, with no automatic writes.
    await button('Identificar depois').waitFor()
    await assertUI(page.locator('.id-candidate')).toHaveCount(2)
    await assertUI(page.locator('.id-candidate img')).toHaveCount(2)
    await assertUI(button('Confirmar e continuar')).toBeDisabled()
    expect(await page.evaluate(()=>window.confirmed)).toBeUndefined()
    await page.locator('.id-candidate').last().click()
    await button('Confirmar e continuar').click()
    expect(await page.evaluate(()=>window.confirmed)).toBeUndefined()
    await button('Identificar depois').click()
    await page.getByText(/Importação concluída/).waitFor()
    const savedMatches=await page.evaluate(()=>window.confirmed)
    expect(savedMatches).toHaveLength(5)
    expect(savedMatches.every(x=>x.result.key==='anilist:1' && x.local.kind==='Mangá')).toBe(true)
    expect(savedMatches.map(x=>x.local.volume).sort()).toEqual([1,2,3,4,5])
    await selectPart('２')
    await button('Ver obra').click()
    await page.locator('h1').first().click({button:'right'})
    expect(await page.locator('.nagi-menu').count()).toBe(0)
    const part=page.locator('.ep-card[data-work-id]').first()
    if(await part.isVisible()){
      await part.click({button:'right'})
      await page.getByRole('menuitem',{name:'Registrar progresso'}).waitFor()
      expect(await page.getByRole('menuitem',{name:/Copiar texto|Voltar|Buscar e executar comandos/}).count()).toBe(0)
      await page.keyboard.press('Escape')
    }
    await button('Opções da obra').click()
    await page.getByRole('menuitem',{name:'Organizar partes'}).click()
    await button('Sugerir pelos arquivos').click()
    expect(await page.locator('.arrange-line').count()).toBe(5)
    expect(await input('Volume','２').inputValue()).toBe('2')
    expect(await input('Volume','４').inputValue()).toBe('4')
    await button('Salvar numeração').click()
    await page.locator('.arrange-view').waitFor({state:'hidden'})
    await fits()
    expect(errors).toEqual([])
    await page.close()
    await exerciseDefinition(browser,server.resolvedUrls.local[0])
  } finally {
    await browser?.close()
    await server.close()
  }
},240000)

async function exerciseStudio(browser,url){
  const p=await browser.newPage({viewport:{width:390,height:780}})
  await p.route('**/studio-test',r=>r.fulfill({contentType:'text/html',body:'<main></main>'}))
  await p.goto(url+'studio-test')
  await p.evaluate(`(async()=>{
    const {mountStudio}=await import('/src/clipStudio.js')
    await import('/src/clipStudio.css')
    const c=document.createElement('canvas')
    c.width=150;c.height=100
    const ctx=c.getContext('2d')
    ctx.fillStyle='#fff';ctx.fillRect(0,0,150,100)
    ctx.fillStyle='#172133';ctx.fillRect(30,10,110,80)
    const photo=c.toDataURL('image/jpeg')
    window.times=[]
    mountStudio(document.querySelector('main'),{start:12,end:14,at:13,frame:async t=>{
      window.times.push(t)
      return photo
    },commit:x=>window.selection=x})
  })()`)
  await p.locator('summary').click()
  await p.locator('[data-cmd=rank]').click()
  await p.locator('.choices button').nth(2).waitFor()
  expect(await p.evaluate(()=>window.times)).toHaveLength(5)
  await p.locator('.choices button').first().click()
  await p.locator('[data-opt=up]').check()
  await p.locator('[data-cmd=apply]').click()
  expect(await p.evaluate(()=>[window.selection.frame,window.selection.image.startsWith('data:image/jpeg'),document.querySelector('.shot canvas').width,document.body.scrollWidth<=innerWidth])).toEqual([13,true,300,true])
  await p.locator('[data-cmd=reset]').click()
  expect(await p.evaluate(()=>window.selection)).toBeNull()
  await p.close()
}

// The Windows CI runner has Edge. The Rust integration suite independently
// checks the same boundary with real files and a temporary SQLite profile.
import { expect, it } from 'vitest'
import { exerciseSettings } from './settings.edge.mjs'
import { exerciseReader } from './reader.edge.mjs'
const run = process.env.NAGI_BROWSER_TESTS === '1' ||
  (process.platform === 'win32' && process.env.GITHUB_ACTIONS === 'true')

it.runIf(run)('valida coleção, leitura, recortes, prévias e processamento no Edge', async()=>{
  const { createServer }=await import('vite')
  const { chromium }=await import('@playwright/test')
  const server=await createServer({server:{host:'127.0.0.1',port:0,open:false},logLevel:'error'})
  let browser
  try {
    await server.listen()
    browser=await chromium.launch({channel:'msedge',headless:true})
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
          if(action==='library'&&p.op==='inspectImport'){
            const novel=p.path.includes('/Novel/')
            return {digest:(novel?'n':'m')+p.path.match(/（(.)）/)[1],bytes:48,
              duplicate:'',kind:novel?'Novel':'Mangá'}
          }
          if(action==='library'){
            if(p.op==='saveImport')saved=structuredClone(p)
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
            db.works.push({...db.works[0],...p,id:p.digest,position:0,progress:'',partPlan:JSON.stringify(p.plan)})
            return p.digest
          }
          if(action==='trash'){db.works=db.works.filter(w=>!p.ids.includes(w.id));return true}
          if(action==='library'&&p.op==='status')return {folders:[],jobs:[],proposals:[],problems:[]}
          return null
        }
      }
    })
    await page.goto(server.resolvedUrls.local[0])
    const button=name=>page.getByRole('button',{name,exact:true})
    const fits=async()=>expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)
    await button('Continuar').waitFor()
    await exerciseSettings(page)
    await fits()
    await button('Biblioteca').click()
    await page.getByRole('searchbox',{name:'Buscar na biblioteca'}).fill('夏')
    await button('Lista').click()
    await page.locator('.collection-list .workbtn').waitFor()
    await button('Adicionar obra').click()
    await page.locator('.batch-entry').click()
    await button('Adicionar arquivos').click()
    await button('Importar 6').waitFor()
    await button('Ordenar por parte').click()
    await button('Manter na origem').click()
    await page.setViewportSize({width:920,height:720})
    await fits()
    await button('Importar 6').click()
    await page.getByText('Arquivo indisponível',{exact:true}).waitFor()
    await page.locator('.import-view footer').getByText('Fechar',{exact:true}).click()
    await button('Adicionar obra').click()
    await page.locator('.batch-entry').click()
    await button('Retomar lote').click()
    await button('Importar 1').click()
    await page.getByText(/Importação concluída/).waitFor()
    expect(await page.locator('.import-file').count()).toBe(6)
    await button('Desfazer lote').waitFor()
    await button('Desfazer lote').click()
    expect(await page.locator('.import-view .arrange-line').count()).toBe(6)
    await button('Enviar à lixeira').click()
    await page.getByRole('dialog').waitFor({state:'hidden'})
    await fits()
    // A second import exercises the direct shortcut, edits scoped to one
    // edition, a swap, and the route from the result to the source files.
    await button('Importar em lote').click()
    await button('Adicionar arquivos').click()
    await button('Importar 6').waitFor()
    const input=(label,n)=>page.getByLabel(label+' de メダリスト（'+n+'）.epub',{exact:true})
    await input('Título','２').fill('Medalist')
    await button('Aplicar título a mais 4 arquivos do grupo').click()
    expect(await input('Título','４').inputValue()).toBe('Medalist')
    await input('Volume','２').fill('4')
    expect(await button('Importar 6').isDisabled()).toBe(true)
    await input('Volume','４').fill('2')
    await button('Importar 6').click()
    await page.getByText(/Importação concluída/).waitFor()
    await page.locator('.import-file').filter({hasText:'メダリスト（２）.epub'})
      .getByRole('button',{name:'Ver obra'}).click()
    await button('Organizar partes').click()
    await button('Sugerir pelos arquivos').click()
    expect(await page.locator('.arrange-line').count()).toBe(5)
    expect(await input('Volume','２').inputValue()).toBe('2')
    expect(await input('Volume','４').inputValue()).toBe('4')
    await button('Salvar numeração').click()
    await page.locator('.arrange-view').waitFor({state:'hidden'})
    await fits()
    expect(errors).toEqual([])
    await page.close()
    await exerciseReader(browser,server.resolvedUrls.local[0])
  } finally {
    await browser?.close()
    await server.close()
  }
},120000)

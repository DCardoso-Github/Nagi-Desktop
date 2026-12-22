// The Windows CI runner has Edge. The Rust integration suite independently
// checks the same boundary with real files and a temporary SQLite profile.
import { expect, it } from 'vitest'
const run = process.env.NAGI_BROWSER_TESTS === '1' ||
  (process.platform === 'win32' && process.env.GITHUB_ACTIONS === 'true')

it.runIf(run)('opera a coleção no Edge com um lote misto e mídia repetida', async()=>{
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
          if(action==='addWork'){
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
    await button('Desfazer lote').waitFor()
    await button('Desfazer lote').click()
    await button('Enviar à lixeira').click()
    await page.getByRole('dialog').waitFor({state:'hidden'})
    await fits()
    expect(errors).toEqual([])
  } finally {
    await browser?.close()
    await server.close()
  }
},90000)

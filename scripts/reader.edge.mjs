import {expect} from 'vitest'

export async function exerciseReader(browser,base){
  const page=await browser.newPage({viewport:{width:1060,height:730},reducedMotion:'reduce'})
  const errors=[]
  page.setDefaultTimeout(9000)
  page.on('pageerror',e=>errors.push(e.message))
  await page.route('**/src/main.tsx*',route=>route.fulfill({
    contentType:'application/javascript',body:'import "/scripts/reader.fixture.jsx"'
  }))
  await page.addInitScript(()=>{
    window.framesRequested=[]
    window.__TAURI_EVENT_PLUGIN_INTERNALS__={unregisterListener:()=>{}}
    window.__TAURI_INTERNALS__={
      convertFileSrc:s=>s,metadata:{currentWindow:{label:'reader'},currentWebview:{label:'reader'}},
      transformCallback:()=>1,unregisterCallback:()=>{},
      invoke:async(cmd,{action,payload:p}={})=>{
        if(cmd==='plugin:event|listen')return 1
        if(action==='correctSession'){window.correction=p;return p.id}
        if(action==='openWork')return {path:'D:/book.txt',content:'最初の行。\nスケートの練習。\n最後の行。'}
        if(action==='annotations')return {chapters:[],pages:[],items:[]}
        if(action==='patterns'||action==='lookup')return []
        if(action==='mpv'&&p.op==='frame'){
          window.framesRequested.push(p.time)
          const src='data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="32" height="16"></svg>')+'#'+p.time
          if(p.time===5)return new Promise(resolve=>{window.releaseFirst=()=>resolve(src)})
          return src
        }
        return null
      }
    }
  })
  const go=mode=>page.goto(base+'?'+mode)
  const button=name=>page.getByRole('button',{name,exact:true})
  const fits=async()=>expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)
  try {
    await go('panel')
    const inspect=()=>page.locator('.panel-trigger img').evaluate(async img=>{
      await img.decode()
      const ctx=document.createElement('canvas').getContext('2d')
      ctx.drawImage(img,0,0,1,1)
      const [r,,b]=ctx.getImageData(0,0,1,1).data
      return [img.naturalWidth,img.naturalHeight,b>r?'blue':'red']
    })
    expect(await inspect()).toEqual([400,300,'blue'])
    await button('Ajustar quadro').click()
    const paper=page.locator('.panel-paper canvas')
    await paper.waitFor()
    await page.evaluate(()=>Promise.all(document.getAnimations().filter(a=>a.effect.getTiming().iterations!==Infinity)
      .map(a=>a.finished.catch(()=>{}))))
    const box=await paper.boundingBox()
    await page.mouse.move(box.x+box.width*.9,box.y+box.height*.4)
    await page.mouse.down()
    await page.mouse.move(box.x+box.width*.1,box.y+box.height*.1,{steps:5})
    await page.mouse.up()
    await button('Usar quadro').click()
    const [width,height,color]=await inspect()
    expect(color).toBe('red')
    expect(Math.abs(width-320)).toBeLessThan(6)
    expect(Math.abs(height-180)).toBeLessThan(6)
    await button('Ajustar quadro').click()
    await button('Restaurar sugestão').click()
    await button('Cancelar').click()
    expect(await inspect()).toEqual([width,height,color])
    await button('Ajustar quadro').click()
    await button('Restaurar sugestão').click()
    await page.getByRole('slider',{name:'Esquerda'}).press('ArrowRight')
    await button('Usar quadro').click()
    expect(await inspect()).toEqual([399,300,'blue'])
    await fits()

    await go('clip')
    await page.waitForFunction(()=>window.framesRequested.length>0)
    expect(await button('Criar cartão').isDisabled()).toBe(true)
    await page.getByRole('slider').press('Home')
    await page.locator('.clip-frame img').waitFor()
    await page.evaluate(()=>window.releaseFirst())
    await page.getByLabel('Depois (s)').fill('1.5')
    await button('Criar cartão').click()
    const [clip,src]=await page.evaluate(()=>window.selected)
    expect(clip).toMatchObject({s:3,e:8.5})
    expect(src.endsWith('#3')).toBe(true)

    await go('queue')
    await page.getByRole('button',{name:/Atenção/}).click()
    await page.getByLabel('Buscar na fila').fill('めだりすと')
    expect(await page.getByRole('listitem').count()).toBe(2)
    expect(await button('Reprocessar メダリスト 2').isDisabled()).toBe(true)
    await button('Repetir falhas visíveis (1)').click()
    expect(await page.evaluate(()=>window.changed)).toEqual({op:'batch',action:'missing',ids:['1']})
    await page.setViewportSize({width:800,height:680})
    await fits()

    await go('session')
    expect(await page.getByLabel('Segundos',{exact:true}).inputValue()).toBe('1')
    expect(await button('Salvar correção').isDisabled()).toBe(true)
    await page.getByLabel('Data da sessão').fill('2026-12-20')
    await page.getByLabel('Observação').fill('teste')
    await button('Salvar correção').click()
    const change=await page.evaluate(()=>window.correction)
    expect(change).toMatchObject({id:'session-id',work:'book',seconds:61,note:'teste',before:{seconds:61,note:'a'}})
    expect(change.stamp-change.before.stamp).toBe(2*86400000)
    expect(change).not.toHaveProperty('position')
    await go('novel')
    await page.locator('#seg-0').waitFor()
    await page.keyboard.press('Control+f')
    const field=page.getByLabel('Texto da busca')
    await field.fill('すけーと')
    await page.getByText('1 resultado',{exact:true}).waitFor()
    await field.evaluate(el=>el.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',isComposing:true,bubbles:true})))
    expect(await field.isVisible()).toBe(true)
    await field.press('Enter')
    await page.locator('#seg-1[aria-current=true]').waitFor()
    expect(errors).toEqual([])
  } catch(e){
    throw new Error([e.message,...errors,await page.evaluate(()=>window.notice),
      (await page.locator('body').innerText()).slice(0,420)].filter(Boolean).join('\n'))
  } finally {
    await page.close()
  }
}

import {mkdir} from 'node:fs/promises'
import {expect} from 'vitest'

export async function exerciseReader(browser,base){
  const page=await browser.newPage({viewport:{width:1060,height:730},reducedMotion:'reduce'})
  const errors=[]
  page.setDefaultTimeout(9000)
  page.on('pageerror',e=>errors.push(e.stack||e.message))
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
        if(action==='cloud'){
          if(p.op!=='drive')throw Error('O teste requer o transporte direto da Nagi.')
          const settings=window.cloudOptions??={provider:'microsoft',google:true,microsoft:true,
            device:'10000000-0000-4000-a000-000000000002',last:0,report:null}
          switch(p.cmd){
            case 'sources':return [
              {slot:'dictionary',id:'Vocabulário japonês',kind:'Dicionário',title:'Vocabulário japonês',enabled:0},
              {slot:'bank',id:'pronunciation',kind:'Áudio',title:'Pronúncias'},
              {slot:'voice',id:'example',kind:'Frase',title:'桜'},
              {slot:'image',id:'example',kind:'Imagem',title:'桜'}]
            case 'prepare':return {size:100,ext:({dictionary:'gz',voice:'opus',image:'jpg',bank:'db'})[p.key.split(':')[0]]}
            case 'digest':return {sha:'a'.repeat(64)}
            case 'release':return true
            case 'review':return ''
            case 'login':settings.provider=p.provider;return {...settings}
            case 'logout':settings.provider=null;settings.report=null;return true
            case 'status':return structuredClone(settings)
            case 'http':
              if(p.method==='GET'&&p.path.endsWith('/special/approot'))return {id:'root'}
              if(p.method==='GET')return p.provider==='google'?{files:[]}:{value:[]}
              if(p.json?.works?.some(w=>w.path))throw Error('Caminho de obra no manifesto.')
              return {id:'manifest'}
            case 'exchange':
              window.lastChoice=p.choices
              settings.report={conflicts:settings.last&&!p.choices?.key&&settings.provider==='microsoft'?
                [{key:'sample',local:'桜 · cerejeira',remote:'桜 · flor de cerejeira'}]:[]}
              return {version:1,vault:p.vault,device:p.device,cards:{},examples:{},reviews:[],works:[]}
            case 'commit':
              if(p.partial)return true
              window.dictionaryStates=p.states
              settings.catalog=p.catalog
              settings.last=p.last
              return true
            default:throw Error('Comando da nuvem inesperado: '+p.cmd)
          }
        }
        if(action==='playQueue')return {works:[],ops:[]}
        if(action==='companion'){
          if(p.op==='start')return {id:'demo',code:'código simulado para o teste de interface'}
          return {active:false,peer:'',frame:p.frame,command:null}
        }
        if(action==='correctSession'){window.correction=p;return p.id}
        if(action==='session'){(window.savedSessions??=[]).push(p);return p.id}
        if(action==='audioOptions')return []
        if(action==='frequencies'&&location.search==='?narrated')return []
        if(action==='frequencies')return [{dict:'Acento',kind:'pitch',info:JSON.stringify({reading:'れんしゅう',pitches:[{position:0}]})}]
        if(action==='skipTimes'){
          (window.analyzed??=[]).push(p)
          return {results:[{skipType:'ed',interval:{startTime:65,endTime:76},episodeLength:80}]}
        }
        if(action==='episodeChapters')return {duration:80,chapters:[{start_time:10,end_time:18,tags:{title:'Opening'}}]}
        if(action==='readerTerms')return {cards:[],examples:[],decks:[{deck:'Imersão'}]}
        if(action==='readerStudyIndex')return {cards:[],settings:[]}
        if(action==='levels')return [{term:'練習',reading:'れんしゅう',level:'N5'}]
        if(action==='library' && p.op==='studySample')return {total:8,readable:6,characters:24,span:42,
          lines:Array.from({length:6},()=>({body:'猫です。'}))}
        if(action==='recoverExampleAudio'){window.recovered=p;return true}
        if(location.search==='?examples'||location.search==='?reinforce'||location.search==='?original'){
          if(action==='exampleAudio')return '/scripts/fixtures/Umibe.wav'
          const body=location.search==='?original'?'猫が食べた。':'🐈猫が食べた。'
          if(action==='library' && p.op==='findExamples')return p.includeFuture ?
            [{work:'tv',kind:'Vídeo',title:'夜',line:1,position:10,body,fileRevision:'rev',processingRevision:7}] : []
          if(action==='openWork')return {linked:[{s:2,e:4,body:'朝。'},{s:10,e:12,body}],streams:[]}
          if(action==='lookup')return ['one','two'].map(ref=>({
            ref,kind:'term',source:ref,definition:ref,term:'食べる',reading:'たべる'}))
        }
        const linked=['練習を','続ければ、','きっと上手になる。','もう一度やってみよう。','大丈夫だよ。','うん、頑張るよ！','私も一緒に滑る。','ありがとう。'].map((body,i)=>({s:10+i*2,e:12+i*2,body}))
        if(action==='capture'){window.captured=p;localStorage.setItem('test.clip',JSON.stringify(p.clip));return {created:true}}
        if(action==='captureDetails')return JSON.parse(localStorage.getItem('test.clip'))
        if(action==='openWork'&&['?interval','?listening'].includes(location.search))return {path:'D:/tv.mkv',streams:[
          {codec_type:'audio',codec_name:'aac',channels:2,tags:{language:'jpn'}},
          {codec_type:'audio',codec_name:'aac',channels:2,tags:{language:'por'}},
          {codec_type:'subtitle',codec_name:'subrip',tags:{language:'jpn'}},
          ...['por','spa','deu','eng','ita','ara','fra','kor'].map(language=>({codec_type:'subtitle',codec_name:'subrip',tags:{language}}))
        ],linked}
        if(action==='playback')return '/scripts/fixtures/Umibe.wav'
        if(action==='annotations'&&location.search==='?narrated')return {audio:'/scripts/fixtures/Umibe.wav',chapters:[],pages:[],items:[
          {field:'sync',value:JSON.stringify(['冬の朝、静かな町に雪が降っていた。','駅に着いたころには、もう空が明るくなっていた。','「海っていう名前だよ」と先生が言った。','氷の上で何度も転んだ。','それでも、もう一度立ち上がった。','朝の練習を終え、𠮷田さんと午後の練習について話した。','「一緒に滑ると、いつもより楽しいね。」','氷の上を進むたび、冷たい空気が頬に触れた。','きっと、明日もまたここに来る。','その日の夜、次の試合に向けて練習の計画を立てた。'].map((body,i)=>({s:2*i,e:2*i+2,body})))}
        ]}
        if(action==='lookup'&&location.search==='?interval')return [
          {term:'練習',reading:'れんしゅう',source:'JMdict',details:{tags:['n','usually kana',' ']},kind:'term',ref:'t/1',definition:'技能を身につけるために繰り返して習うこと。'},
          {term:'練習',reading:'れんしゅう',source:'学習辞典',kind:'term',ref:'t/2',definition:'<ruby>練<rt>れん</rt>習<rt>しゅう</rt></ruby>を重ねる。'},
        ]
        if(action==='lookup'&&location.search==='?narrated')return [
          {term:'って',reading:'って',source:'文型辞典',kind:'grammar',ref:'g/1',definition:'[意味]\n人や物の名前を紹介する表現。\n[接続]\n名詞 ＋ って\n[例文]\n「海っていう名前だよ。」'},
          {term:'って',reading:'って',source:'文型辞典',kind:'grammar',ref:'g/2',definition:'って〈<ruby>伝<rt>でん</rt>聞<rt>ぶん</rt></ruby>〉\n人から聞いたことを伝える。\n❶ 明日は雪だって。\nhttps://example.org/main#test'}
        ]
        if(action==='lookup'&&location.search==='?journey')return [{term:'練習',reading:'れんしゅう',ref:'j/1',definition:'技能を身につけるために繰り返して習うこと。',source:'学習辞典',kind:'term'}]
        if(action==='openWork'&&['?journey','?narrated'].includes(location.search))return {path:'D:/book.txt',content:[
          '冬の朝、静かな町に雪が降っていた。','駅に着いたころには、もう空が明るくなっていた。',
          location.search==='?narrated'?'「海っていう名前だよ」と先生が言った。':'「今日も早いね」と先生が言った。','氷の上で何度も転んだ。それでも、もう一度立ち上がった。',
          '朝の練習を終え、𠮷田さんと午後の練習について話した。','「一緒に滑ると、いつもより楽しいね。」',
          '氷の上を進むたび、冷たい空気が頬に触れた。','きっと、明日もまたここに来る。',
          'その日の夜、次の試合に向けて練習の計画を立てた。'].join('\n')}
        if(action==='openWork')return {path:'D:/book.txt',content:'最初の行。\nスケートの練習。\n最後の行。'}
        if(action==='annotations')return {chapters:[],pages:[],items:[]}
        if(action==='patterns'||action==='lookup')return []
        if(action==='mpv'&&p.op==='time'){window.seekTarget=p.value;return true}
        if(action==='mpv'&&p.op==='frame'){
          window.framesRequested.push(p.time)
          if(location.search==='?interval') {
            const video=document.createElement('video')
            video.muted=true
            const ready=new Promise(resolve=>{video.onseeked=()=>resolve(true);video.onerror=()=>resolve(false)})
            video.src='/scripts/fixtures/Umibe.mp4'
            video.currentTime=p.time
            if(!await ready)return ''
            const c=document.createElement('canvas')
            c.width=320;c.height=180;c.getContext('2d').drawImage(video,0,0,320,180)
            return c.toDataURL('image/jpeg')
          }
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
    await go('practice')
    await button('Ditado').click()
    const answer=page.getByLabel('Escreva o que ouviu')
    await answer.fill('海す。')
    await button('Conferir escrita').click()
    await page.getByText('1 diferença de escrita').waitFor()
    await answer.fill('ウミ です')
    await button('Conferir escrita').click()
    await page.getByText('A escrita confere.').waitFor()
    await button('Todos os treinos').click()
    await button('Shadowing').click()
    await page.locator('audio').dispatchEvent('ended')
    await button('Interromper pausa').click()
    await button('Todos os treinos').click()
    await button('Escuta').click()
    await page.getByText('Filtrar frases',{exact:true}).click()
    await button('Só erros').click()
    await page.getByText('Frase 1 de 1').waitFor()
    await button('Revelar frase').click()
    expect(await page.locator('.ear-prompt mark').textContent()).toBe('海')
    await button('Só erros').click()
    await button('Ouvir frase').click()
    await page.waitForFunction(()=>document.querySelector('audio').currentTime>0)
    await button('Pausar frase').click()
    await button('Avançar ao fim').click()
    await page.locator('audio').dispatchEvent('ended')
    await page.getByText('Frase 2 de 2').waitFor()
    await button('Pausar frase').click()
    await button('Revelar frase').click()
    expect(await page.locator('.ear-prompt mark').textContent()).toBe('猫')
    await button('Difícil').click()
    await button('Repetir difíceis · 1').click()
    await page.getByText('Frase 1 de 1').waitFor()
    await button('Revelar frase').click()
    expect(await page.locator('.ear-prompt mark').textContent()).toBe('猫')
    await button('Entendi').click()
    await page.getByText('Nenhuma fala difícil pendente nesta seleção.').waitFor()
    await button('Voltar à seleção').click()
    await go('coverage')
    await page.getByText(/6 de 8 trechos com texto/).waitFor()
    await button('Ver termos por frequência').click()
    expect(await page.locator('.profile-words').textContent()).toContain('猫')
    await go('original')
    await button('Procurar na narração original').click()
    await button('Ouvir trecho').waitFor()
    expect(await button('Usar este áudio').isDisabled()).toBe(true)
    await button('Ouvir trecho').click()
    await button('Usar este áudio').click()
    await page.getByText('Áudio adicionado',{exact:true}).waitFor()
    expect(await page.evaluate(()=>window.recovered)).toMatchObject({card:'keep',example:'empty',work:'tv',clip:{start:9.88,end:12.16}})
    await go('reinforce')
    await page.locator('.example-choice').click()
    await page.getByLabel('Incluir trechos além do meu progresso').check()
    await page.locator('.example-choice').click()
    await button('Ouvir recorte').click()
    await page.waitForFunction(()=>document.querySelector('audio')?.currentTime>0)
    await button('Adicionar ao cartão').click()
    await page.waitForFunction(()=>window.captured)
    expect(await page.evaluate(()=>window.captured)).toMatchObject({
      card:'keep',definition:'comer',work:'tv',target:'食べた',offset16:4,pos:10,deck:'日本語',
    })
    await go('examples')
    await button('Na minha biblioteca').click()
    await page.getByText(/Nenhum exemplo neste intervalo/).waitFor()
    await page.getByLabel('Incluir trechos além do meu progresso').check()
    await page.getByRole('button',{name:'Só i+1 · 1'}).click()
    expect(await page.locator('.example-choice mark').textContent()).toBe('食べた')
    await page.locator('.example-choice').click()
    await button('Adicionar cartão').click()
    await page.waitForFunction(()=>window.captured)
    expect(await page.evaluate(()=>window.captured)).toMatchObject({
      work:'tv',target:'食べた',offset16:4,pos:10,end:12,term:'食べる',reading:'たべる',
      ref:'two',processingRevision:7,clip:{first:1,track:0,start:9.88,end:12.16},
    })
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
    await button('Mais opções da obra').click()
    await button('Fixar consulta').click()
    const handle=page.locator('.n-side .n-grip')
    await handle.press('Home')
    await handle.press('ArrowLeft')
    expect(Number(await handle.getAttribute('aria-valuenow'))).toBeGreaterThan(28)
    await page.locator('.n-side').getByText('Próxima',{exact:true}).click()
    await page.locator('.n-side').getByText('Fechar',{exact:true}).click()
    await page.locator('#seg-0').waitFor()
    await page.keyboard.press('Control+f')
    const field=page.getByLabel('Texto da busca')
    await field.fill('すけーと')
    await page.getByText('1 resultado',{exact:true}).waitFor()
    await field.evaluate(el=>el.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',isComposing:true,bubbles:true})))
    await field.evaluate(el=>el.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',isComposing:true,bubbles:true,cancelable:true})))
    expect(await field.isVisible()).toBe(true)
    await field.press('Enter')
    await page.locator('#seg-1[aria-current=true]').waitFor()
    const out='.test-output/reader/'
    await mkdir(out,{recursive:true})
    const shot=async(name)=>{
      await page.evaluate(()=>document.fonts.ready)
      await page.screenshot({path:out+name+'.png',animations:'disabled'})
      await fits()
    }
    await page.setViewportSize({width:1152,height:768})
    await go('card')
    const source=page.locator('.card-citation .card-source')
    await source.waitFor()
    expect(await source.innerText()).toBe('メダリスト 第1巻')
    expect(await page.locator('.card-source:is(button,a,[role=link]),.card-source :is(button,a),.source-link').count()).toBe(0)
    await shot('cartao')
    await button('Próximo exemplo').click()
    await page.getByText('メダリスト 第7話',{exact:true}).waitFor()
    expect(await source.evaluate(el=>el.closest('a,button,[role=link],[role=button]')===null)).toBe(true)
    await shot('episodio')
    await go('ocr-search')
    await page.getByText('Texto disponível em 2 de 292 páginas').waitFor()
    await field.fill('試合')
    await page.getByText(/Nenhuma ocorrência no texto disponível/).waitFor()
    await field.fill('練習')
    await page.getByText('2 resultados',{exact:true}).waitFor()
    await field.press('ArrowDown')
    await shot('ocr')
    await field.press('Enter')
    expect(await page.evaluate(()=>window.selectedHit)).toMatchObject({index:17,start:3,end:5})
    await go('journey')
    await page.locator('#seg-0').waitFor()
    await button('Japonês da obra').click()
    await button('Sugestões de estudo').click()
    await page.getByText('Nenhuma palavra nova com leitura identificada neste intervalo.').waitFor()
    await page.getByLabel('Incluir trechos além do meu progresso').check()
    await page.locator('.modal .example-choice').filter({hasText:'練習'}).click()
    await page.locator('.example-choice').filter({hasText:'計画'}).click()
    await button('Adicionar cartão').click()
    await page.waitForFunction(()=>window.captured)
    const selected=await page.evaluate(()=>window.captured)
    expect(selected.sentence).toContain('練習の計画')
    expect(selected.sentence.slice(selected.offset16,selected.offset16+2)).toBe('練習')
    await go('journey')
    await page.locator('#seg-0').waitFor()
    await page.keyboard.press('Control+f')
    await field.fill('練習')
    await page.getByText('3 resultados',{exact:true}).waitFor()
    await field.press('ArrowDown')
    await page.locator('#passage-1[aria-selected=true]').waitFor()
    await shot('busca')
    await field.press('Enter')
    await page.locator('#seg-5[aria-current=true]').waitFor()
    const marked=page.locator('#seg-5 [data-occurrence=selected]')
    expect(await marked.allTextContents()).toEqual(['練','習'])
    expect(Number(await marked.first().getAttribute('data-character'))).toBe('朝の練習を終え、𠮷田さんと午後の'.length)
    await shot('previa')
    await page.getByTitle('Consultar 練習').click()
    await page.locator('.minipop .popdef').first().waitFor()
    const context=page.locator('.minipop .popcontext mark').first()
    await context.waitFor()
    expect(await context.evaluate(el=>{
      const before=document.createRange()
      before.selectNodeContents(el.closest('.jp-sentence'))
      before.setEndBefore(el)
      return before.toString()
    })).toBe('朝の練習を終え、𠮷田さんと午後の')
    await shot('consulta')
    await page.keyboard.press('Escape')
    await page.locator('.minipop').waitFor({state:'hidden'})
    await button('Voltar à leitura').click()
    await page.locator('#seg-0[aria-current=true]').waitFor()
    await page.setViewportSize({width:620,height:620})
    // Reopening the search preserves the query and selected occurrence.
    await page.keyboard.press('Control+f')
    await page.locator('#passage-1[aria-selected=true]').waitFor()
    expect(await field.inputValue()).toBe('練習')
    await field.press('Enter')
    await page.locator('.passage-preview').waitFor()
    await shot('compacto')
    await button('Continuar daqui').click()
    await page.waitForFunction(()=>window.savedSessions?.length>0)
    expect(await page.evaluate(()=>window.savedSessions.at(-1))).toMatchObject({position:5,readerSequence:1})
    await page.keyboard.press('Control+f')
    await field.fill('駅')
    await page.getByText('1 resultado',{exact:true}).waitFor()
    await field.press('Enter')
    await page.locator('#seg-1[aria-current=true]').waitFor()
    await page.keyboard.press('Escape')
    await page.locator('#seg-5[aria-current=true]').waitFor()
    await page.setViewportSize({width:1366,height:880})
    const cropShot=async(selector,name)=>{
      await page.evaluate(()=>document.fonts.ready)
      await page.locator(selector).screenshot({path:out+name+'.png',animations:'disabled'})
    }
    await go('chapters')
    await page.locator('.episode-chapters summary').click()
    await button('Analisar episódio').click()
    await page.getByText('Encerramento · AniSkip').waitFor()
    expect(await page.evaluate(()=>window.analyzed)).toEqual([{episode:1,mal:20,duration:80}])
    await button('Analisar 2 vídeos').click()
    await page.getByText('2 de 2 vídeos com marcações.').waitFor()
    expect(await page.evaluate(()=>window.analyzed.map(row=>row.episode))).toEqual([1,1,2])
    await go('interval')
    const skipOp=button('Pular abertura')
    await skipOp.waitFor()
    await cropShot('.cinema','abertura')
    expect(await button('Ler texto do vídeo').count()).toBe(0)
    for(const label of ['Guardar fala','Falas guardadas','Ver falas','Guardar recorte','Estudar'])expect(await button(label).count()).toBe(0)
    await page.keyboard.press('Alt+g')
    expect(await page.evaluate(()=>Object.keys(localStorage).some(k=>k.startsWith('nagi.savedLines.')))).toBe(false)
    await button('Buscar na obra').click()
    await page.getByLabel('Texto da busca').waitFor()
    await field.fill('練習')
    await page.locator('.reader-results mark').first().waitFor()
    await button('Até aqui').click()
    expect(await button('Até aqui').getAttribute('aria-pressed')).toBe('true')
    expect(await page.locator('.reader-results [lang=ja]').first().evaluate(el=>el.clientWidth)).toBeGreaterThan(180)
    await cropShot('.modal','buscar-video')
    await page.keyboard.press('Escape')
    await button('Japonês da obra').click()
    await page.locator('.modal .scene-sections').waitFor()
    await page.keyboard.press('Escape')
    await button('Segunda tela').click()
    await cropShot('.companion .n-result','segunda-tela')
    await button('Encerrar sessão').click()
    await button('Fila de reprodução').click()
    expect(await page.locator('.pq-actions label').evaluate(el=>getComputedStyle(el).flexDirection)).toBe('row')
    await cropShot('.pq-panel','playlist')
    await button('Fechar fila').click()
    expect(await button('Mais opções da obra').count()).toBe(0)
    await button('Marcadores').click()
    await page.getByLabel('Nome do marcador').waitFor()
    await page.keyboard.press('Escape')
    await skipOp.click()
    await skipOp.waitFor({state:'hidden'})
    await page.waitForFunction(()=>window.seekTarget===18)
    await go('interval')
    await skipOp.waitFor()
    await button('Ajustes de reprodução').click()
    await cropShot('.reader-sheet','video')
    for (const palette of ['light','dark']) {
      await page.evaluate(p=>{
        const root=document.documentElement
        root.dataset.theme=p
        root.dataset.palette=p
      },palette)
      const colors=await page.locator('.reader-sheet').evaluate(e=>[getComputedStyle(e).colorScheme,getComputedStyle(e).color,getComputedStyle(document.documentElement).color])
      expect(colors[0]).toBe(palette)
      expect(colors[1]).toBe(colors[2])
      await cropShot('.reader-sheet','video-'+palette)
    }
    await button('Legendas').click()
    await cropShot('.reader-sheet','legendas')
    await button('Recorte').click()
    await page.getByLabel('Antes (s)').waitFor()
    await button('Geral').click()
    await page.locator('.sheet-tracks').click()
    await cropShot('.reader-sheet','faixas')
    await page.getByLabel('Filtrar faixas').fill('ingles')
    await page.locator('.track-item').filter({hasText:'Inglês'}).waitFor()
    expect(await page.locator('.track-item').filter({hasText:'Italiano'}).count()).toBe(0)
    await button('Fechar faixas').click()
    const noHover=async el=>{
      const measure=()=>el.evaluate(e=>[getComputedStyle(e).color,getComputedStyle(e).backgroundColor,getComputedStyle(e).webkitTextStroke])
      const initial=await measure()
      await el.hover()
      expect(await measure()).toEqual(initial)
      await el.click()
      expect(await page.locator('.minipop').count()).toBe(0)
    }
    const caption = page.locator('.subline [data-character]').first()
    await page.evaluate(()=>localStorage.setItem('nagi.lookup.v1',JSON.stringify({profile:'quick',recall:true})))
    await noHover(caption)
    await caption.hover()
    await page.keyboard.press('Shift')
    await page.locator('.minipop .ordinal').nth(1).waitFor()
    expect(await page.locator('.minipop [aria-label="Perfil de consulta"],.minipop .poppatterns').count()).toBe(0)
    expect(await page.locator('.minipop').getByText(/Ocultar sentido|Revelar sentido|Tentar lembrar antes de revelar/).count()).toBe(0)
    await page.keyboard.press('r')
    expect(await page.locator('.minipop .ordinal').nth(1).isVisible()).toBe(true)
    expect(await page.evaluate(()=>!!JSON.parse(localStorage.getItem('nagi.lookup.v1')).off)).toBe(false)
    const tags=page.locator('.minipop .wordclass')
    expect(await tags.allTextContents()).toEqual(['n','usually kana'])
    for(const [fg,bg] of await tags.evaluateAll(nodes=>nodes.map(el=>[getComputedStyle(el).color,getComputedStyle(el).backgroundColor])))expect(fg).not.toBe(bg)
    await cropShot('.minipop','jmdict')
    await page.evaluate(()=>document.documentElement.dataset.theme='dark')
    await cropShot('.minipop','jmdict-dark')
    for(const [fg,bg] of await tags.evaluateAll(nodes=>nodes.map(el=>[getComputedStyle(el).color,getComputedStyle(el).backgroundColor])))expect(fg).not.toBe(bg)
    await page.evaluate(()=>document.documentElement.dataset.theme='light')
    await page.keyboard.press('Escape')
    await page.locator('.minipop').waitFor({state:'hidden'})
    await button('Alternar transcrição').click()
    await cropShot('.reader-cues','transcricao')
    await page.getByLabel('Filtrar falas').fill('大丈夫')
    expect(await page.locator('.reader-cues .cue').count()).toBe(1)
    await page.getByLabel('Filtrar falas').fill('')
    await page.getByLabel('Marcar fala 3 para o cartão').check()
    await page.getByLabel('Marcar fala 1 para o cartão').click()
    await page.getByLabel('Antes (s)').fill('0.2')
    await page.getByLabel('Depois (s)').fill('0.4')
    await page.locator('.clip-frame img').waitFor()
    await button('Repetir recorte').click()
    await button('Ouvir').click()
    await button('Parar').click()
    for(const palette of ['dark','light']){
      await page.evaluate(p=>{
        document.documentElement.dataset.theme=p
        document.documentElement.dataset.palette=p
      },palette)
      const colors=await page.locator('.reader-cues').evaluate(panel=>{
        const style=s=>getComputedStyle(panel.querySelector(s))
        return [getComputedStyle(panel).color,style('.clip-selection header strong').color,
          style('.clip-selection input[type=number]').color,style('.clip-selection .caption-phrase .jtext').color]
      })
      expect(new Set(colors).size).toBe(1)
      await cropShot('.reader-cues','recorte-'+palette)
    }
    await page.locator('.marked-caption').nth(1).locator('.cuebody [data-character]').first().click({modifiers:['Shift']})
    await page.locator('.minipop').waitFor()
    const word=page.locator('.marked-caption').nth(1).locator('.found-word').first()
    await word.waitFor()
    expect(await word.evaluate(el=>getComputedStyle(el).color!==getComputedStyle(el).backgroundColor)).toBe(true)
    await page.keyboard.press('Escape')
    await page.locator('.minipop').waitFor({state:'hidden'})
    expect(await page.locator('.marked-caption').count()).toBe(3)
    await cropShot('.reader-cues','recorte')
    await page.locator('.marked-caption .cuebody [data-character]').first().click({modifiers:['Shift']})
    await page.locator('.minipop .ordinal').nth(1).waitFor()
    const badges=await page.locator('.minipop .ordinal').evaluateAll(nodes=>nodes.map(b=>[getComputedStyle(b).color,getComputedStyle(b).backgroundColor]))
    for(const [ink,bg] of badges)expect(ink).not.toBe(bg)
    await button('Adicionar cartão').click()
    await page.waitForFunction(()=>window.captured)
    const data=await page.evaluate(()=>window.captured)
    expect(data.clip).toMatchObject({start:10.3,end:16.9,delay:.5,lead:.2,tail:.4,track:0})
    expect(data.clip.lines.length).toBe(3)
    expect(data.captureId).toBeTruthy()
    await page.locator('.reader-cues').waitFor({state:'hidden'})
    await button('Alternar transcrição').click()
    await page.getByLabel('Filtrar falas').waitFor()
    expect(await page.locator('.marked-caption,.clip-selection').count()).toBe(0)
    await go('origin')
    await button('Recorte original').click()
    await page.locator('.clip-info b').waitFor()
    await cropShot('.clip-origin','origem')
    await go('narrated')
    const phrase=page.locator('#seg-2 [data-character]').nth(2)
    await noHover(phrase)
    await page.keyboard.press('Shift')
    await page.locator('.minipop .sense-sections').first().waitFor()
    expect(await page.locator('.minipop .ordinal').allTextContents()).toEqual(['1','2'])
    expect(await page.locator('.minipop .glossbody ruby').count()).toBe(2)
    expect(await page.locator('.minipop').innerText()).not.toMatch(/<rt>|https:/)
    await cropShot('.minipop','dicionario')
    await page.locator('.minipop .popdef').nth(1).click()
    await page.locator('.minipop .poprow.picked .ordinal').filter({hasText:'2'}).waitFor()
    expect(await page.locator('.minipop .ordinal').allTextContents()).toEqual(['1','2'])
    await page.keyboard.press('Escape')
    await button('Aparência do leitor').click()
    await cropShot('.reader-sheet','livro')
    await button('Vertical').click()
    await button('Tema e fonte').click()
    await cropShot('.reader-sheet','tipografia')
    await button('Fechar aparência').click()
    await page.getByLabel('Volume da narração').fill('0.4')
    await button('Silenciar').click()
    await button('Ativar áudio').click()
    expect(await page.locator('audio').evaluate(el=>el.volume)).toBeCloseTo(.4)
    await page.waitForFunction(()=>document.querySelector('audio').duration>10)
    await button('Avançar 10 segundos').click()
    await page.waitForFunction(()=>document.querySelector('audio').currentTime>=10)
    await button('Voltar 10 segundos').click()
    await button('Ouvir narração').click()
    await button('Pausar').click()
    const centered=async()=>{
      const bar=await page.locator('.book-player').boundingBox()
      expect(Math.abs(bar.x*2+bar.width-page.viewportSize().width)).toBeLessThan(3)
      expect(bar.y+bar.height).toBeLessThan(page.viewportSize().height)
      expect(await page.locator('.reader').evaluate(el=>el.scrollLeft)).toBe(0)
    }
    await centered()
    await page.mouse.move(10,50)
    await shot('narracao')
    await button('Mais opções da obra').click()
    await button('Sincronizar narração').click()
    await page.locator('.sync-review').waitFor()
    await cropShot('.modal:has(.sync-editor)','conferencia')
    await page.locator('.sync-review').getByRole('button',{name:'Próxima'}).click()
    await page.locator('.sync-review').getByText('Fala 4 de 10').waitFor()
    await button('Arquivos e sincronização').click()
    await cropShot('.modal:has(.sync-editor)','sincronia')
    await button('Conferir falas').click()
    await page.locator('.sync-review').getByText('Fala 4 de 10').waitFor()
    await page.keyboard.press('Escape')
    await page.setViewportSize({width:890,height:630})
    await button('Aparência do leitor').click()
    await centered()
    await shot('livro-compacto')
    await go('listening')
    await page.locator('.listening').waitFor()
    await shot('escuta')
    await page.setViewportSize({width:1490,height:920})
    await go('cloud')
    await button('Sincronizar agora').waitFor()
    expect(await button('Enviar').count()).toBe(0)
    expect(await button('Baixar').count()).toBe(0)
    await button('Recursos').click()
    expect(await page.locator('.sync-inventory .sync-line b').allTextContents()).toEqual(['1','1','2'])
    await button('Rede local').click()
    await button('Transferir obras').click()
    await button('Receber do Android').click()
    await button('Gerar código de conexão').waitFor()
    await page.keyboard.press('Escape')
    await page.getByRole('dialog').waitFor({state:'hidden'})
    await button('Conta').click()
    await button('Sincronizar agora').click()
    await page.getByText(/Última sincronização/).waitFor()
    expect(await page.evaluate(()=>window.cloudOptions.catalog.map(a=>a.slot).sort())).toEqual(['bank','dictionary','image','voice'])
    expect(await page.evaluate(()=>window.dictionaryStates[0].enabled)).toBe(false)
    await cropShot('.cloud-panel','nuvem')
    await button('Sincronizar agora').click()
    await page.locator('.drive-conflict').waitFor()
    await cropShot('.drive-conflict','conflitos')
    await page.getByRole('button',{name:/Manter local/}).click()
    await page.locator('.drive-conflict').waitFor({state:'detached'})
    expect(await page.evaluate(()=>window.lastChoice)).toEqual({key:'sample',use:'local'})
    await button('Desconectar conta').click()
    await button('Google Drive').click()
    await page.locator('.cloud-heading').getByText('Google Drive',{exact:true}).waitFor()
    await button('Sincronizar agora').waitFor()
    await fits()
    expect(errors).toEqual([])
  } catch(e){
    throw new Error([e.message,...errors,await page.evaluate(()=>window.notice),
      (await page.locator('body').innerText()).slice(0,420)].filter(Boolean).join('\n'))
  } finally {
    await page.close()
  }
}

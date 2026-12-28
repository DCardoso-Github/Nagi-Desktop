import { describe, expect, it } from 'vitest'
import type { Work, Session } from './core'
import { homeRows } from './focusHub.js'
import { padCommand } from './focusInput.js'

function work(id:string, extra:Partial<Work>={}):Work {
  return { id, title:id, kind:'Novel', path:id+'.epub', subtitle:'', progress:'', position:0,
    status:'Em andamento', changed:1, cover:'', ...extra }
}
function session(work:string, stamp:number):Session {
  return { id:String(stamp), work, stamp, seconds:60, note:'', manual:0 }
}

describe('Início • retomada',()=>{
  it('usa a parte da última sessão mesmo com novas importações e edições',()=>{
    const books=[7,8,9].map(part=>work(String(part),{
      path:'C:/本/戯言シリーズ [Level 35]/第'+part+'巻 ネコソギラジカル.epub',
      part, added:part, changed:part, position:15,
    }))
    const rows=homeRows([...books, work('recém-importada',{added:80})],
      [session('8',30),session('7',10),{...session('9',40),manual:1,seconds:0}])
    expect(rows.map(r=>r.work.id)).toEqual(['8','recém-importada'])
    expect(rows[0].part).toContain('Volume 8')
    expect(rows[0].position).toBe('Trecho 16')
  })
  it('mantém o filme separado e respeita a temporada da série',()=>{
    const base={kind:'Vídeo',franchiseId:'hero',franchiseTitle:'僕のヒーローアカデミア'}
    const rows=homeRows([
      work('6',{...base,title:'僕のヒーローアカデミア 第6期',part:25}),
      work('7',{...base,title:'僕のヒーローアカデミア 第7期',part:2,position:60,playback:{duration:1200}}),
      work('film',{...base,title:'僕のヒーローアカデミア THE MOVIE',status:'Concluída'}),
    ],[session('film',10),session('7',20)])
    expect(rows).toHaveLength(2)
    expect(rows[0]).toMatchObject({part:'Episódio 2',position:'1:00 de 20:00',percent:5,action:'Continuar'})
    expect(rows[0].kind).toContain('7ª temporada')
    expect(rows[1]).toMatchObject({kind:'Filme',action:'Rever',percent:100})
  })
  it('não avança quando o arquivo selecionado está desconectado',()=>{
    const a=work('a',{series:'旅',part:1,fileOnline:0,position:31})
    const b=work('b',{series:'旅',part:2})
    const [row]=homeRows([a,b],[session('a',15)])
    expect(row.work).toBe(a)
    expect(row.action).toBe('Reconectar')
    expect(row.work.position).toBe(31)
    expect(homeRows([a,b],[])[0].work).toBe(b)
  })
  it('não oferece entradas arquivadas, sem mídia ou de estudo',()=>{
    expect(homeRows([work('a',{archived:true}),work('b',{path:''}),work('c',{kind:'Estudo'})],[])).toEqual([])
    expect(homeRows([],[])).toEqual([])
  })
})

it('ignora ruído do analógico e prioriza Voltar em vez de confirmar',()=>{
  const buttons=[false,false].map(pressed=>({pressed,value:0,touched:false}))
  expect(padCommand({buttons,axes:[.2,-.25]})).toBe('')
  expect(padCommand({buttons,axes:[-.9,0]})).toBe('Left')
  buttons[0].pressed=true
  expect(padCommand({buttons,axes:[]})).toBe('ok')
  buttons[1].pressed=true
  expect(padCommand({buttons,axes:[]})).toBe('back')
})

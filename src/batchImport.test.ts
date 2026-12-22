import { expect, it } from 'vitest'
import { importRow, newPaths, importQueue, queue, type ImportRow } from './batchImport'
it('ordena por número e ignora o mesmo caminho em várias seleções',()=>{
  expect(newPaths([importRow('D:/01.mkv')],['d:/01.MKV','10.cbz','2.cbz','2.cbz'])).toEqual(['2.cbz','10.cbz'])
  expect(importRow('メダリスト（２） [a123bcde].epub','Mangá').title).toBe('メダリスト 第2巻')
  expect(['mp3','mkv','cbz','txt'].map(x=>importRow('obra.'+x).kind)).toEqual(['Escuta','Vídeo','Mangá','Novel'])
})
it('continua depois de falhas, pula duplicatas e interrompe entre arquivos',async()=>{
  const rows=['1','2','3','4','5'].map(x=>importRow(x+'.cbz'))
  rows[0].checked=false
  const list:ImportRow[]=[]
  await importQueue(rows,async row=>{
    if(row.path==='2.cbz')throw Error('Erro')
    return row.path==='3.cbz'?null:'ok'
  },row=>list.push(row),()=>list.length===3)
  expect(list.map(x=>x.state)).toEqual(['error','exists','done'])
  expect(queue(list).map(x=>x.path)).toEqual(['2.cbz'])
})

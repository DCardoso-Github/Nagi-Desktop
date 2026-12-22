import { expect, it } from 'vitest'
import { type Work } from './core'
import { checkedRow, compareRows, reviewBatch, type ImportRow } from './batchImport'
import { collections, partOf } from './series'
import { libraryIndex, queryLibrary, sectionCount } from './libraryIndex'
import { conflicts, suggestPart } from './partPlan'

function permutations<T>(values:T[]):T[][]{
  if(!values.length)return [[]]
  return values.flatMap((v,i)=>permutations(values.filter((_,j)=>i!==j)).map(xs=>[v,...xs]))
}
const row=(n:number,kind='Mangá')=>checkedRow('メダリスト（'+String.fromCharCode(65296+n)+'）.epub',
  {kind,bytes:50,digest:kind+n,duplicate:''})
const work=(row:ImportRow):Work=>({
  id:row.inspection!.digest,partPlan:JSON.stringify(row.plan),title:row.title,
  kind:row.kind,path:'Biblioteca/renomeado 第99巻.epub',series:'Downloads',
  progress:'Página 15',position:15,status:'Em andamento',changed:0,subtitle:'',cover:'',part:99,
  identity:JSON.stringify({title:'メダリスト',volume:99,kind:row.kind})
})

it('preserva conteúdo, posição e volume em todas as 120 ordens de entrada',()=>{
  const orders=permutations([1,2,3,4,5])
  expect(orders).toHaveLength(120)
  for(const order of orders){
    const batch=reviewBatch(order.map(n=>row(n)))
    expect(batch.issues.size).toBe(0)
    expect(batch.editions).toBe(1)
    const groups=collections(batch.selected.map(work),[])
    expect(groups).toHaveLength(1)
    expect(groups[0].items.map(w=>[w.id,partOf(w).number,w.position])).toEqual(
      [1,2,3,4,5].map(n=>['Mangá'+n,n,15]))
  }
})

it('distingue formatos e temporadas e mantém um grupo ao pesquisar um volume',()=>{
  const rows=[row(2),row(1),row(1,'Novel')]
  expect(reviewBatch(rows).editions).toBe(2)
  const index=libraryIndex(rows.map(work),[],'')
  expect(sectionCount(index,'Todas')).toBe(2)
  expect(sectionCount(index,'Mangás')).toBe(1)
  const result=queryLibrary(index,{q:'第２巻',section:'Todas',shelf:'',filter:'',sort:'Título'})
  expect(result).toHaveLength(1)
  expect(result[0].items).toHaveLength(2)
  expect(result[0].resume.id).toBe('Mangá2')
  const episodes=['S02E04','S01E04'].map((part,i)=>({kind:'Vídeo',id:String(i),
    plan:suggestPart('Kaze '+part+' [1080p].mkv','Vídeo')}))
  expect(episodes.map(x=>x.plan.season)).toEqual([2,1])
  expect(conflicts(episodes).size).toBe(0)
  expect(suggestPart('Kaze (2020) [1080p].mkv','Vídeo').number).toBeNull()
  expect(suggestPart('C:/Série/０３.cbz','Mangá')).toMatchObject({title:'Série',number:3})
})

it('pula repetidos por conteúdo e promove a cópia ao desmarcar a primeira',()=>{
  const first=row(3), copy={...first,path:'outra pasta/cópia.epub'}
  const duplicate=reviewBatch([first,copy])
  expect(duplicate.bytes).toBe(50)
  expect(duplicate.duplicates.get(copy.path)).toBe(first.path)
  expect(reviewBatch([{...first,checked:false},copy]).selected).toEqual([copy])
  const conflict={...copy,inspection:{...copy.inspection!,digest:'outro'}}
  expect(reviewBatch([first,conflict]).issues.size).toBe(2)
  const trash=checkedRow('cópia.cbz',{...first.inspection!,duplicate:'trash'})
  expect(reviewBatch([trash]).selected).toEqual([])
  expect([row(4),row(2),row(5)].sort(compareRows).map(x=>x.plan.number)).toEqual([2,4,5])
})

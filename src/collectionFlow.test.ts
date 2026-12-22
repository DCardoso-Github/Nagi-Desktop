import { expect, it } from 'vitest'
import { type Work } from './core'
import { applyGroupTitle, resumeRows, checkedRow, compareRows, reviewBatch, type ImportRow } from './batchImport'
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

it('usa a pasta quando só há uma parte no nome e oferece o início do lote novo',()=>{
  expect(suggestPart('D:/Medalist/Vol.03.cbz','Mangá')).toMatchObject({title:'Medalist',number:3,titleFromFolder:true})
  expect(suggestPart('D:/Medalist/第２巻.epub','Novel').title).toBe('Medalist')
  expect(suggestPart('D:/Medalist/Season 2/S02E03.mkv','Vídeo')).toMatchObject({title:'Medalist',season:2,number:3})
  expect(suggestPart('D:/Medalist/Season 2/空 S02E03.mkv','Vídeo').title).toBe('空')
  const works=[5,2,3,1,4].map(n=>({...work(row(n)),importBatch:'k',position:0,progress:'',changed:n}))
  expect(collections(works,[])[0].resume.id).toBe('Mangá1')
  works[2].position=12
  works[2].changed=22
  expect(collections(works,[])[0].resume.id).toBe('Mangá3')
})

it('aplica um título apenas à mesma edição e pasta, sem apagar exceções',()=>{
  const first=row(1)
  first.plan={...first.plan,customTitle:true,title:'Medalist'}
  const other=row(3)
  other.plan={...other.plan,customTitle:true,title:'Especial'}
  const folder={...row(4),path:'Outra/pasta/4.epub'}
  const rows=applyGroupTitle([first,row(2),other,folder,row(1,'Novel')],first)
  expect(rows.map(r=>r.plan.title)).toEqual(['Medalist','Medalist','Especial','メダリスト','メダリスト'])
  expect(rows[1].title).toBe('Medalist 第2巻')
})

it('combina pasta, situação, narração e disponibilidade na mesma parte',()=>{
  const first={...work(row(1)),shelves:'Estudos',fileOnline:0,external:1}
  const next={...work(row(2)),shelves:'Estudos',narrated:1,fileOnline:1,status:'Concluída'}
  const index=libraryIndex([first,next],[],'')
  const options={section:'Todas',filter:'Mangá',shelf:'@Estudos',sort:'Adição',q:'',status:'Em andamento'}
  expect(queryLibrary(index,{...options,media:'Com narração'})).toHaveLength(0)
  expect(queryLibrary(index,{...options,media:'Indisponíveis'})[0].resume.id).toBe(first.id)
  expect(queryLibrary(index,{...options,media:'Na origem'})[0].items).toHaveLength(2)
})

it('retoma só o que falta e restringe o desfazer aos itens ativos do lote',()=>{
  const rows=[row(1),row(2),row(3)]
  const resumed=resumeRows({external:false,rows,confirmed:[
    {work:'a',digest:'Mangá1',trashed:0},{work:'b',digest:'Mangá2',trashed:1}
  ]})
  expect(resumed.map(x=>x.state)).toEqual(['done','exists','ready'])
  expect(resumed.filter(x=>x.work).map(x=>x.work)).toEqual(['a'])
  expect(reviewBatch(resumed).selected.map(x=>x.plan.number)).toEqual([3])
  resumed[2].plan.number=1
  expect(reviewBatch(resumed).issues.size).toBe(1)
})

it('pula repetidos por conteúdo e promove a cópia ao desmarcar a primeira',()=>{
  const first=row(3), copy={...first,path:'outra pasta/cópia.epub'}
  const namedCopy=checkedRow('メダリスト（３）- cópia.epub',first.inspection!)
  const ordered=reviewBatch([namedCopy,first])
  expect(ordered.selected).toEqual([first])
  expect(ordered.duplicates.get(namedCopy.path)).toBe(first.path)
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

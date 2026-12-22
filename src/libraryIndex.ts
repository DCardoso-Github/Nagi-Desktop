import type { Data, Work } from './core'
import { matchesSection } from './navigation'
import { collections, type Series } from './series'
import { decision, normalizeTitle } from './partPlan'
import { localInfo, type Candidate } from './identity'

type Options={section:string;filter:string;shelf:string;sort:string;q:string;status?:string;media?:string}
export function matchesMedia(w:Work,media?:string) {
  switch(media){
    case 'Com narração': return matchesSection(w,'Áudio')
    case 'Cópias': return !!w.originalPath&&!w.external
    case 'Na origem': return !!w.external
    case 'Indisponíveis': return w.fileOnline===0
    case 'Em processamento': return w.processingState==='queued'||w.processingState==='running'
    case 'Sem arquivo': return !w.path
    default: return true
  }
}
function searchKey(text:string) {
  return normalizeTitle(text).normalize('NFD').replace(/[\u0300-\u036f]/g,'')
}

// Group once, before filtering. Searching for a single episode should not turn
// it into a new series or hide the other volumes in its detail page.
export function libraryIndex(works:Work[],settings:Data['settings'],folder:string) {
  const scope=folder?works.filter(w=>w.shelves?.split('\n').includes(folder)):works
  return collections(scope,settings).map(series=>({
    series,
    entries:series.items.map(work=>{
      const meta:Partial<Candidate>=work.metadata?JSON.parse(work.metadata):{}
      const terms=[series.title,work.title,decision(work)?.title,localInfo(work)?.title,
        work.series,work.edition,work.shelves,meta.title,meta.english,meta.alt,...(meta.synonyms||[])]
      return {work,search:searchKey(terms.join(' '))}
    })
  }))
}
type Index=ReturnType<typeof libraryIndex>
export function sectionCount(index:Index,name:string){
  return index.filter(g=>g.entries.some(e=>matchesSection(e.work,name))).length
}
export function queryLibrary(index:Index,{section,filter,shelf,sort,q,status,media}:Options):Series[]{
  const query=searchKey(q)
  const results:Series[]=[]
  for(const {series,entries} of index){
    const matches=entries.filter(({work:w,search})=>
      matchesSection(w,section)&&(!filter||w.kind===filter)&&matchesMedia(w,media)&&(!status||status===w.status)&&
      (!shelf||w.status===shelf||(shelf.startsWith('@')&&w.shelves?.split('\n').includes(shelf.slice(1))))&&
      (!query||search.includes(query)))
    if(!matches.length)continue
    const resume=matches.find(x=>x.work.id===series.resume.id)?.work??
      matches.reduce((a,b)=>b.work.changed>a.work.changed?b:a).work
    results.push({...series,resume})
  }
  if(sort==='Adição'){
    const added=new Map(results.map(s=>[s,s.items.reduce((last,w)=>Math.max(last,w.added??0),0)]))
    results.sort((a,b)=>added.get(b)!-added.get(a)!)
  }
  if(sort==='Título')results.sort((a,b)=>a.title.localeCompare(b.title,'ja',{numeric:true}))
  if(sort==='Nota')results.sort((a,b)=>(b.resume.rating||0)-(a.resume.rating||0))
  return results
}

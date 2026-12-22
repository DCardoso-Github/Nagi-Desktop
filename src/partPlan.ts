import { base, type Work } from './core'
import { identifyName, libraryTitle, type Identity } from './identity'

export type PartPlan = {
  title: string
  axis: 'volume' | 'chapter' | 'episode'
  number: number | null
  season?: number | null
  customTitle?: boolean
  titleFromFolder?: boolean
  manualNumber?: boolean
}

export function decision(w: Work): PartPlan | undefined {
  if (!w.partPlan) return
  try {
    const plan = JSON.parse(w.partPlan)
    if (typeof plan?.title === 'string' && ['volume','chapter','episode'].includes(plan.axis)) return plan
  } catch {
    // A collection imported from another client may only have the legacy number.
  }
}

export function suggestPart(path: string, kind: string): PartPlan {
  const raw = base(path).replace(/\.[^.]+$/, '')
  const folders = path.split(/[/\\]/).slice(0,-1)
  const directory = (folders.at(-1) || '').normalize('NFKC')
  const seasonDir = /^(?:season|temporada|シーズン|s)\s*\d+$/i.test(directory)
  const parent = (seasonDir ? folders.at(-2) : directory) || ''
  const initial = identifyName({path,kind,title:raw,edition:directory})
  const generic = /^(?:[a-z]:|downloads?|videos?|vídeos?|mangás?|mangas?|novels?|animes?|books?|arquivos|desktop|áudio)$/i
  const name=raw.normalize('NFKC').replace(/\[[^\]]*\]/g,'').replace(/[_.]+/g,' ').trim()
  const onlyPart=/^(?:(?:s\d+\s*e|ep(?:isode)?|e|episódio|vol(?:ume)?|v|cap(?:ítulo)?|ch(?:apter)?)\s*[-#]?\s*\d+|第\s*\d+\s*[巻話章]|\d{1,4}|\(\d{1,3}\))$/i.test(name)
  const titleFromFolder=!!parent&&!generic.test(parent)&&onlyPart&&
    (initial.chapter!=null||initial.episode!=null||initial.volume!=null)
  const info=initial
  const axis = kind === 'Vídeo' ? 'episode' : kind === 'Escuta' ||
    (info.chapter != null && info.volume == null) ? 'chapter' : 'volume'
  return { title: titleFromFolder?parent:info.title || raw,titleFromFolder, axis, number: info[axis] ?? null,
    season: axis === 'episode' ? info.season ?? null : null }
}
export function identityFor(plan: PartPlan, kind: string): Identity {
  return {title:plan.title.trim(),kind,origin:'Conferência',season:plan.season ?? undefined,
    [plan.axis]: plan.number ?? undefined}
}
export function plannedTitle(plan: PartPlan, kind: string) {
  return libraryTitle(identityFor(plan,kind))
}

export const partName = { volume:'Volume', chapter:'Capítulo', episode:'Episódio' }
export const normalizeTitle = (s:string) => s.normalize('NFKC').toLocaleLowerCase('pt-BR').trim().replace(/\s+/g,' ')

export function validation(plan:PartPlan) {
  if (!plan.title.trim() || plan.title.trim().length>280) return 'Confira o título da obra.'
  if (plan.number!=null && (!Number.isInteger(plan.number)||plan.number<0||plan.number>9999))
    return 'Use um número inteiro entre 0 e 9999.'
  if (plan.season!=null && (!Number.isInteger(plan.season)||plan.season<1||plan.season>9999))
    return 'Use uma temporada entre 1 e 9999.'
  return ''
}

export function partKey(kind:string, plan:PartPlan) {
  return JSON.stringify([kind,normalizeTitle(plan.title),plan.axis,plan.season??1,plan.number])
}
export function conflicts(rows: {id:string;kind:string;plan:PartPlan}[]) {
  const seen = new Map<string,string>()
  const problems = new Map<string,string>()
  for(const {id,kind,plan} of rows){
    const error = validation(plan)
    if(error){problems.set(id,error);continue}
    if(plan.number==null)continue
    const key=partKey(kind,plan)
    const previous=seen.get(key)
    if(previous!=null){
      const reason=partName[plan.axis]+' repetido na mesma edição.'
      problems.set(id,reason)
      problems.set(previous,reason)
    }
    seen.set(key,id)
  }
  return problems
}

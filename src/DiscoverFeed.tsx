import { useEffect, useRef } from 'react'
import { open } from '@tauri-apps/plugin-dialog'
import { base, call, type Work } from './core'
import { identifyName, libraryTitle } from './identity'
import { identify } from './dossier.js'
import { type Services } from './ui'
import { enqueue } from './downloads'
import { wake } from './processing'
import { taste, mangaFile, finishTransfer, downloads, mountDiscover, type Hub, type Item } from './mediaHub.js'

export const enabled = (api: Services) =>
  !api.db.settings.some((s) => s.key === 'identifyOnline' && s.value === 'no')
export function hub(api: Services, visit: (w: Work) => void): Hub {
  return {
    enqueue,
    profile:()=>taste(api.db.works,api.db.sessions),
    online: () => enabled(api),
    cover: (src) =>
      enabled(api) && /^https:\/\/(?:s4?\.anilist\.co|cdn\.jiten\.moe)\//.test(src) ? src : '',
    request: (op, args = {}) =>
      call(op.startsWith('jimaku') || ['search', 'files', 'preview'].includes(op) ? 'jimaku' : 'stream', { op, ...args }),
    match: (item, n, season) =>
      api.db.works.find((w) => {
        if (!w.path || w.fileOnline === 0) return false
        const a = identify(w)
        return (
          (item.key ? a.key === item.key : a.name === item.title) &&
          (!n || n === a.part) &&
          (!season || !a.season || a.season === season)
        )
      }),
    open: visit,
    attach: async (w, path) => {
      await call('subtitle', { id: w.id, path })
      await api.refresh()
    },
    importFiles: async (item, n, season, subtitle) => {
      const manga = item.kind === 'Mangá' || item.format === 'MANGA'
      const kind = manga ? 'Mangá' : 'Vídeo'
      const files = await open({
        multiple: !n,
        filters: manga ? [{name:'Mangás', extensions:['zip','cbz','pdf']}] : [{ name: 'Vídeos concluídos', extensions: ['mkv', 'mp4', 'webm'] }],
      })
      if (!files) return ''
      const selected = Array.isArray(files) ? files : [files]
      const parts = selected.map(path=>manga?mangaFile(base(path),item.mangaUnit || 'volume',n):null)
      if (manga && n && !parts[0]) throw Error('A numeração do arquivo não confere. Confira a parte escolhida ou use Coleção.')
      let count = 0
      try {
        for (const [index,path] of selected.entries()) {
          const local = identifyName({ path, kind, title: base(path) })
          const part=parts[index]
          if (manga) {
            delete local.episode
            delete local.chapter
            delete local.volume
            if(part)local[part.unit]=part.number
          } else {
            if (n) local.episode = n
            if (season) local.season = season
          }
          const title = manga && !part ? base(path) : libraryTitle(local, item)
          const id = await call<string>('addWork', {
            kind,
            path,
            title,
            status: 'Em andamento',
            progress: '',
            subtitle: n ? subtitle : '',
          })
          count++
          if ((!manga || part) && item.key && !api.db.works.some((w) => w.id === id && w.identity)) {
            await call('identify', {
              op: 'save',
              work: id,
              local,
              result: item,
              copyTitle: title,
              state: 'manual',
              suggestions: [item],
            })
          }
        }
      } finally {
        if (count) {
          await api.refresh()
          wake()
        }
      }
      if (count) finishTransfer(item, n, season)
      if(manga) {
        const unknown=parts.filter(part=>!part).length
        return (count===1?'Mangá importado.':count+' arquivos importados.')+
          (unknown?' Sem numeração única, confira na biblioteca ('+unknown+').':'')
      }
      return count === 1 ? 'Episódio na biblioteca.' : count + ' vídeos na biblioteca.'
    },
  }
}
export function getEpisodes(api: Services, w: Work, n: number, season: number) {
  const m = identify(w)
  const item: Item = {
    ...m.base,
    key: m.key,
    title: m.name,
    kind: w.kind,
    mangaUnit: m.chapter ? 'chapter':'volume',
    provider: m.base?.provider || 'Local',
  }
  downloads(
    item,
    hub(api, () => {}),
    n,
    season,
  )
}
export function DiscoverFeed({ api, visit }: { api: Services; visit: (w: Work) => void }) {
  const node = useRef<HTMLDivElement>(null)
  const latest = useRef({ api, visit })
  latest.current = { api, visit }
  const online = enabled(api)
  useEffect(() => {
    if (!online) return
    const adapter = hub(
      {
        get db() {
          return latest.current.api.db
        },
        refresh: () => latest.current.api.refresh(),
        msg: (m) => latest.current.api.msg(m),
      },
      (w) => latest.current.visit(w),
    )
    return mountDiscover(node.current!, adapter)
  }, [online])
  return online ? (
    <div ref={node} className="stream-hub" />
  ) : (
    <p>Consultas online desativadas. Ative a identificação de obras nas configurações.</p>
  )
}

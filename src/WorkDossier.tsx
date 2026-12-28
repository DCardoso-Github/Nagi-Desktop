import { useEffect, useRef, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { type Work, call } from './core'
import { Modal, type Services } from './ui'
import { coverOf } from './Artwork'
import { Exchange } from './Exchange'
import { online } from './Identification'
import { batch, mountDossier } from './dossierView.js'
import './dossier.css'
import './episodeShelf.css'

export const stillOf = (w:Work,time:number) => call<string>('mpv',{ op:'frame',preview:true, tile:true,id:w.id,time })
function catalogApi(api: Services) {
  return {
    works: api.db.works,
    settings: api.db.settings,
    catalogCover:(url:string)=>online(api)?url:'',
    online: () => online(api),
    fetch: (q: object) => call('catalogDetail', q),
  }
}
export function WorkDossier({
  w,
  api,
  tab,
  play,
  choose, facts, acquire,
}: {
  w: Work
  api: Services
  tab: string
  play: (w: Work) => void
  choose: (w: Work) => void
  facts:(html:string)=>void
  acquire:(n:number,season:number)=>void
}) {
  const root = useRef<HTMLDivElement>(null)
  const [network, show] = useState(false)
  const actions = useRef({ api, play, choose })
  actions.current = { api, play, choose }
  useEffect(() => {
    return mountDossier(
      root.current!,
      {
        ...catalogApi(api),
        work: w, facts, acquire,
        cover: coverOf,
        frame: stillOf,
        transfer: () => show(true),
        play: (item) => actions.current.play(item),
        choose: (item) => actions.current.choose(item),
        save: async (op) => {
          await call('collectionV2', { ops: [op], create: [] })
          await actions.current.api.refresh()
          actions.current.api.msg('Identificação atualizada. Os arquivos foram preservados.')
        },
      },
      tab,
    )
  }, [
    w.id,
    tab,
    w.metadata,
    w.identity,
    w.identityKey,
    w.changed,
    w.path,
    JSON.stringify(w.personal),
    online(api),
    api.db.works.length,
  ])
  return (
    <>
      <div ref={root} />
      {network && <Exchange api={api} network initial="" close={() => show(false)} />}
    </>
  )
}
export function RefreshDossiers({ api }: { api: Services }) {
  const [open, toggle] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (open && root.current)
      return batch(root.current, catalogApi(api), api.db.works, () => toggle(false))
  }, [open])
  return (
    <>
      <button className="secondary" onClick={() => toggle(true)}>
        <RefreshCw />
        Atualizar fichas
      </button>
      {open && (
        <Modal title="Catálogos da biblioteca" close={() => toggle(false)}>
          <div ref={root} />
        </Modal>
      )}
    </>
  )
}

import { seriesTitle } from './seasonTitle'
import { useEffect, useState, useMemo, useRef } from 'react'
import { open } from '@tauri-apps/plugin-dialog'
import { base, call, mediaFiles, notifyError } from './core'
import { library, wake } from './processing'
import { libraryTitle, type Candidate } from './identity'
import { decision, identityFor, partKey } from './partPlan'
import {
  type ImportRow,
  type Receipt,
  type Inspection,
  type ImportDraft,
  reviewBatch,
  checkedRow,
  pending,
  importRow,
  newPaths,
  rechecked,
  recoverBatch,
} from './batchImport'
import type { Services } from './ui'

type DraftInfo = { batch: string; saved: number; total: number; title: string }
type List = { list: DraftInfo[]; recent?: DraftInfo[]; root: string }
export type ImportProps = {
  api: Services
  paths: string[]
  close: () => void
  back: () => void
  view: (id: string, action?: 'ocr') => void
}
const inspect = (path: string) => library<Inspection>('inspectImport', { path })
const getItems = (batch: string) => library<Receipt[]>('batchItems', { batch })
const active = (r: Receipt) => !r.trashed

export function useBatchImport({ api, paths, close }: ImportProps) {
  const [rows, set] = useState<ImportRow[]>([])
  const [newIds, reviewNew] = useState<string[]>([])
  const [receipts, record] = useState<Receipt[]>([])
  const [status, say] = useState('')
  const [error, fail] = useState('')
  const [busy, wait] = useState(false)
  const [done, progress] = useState(0)
  const [total, plan] = useState(0)
  const [external, link] = useState(false)
  const [batch, setBatch] = useState<string>(() => crypto.randomUUID())
  const [catalog, update] = useState<List>({ list: [], root: '' })
  const [undo, preview] = useState<{ id: string; items: Receipt[] } | null>(null)
  const checkpoint = useRef(0)
  const stop = useRef(false)
  const started = useRef(false)
  const lock = useRef(false)
  const known = useMemo(() => {
    const keys = new Set<string>()
    for (const w of api.db.works) {
      const choice = decision(w)
      if (choice?.number != null) keys.add(partKey(w.kind, choice))
    }
    return keys
  }, [api.db.works])
  const review = useMemo(() => reviewBatch(rows, known), [rows, known])
  const patch = (row: ImportRow) => set((old) => old.map((r) => (r.path === row.path ? row : r)))
  const interrupt = () => {
    stop.current = true
    say('Parando após o arquivo atual…')
  }
  async function perform(job: () => Promise<void>) {
    if (lock.current) return
    lock.current = true
    stop.current = false
    wait(true)
    progress(0)
    plan(0)
    fail('')
    say('')
    try {
      await job()
    } catch (e) {
      say('')
      fail(notifyError(e))
    } finally {
      wait(false)
      lock.current = false
    }
  }
  function retry(row: ImportRow) {
    return perform(async () => {
      try {
        say('Conferindo ' + base(row.path))
        const next = rechecked(row, await inspect(row.path))
        patch({ ...next, checked: pending(next) })
        say('')
      } catch (e) {
        patch({ ...row, error: notifyError(e), state: 'error' })
        say('')
      }
    })
  }
  function add(source: 'folder' | 'files' | string[]) {
    return perform(async () => {
      let files: string[]
      if (source === 'folder') {
        const folder = await open({
          directory: true,
          multiple: false,
          title: 'Incluir pasta e subpastas',
        })
        if (!folder) return
        say('Procurando obras nas subpastas…')
        files = await library<string[]>('importPaths', { folder })
      } else if (source === 'files') {
        const result = await open({
          multiple: true,
          title: 'Escolha obras, volumes ou episódios',
          filters: [{ name: 'Obras', extensions: mediaFiles }],
        })
        if (!result) return
        files = result
      } else files = source
      const fresh = newPaths(rows, files)
      if (!fresh.length)
        throw Error(
          files.length ? 'Esses arquivos já estão na lista.' : 'Nenhuma obra compatível nesta pasta.',
        )
      plan(fresh.length)
      const list: ImportRow[] = []
      for (const path of fresh) {
        if (stop.current) {
          list.push({ ...importRow(path), state: 'error', error: 'Conferência interrompida.' })
          continue
        }
        say('Conferindo ' + base(path))
        try {
          list.push(checkedRow(path, await inspect(path)))
        } catch (e) {
          list.push({ ...importRow(path), state: 'error', error: notifyError(e) })
        }
        progress(list.length)
      }
      set([...rows, ...list])
      say(stop.current ? 'Conferência interrompida. Os arquivos restantes podem ser salvos.' : '')
    })
  }
  useEffect(() => {
    if (paths.length && !started.current) {
      started.current = true
      void add(paths)
    }
  }, [])
  useEffect(() => {
    let active = true
    library<List>('listImports')
      .then((info) => {
        if (active && info) update(info)
      })
      .catch((e) => {
        if (active) fail(notifyError(e))
      })
    return () => {
      active = false
    }
  }, [])
  async function dismiss(id: string, previous: number) {
    await library('dismissImport', { batch: id, previous })
    update((old) => ({ ...old, list: old.list.filter((d) => d.batch !== id) }))
    if (id === batch) checkpoint.current = 0
  }
  function recover(d: DraftInfo, remove = false) {
    return perform(async () => {
      if (remove) {
        await dismiss(d.batch, d.saved)
        await api.refresh()
        return
      }
      const draft = await library<ImportDraft>('resumeImport', { batch: d.batch })
      say('Verificando os arquivos pendentes…')
      plan(draft.rows.length)
      const pendingRows = await recoverBatch(draft, inspect, progress, () => stop.current)
      record(draft.confirmed)
      set(pendingRows)
      setBatch(d.batch)
      checkpoint.current = draft.saved ?? d.saved
      link(draft.external)
      say(
        pendingRows.some((r) => r.reconfirm)
          ? 'Origem alterada. Confira o item destacado.'
          : 'Lote recuperado.',
      )
      if (!pendingRows.length) {
        await dismiss(d.batch, checkpoint.current)
        await api.refresh()
      }
    })
  }
  async function persist(items: ImportRow[]) {
    // Keep the reviewed title in sync with the plan submitted for each item.
    const saved = await library<number>('saveImport', {
      batch,
      external,
      previous: checkpoint.current,
      rows: items,
    })
    checkpoint.current = saved
  }
  const save = (afterSave = close) =>
    perform(async () => {
      const remaining = rows.filter((r) => pending(r) && !review.duplicates.has(r.path))
      if (remaining.length) await persist(remaining)
      else if (checkpoint.current) await dismiss(batch, checkpoint.current)
      await api.refresh()
      afterSave()
    })
  function run(choices?: Map<string, Candidate>) {
    if (!review.executable.length) return
    return perform(async () => {
      const failedMatches: string[] = []
      const selected = (row:ImportRow) => {
        const result = choices?.get(row.path)
        if (!result || row.plan.customTitle) return row
        const title = libraryTitle({title:row.plan.title,kind:row.kind,origin:'Conferência'},result)
        const plan = {...row.plan,title:seriesTitle(title, row.plan.season)}
        return {...row,plan,title:libraryTitle(identityFor(plan,row.kind))}
      }
      const items = review.executable.map(selected)
      plan(items.length)
      const saved = rows.map(selected).filter((r) => pending(r) && !review.duplicates.has(r.path))
      await persist(saved)
      const next = new Map(rows.map((r) => [r.path, r]))
      let n = 0
      for (const row of items) {
        if (stop.current) break
        say('Importando ' + base(row.path))
        try {
          const work = await call<string | null>('addWork', {
            title: row.title.trim(),
            path: row.path,
            kind: row.kind,
            skipExisting: true,
            batch,
            external,
            subtitle:row.chosenSub,
            skipSubtitle:row.chosenSub==='',
            subtitleSignature:row.inspection?.choices?.find(c=>c.path===row.chosenSub)?.signature,
            digest: row.inspection!.digest,
            plan: row.plan,
            readerChosen: !!row.plan.readerChosen,
            checkpoint: checkpoint.current,
          })
          if (work) {
            next.set(row.path, { ...row, state: 'done', work, checked: false, error: undefined })
            const result = choices?.get(row.path)
            if (result) {
              const local = identityFor(row.plan,row.kind)
              const matched = await call<boolean>('identify', { op:'save', work, local, state:'manual',
                result, suggestions:[result], copyTitle:row.title }).catch(()=>false)
              if (!matched) failedMatches.push(work)
            }
          }
          else next.set(row.path, checkedRow(row.path, await inspect(row.path)))
        } catch (e) {
          next.set(row.path, { ...row, state: 'error', error: notifyError(e) })
        }
        progress(++n)
      }
      // The journal, not the IPC reply, decides what was committed.
      const journal = await getItems(batch)
      record(journal)
      const confirmed = new Map(journal.map((i) => [i.digest, i]))
      const result: ImportRow[] = []
      for (const row of next.values()) {
        if (review.duplicates.has(row.path)) continue
        const receipt = confirmed.get(row.inspection?.digest ?? '')
        if (!receipt) result.push(row)
        else if (!receipt.trashed)
          result.push({ ...row, state: 'done', work: receipt.work, error: undefined, checked: false })
      }
      set(result)
      const pendingRows = result.filter(pending)
      const newDigests = new Set(items.map(row => row.inspection!.digest))
      if (pendingRows.length) await persist(pendingRows)
      else await dismiss(batch, checkpoint.current)
      wake()
      await api.refresh()
      if (failedMatches.length) api.msg('Confira a identificação de '+failedMatches.length+' arquivo(s) do lote.')
      if (!stop.current) reviewNew(choices ? failedMatches : journal.filter(i => !i.trashed && newDigests.has(i.digest)).map(i => i.work))
      say(
        pendingRows.length
          ? (stop.current ? 'Importação interrompida. ' : '') + 'Pendências salvas neste dispositivo.'
          : 'Importação concluída. Os originais foram preservados.',
      )
    })
  }
  function showUndo(id = batch) {
    return perform(async () => {
      const items = (await getItems(id)).filter(active)
      if (!items.length) throw Error('Não há itens ativos deste lote.')
      preview({ id, items })
    })
  }
  function revert() {
    if (!undo) return
    return perform(async () => {
      await library('undoImport', { batch: undo.id, ids: undo.items.map((i) => i.work) })
      await api.refresh()
      api.msg('Itens do lote enviados à Lixeira. Os originais e os rascunhos foram mantidos.')
      close()
    })
  }
  function restore(row: ImportRow) {
    return perform(async () => {
      await library('restoreImport', { work: row.inspection?.work, digest: row.inspection?.digest })
      patch({ ...row, inspection: { ...row.inspection!, duplicate: 'library' } })
      await api.refresh()
      say('Obra restaurada com o progresso anterior.')
    })
  }
  return {
    catalog,
    newIds, reviewNew,
    receipts,
    rows,
    set,
    status,
    error,
    busy,
    done,
    total,
    external,
    link,
    undo,
    cancelUndo: () => preview(null),
    add,
    retry,
    review,
    patch,
    save,
    recover,
    run,
    showUndo,
    revert,
    interrupt,
    restore,
  }
}

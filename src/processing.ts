import {
  chapterCues,
  listeningCues,
  compareBook,
  completeAlignment,
  voiceTiming,
  measureBook,
  refineBook,
  transcribeAudio,
} from './narration'
import { srt } from './language'
import { recognizeBatch, recognizePage, type Layout } from './manga'
import { useEffect, useRef } from 'react'
import { call, url, ext, plainText, parseSubs, notifyError, type Cue } from './core'
import type { Services } from './ui'
import type { Info } from './Sessions'
export type Job = {
  kind: string
  audio?: number
  output?: number
  work: string
  revision: number
  state: string
  done: number
  total: number
  detail: string
  title: string
  online: number
  report: string
  indexed?: number
  pageCount?: number
  availableText?: number
}
type Source = {
  studio?: boolean
  autoBook?: boolean
  path: string
  kind: string
  content?: string
  sub?: string
  duration?: number
  automatic?: boolean
  linked?: Cue[]
  chapterSubs?: { start: number; end: number; sub: string }[]
  notes: { field: string; value: string }[]
  pages?: { number: number; body: string; ready: number; regions?: number; device?: string }[]
  mokuro?: string
}
export const library = <T = unknown>(op: string, p: object = {}) => call<T>('library', { ...p, op })
export const wake = () => window.dispatchEvent(new Event('nagi-scan'))
async function analyze(lines: string[]) {
  const [levels, patterns] = await Promise.all([call('levels'), call('patterns')])
  const worker = new Worker(new URL('./analyze.worker.ts', import.meta.url), { type: 'module' })
  try {
    return await new Promise((resolve, reject) => {
      worker.onmessage = (e) => resolve(e.data)
      worker.onerror = (e) => reject(Error(e.message || 'Falha na análise da obra'))
      worker.postMessage({ lines, levels, patterns })
    })
  } finally {
    worker.terminate()
  }
}
export async function bytes(path: string) {
  const r = await fetch(url(path))
  if (!r.ok) throw Error('Não foi possível ler o arquivo.')
  return new Uint8Array(await r.arrayBuffer())
}
// A plain OCR cache lacks the positions needed for Shift lookups. Retry just those
// pages in a later pass, keeping corrected and Mokuro text as authoritative.
export function pageText(
  edited: string | undefined,
  imported: string | undefined,
  cached: { ready: number; body: string } | undefined,
  local: boolean,
) {
  return edited ?? (cached?.ready ? cached.body : imported || (!local ? cached?.body : undefined))
}
async function comic(x: Source, notes: Info, job: Pick<Job, 'work' | 'revision'>) {
  const suffix = ext(x.path)!
  const pages = ['cbz', 'zip', 'epub'].includes(suffix)
    ? (await import('./book')).manga(await bytes(x.path), x.mokuro)
    : []
  let pdf: import('pdfjs-dist').PDFDocumentProxy | undefined
  if (suffix === 'pdf') {
    const lib = await import('pdfjs-dist')
    lib.GlobalWorkerOptions.workerSrc = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default
    pdf = await lib.getDocument({ data: await bytes(x.path) }).promise
  }
  const total = pdf?.numPages || pages.length || 1
  if (pages[0]) {
    try {
      const cover = await createImageBitmap(pages[0].image, { resizeWidth: 320 })
      const canvas = document.createElement('canvas')
      canvas.width = cover.width
      canvas.height = cover.height
      canvas.getContext('2d')!.drawImage(cover, 0, 0)
      cover.close()
      await library('volumeCover', { ...job, data: canvas.toDataURL('image/jpeg', 0.82).split(',')[1] })
    } catch {
      /* A missing thumbnail should not stop OCR. */
    }
  }
  const stored = new Map(x.pages?.map((p) => [p.number, p]))
  const devices = new Set<string>()
  const lines: string[] = []
  let worker: import('tesseract.js').Worker | undefined
  let local = true,
    attempted = false,
    recognized = 0,
    fallback = 0
  try {
    const pending = new Map<number, Layout>()
    const pageSource = async (n: number) => {
      if (!pdf) return pages[n]?.image || new Blob([(await bytes(x.path)).slice()])
      const page = await pdf.getPage(n + 1)
      const v = page.getViewport({ scale: Math.min(2, 1700 / page.getViewport({ scale: 1 }).width) })
      const canvas = document.createElement('canvas')
      canvas.width = Math.round(v.width)
      canvas.height = Math.round(v.height)
      try {
        await page.render({ canvas, viewport: v }).promise
        return canvas
      } finally {
        page.cleanup()
      }
    }
    const sources = new Map<number, Blob | HTMLCanvasElement>()
    for (let n = 0; n < total; n++) {
      const cached = stored.get(n)
      const preset = pageText(notes.ocr?.[n], pages[n]?.text.join('\n'), cached, local)
      if (cached?.ready && cached.device) {
        devices.add(cached.device)
        if (cached.regions) recognized += cached.regions
        else fallback++
      }
      let body = preset
      let layout: Layout | undefined
      if (body === undefined) {
        if (local && !pending.has(n)) {
          attempted = true
          const ids: number[] = []
          for (let at = n; at < total && ids.length < 4; at++) {
            if (notes.ocr?.[at] !== undefined || pages[at]?.text.length || stored.get(at)?.ready)
              continue
            ids.push(at)
          }
          const images = await Promise.all(ids.map(pageSource))
          ids.forEach((id, j) => sources.set(id, images[j]))
          try {
            const layouts = await recognizeBatch(images)
            layouts.forEach((layout, j) => pending.set(ids[j], layout))
          } catch {
            // Isolate a bad page or a model with a fixed batch dimension.
            for (const id of ids) {
              try {
                pending.set(id, await recognizePage(sources.get(id)!))
              } catch {
                /* offline fallback below */
              }
            }
            if (!pending.size) local = false
          }
        }
        layout = pending.get(n)
        pending.delete(n)
        const src = sources.get(n) ?? (await pageSource(n))
        sources.delete(n)
        if (layout?.device) devices.add(layout.device)
        if (layout?.bubbles.length) {
          body = layout.bubbles.map((b) => b.text).join('\n')
          recognized += layout.bubbles.length
        } else if (cached) {
          body = cached.body
          fallback++
        } else {
          // Keep the existing offline OCR for scans without recognized speech balloons.
          if (!worker) {
            const t = await import('tesseract.js')
            const base = location.origin + '/ocr'
            worker = await t.createWorker('jpn_vert', t.OEM.LSTM_ONLY, {
              langPath: base,
              workerPath: base + '/worker.js',
              corePath: base + '/core.js',
              workerBlobURL: false,
              cacheMethod: 'none',
            })
          }
          const scan = src instanceof Blob ? await createImageBitmap(src) : src
          try {
            const scale = Math.min(1, 1280 / Math.max(scan.width, scan.height))
            const view = document.createElement('canvas')
            view.width = Math.max(1, Math.round(scan.width * scale))
            view.height = Math.max(1, Math.round(scan.height * scale))
            view.getContext('2d')!.drawImage(scan, 0, 0, view.width, view.height)
            const data=(await worker.recognize(view)).data
            body=data.confidence>=45 && /[一-龯ぁ-んァ-ヺ]/u.test(data.text)?data.text.trim():''
            devices.add('Tesseract.js · CPU')
          } finally {
            if (scan instanceof ImageBitmap) scan.close()
          }
          fallback++
        }
      }
      lines.push(body)
      if (
        !(await library('progress', {
          ...job,
          done: n + 1,
          total,
          page: n,
          body: preset === undefined && (!cached || layout?.bubbles.length) ? body : undefined,
          layout,
          label: devices.size ? 'OCR em lote · ' + [...devices].join(' → ') : 'Conferindo páginas',
        }))
      )
        return null
      if (preset === undefined)
        window.dispatchEvent(
          new CustomEvent('nagi-page', { detail: { work: job.work, page: n, body, layout } }),
        )
    }
    return { lines, recognized, fallback, local, device: [...devices].join(' → ') }
  } finally {
    if (attempted) await call('mangaOcr', { end: true }).catch(() => {})
    await worker?.terminate()
    await pdf?.destroy()
  }
}
async function processJob({ work, revision }: Job) {
  const job = { work, revision }
  let passages: { body: string; s?: number }[] = []
  const finish = (state: string, detail: string, report?: unknown) =>
    library('finish', { ...job, state, detail, report, lines: state === 'done' ? passages : undefined })
  try {
    const x = await library<Source>('load', job)
    let lines: string[] = []
    if (x.kind === 'Novel') {
      lines =
        x.content !== undefined
          ? plainText(x.content)
          : (await import('./book')).epub(await bytes(x.path), false).lines
    }
    const captions = x.kind === 'Novel' ? (x.sub ? parseSubs(x.sub) : chapterCues(x.chapterSubs)) : []
    const existing =
      captions.length && x.duration && x.automatic
        ? compareBook(lines, captions, 'Legenda', x.duration)
        : undefined
    let engine = ''
    if (x.studio || (x.autoBook && (!existing || existing.check.length))) {
      if (
        !(await library('progress', {
          ...job,
          done: 0,
          total: 0,
          label: 'SubThx · Reconhecendo fala no computador',
        }))
      )
        return
      try {
        const generated = await library<{ content: string; engine: string; fallback: boolean }>(
          'renderSubs',
          { ...job, autoBook: x.autoBook, bookText: x.kind === 'Novel' ? lines.join('\n') : undefined },
        )
        engine = 'SubThx · ' + generated.engine + (generated.fallback ? ' (reserva)' : '')
        // Only an active subtitle should update the index and mined examples.
        if (x.kind === 'Novel' || !x.sub) x.sub = generated.content
      } catch (e) {
        if (!x.autoBook) throw e
        if (
          !(await library('progress', {
            ...job,
            done: 0,
            total: 0,
            label: 'Tentando reconhecimento por trechos',
          }))
        )
          return
      }
    }
    if (x.kind === 'Novel' && x.duration)
      window.dispatchEvent(new CustomEvent('nagi-jobs', { detail: work }))
    const notes: Info = Object.fromEntries(x.notes.map((n) => [n.field, JSON.parse(n.value)]))
    let extra = engine ? ' · ' + engine + ' · Legenda disponível' : ''
    if (x.kind === 'Mangá') {
      const result = await comic(x, notes, job)
      if (!result) return
      lines = result.lines
      if (result.device) extra += ' · OCR ' + result.device
      if (result.recognized)
        extra +=
          result.recognized === 1
            ? ' · 1 balão reconhecido'
            : ' · ' + result.recognized + ' balões reconhecidos'
      if (result.fallback) extra += ' · ' + result.fallback + ' página(s) com OCR simples'
      if (!result.local) extra += ' · Confira os modelos locais de mangá'
    } else if (x.kind === 'Novel') {
      if (x.duration && x.automatic && lines.length) {
        let result = existing
        if (engine && x.sub) {
          const fresh = compareBook(lines, parseSubs(x.sub), engine, x.duration)
          result = !existing
            ? fresh
            : x.studio
              ? completeAlignment(fresh, existing)
              : completeAlignment(existing, fresh)
        }
        if (!engine && (!result || result.check.length)) {
          try {
            const speech = await voiceTiming(work, lines, x.duration, async (done, total) =>
              library<boolean>('progress', { ...job, done, total, label: 'Reconhecendo narração' }),
            )
            if (!speech) return
            result = result ? completeAlignment(result, speech) : speech
          } catch (e) {
            extra = ' · ' + notifyError(e)
          }
        }
        if (result?.anchored) {
          if (result.check.length && (captions.length || x.sub)) {
            if (
              !(await library('progress', {
                ...job,
                done: 0,
                total: 0,
                label: 'Conferindo as pausas da narração',
              }))
            )
              return
            try {
              result = await refineBook(
                work,
                result,
                captions.length ? captions : parseSubs(x.sub || ''),
              )
            } catch (e) {
              extra = ' · ' + notifyError(e)
            }
          }
          if (result.inferred?.length) {
            if (
              !(await library('progress', {
                ...job,
                done: 0,
                total: result.inferred.length,
                label: 'Medindo falas com Qwen3',
              }))
            )
              return
            try {
              result = await measureBook(work, result)
            } catch (e) {
              extra += ' · ' + notifyError(e)
            }
          }
          const meta = {
            engine: result.engine,
            check: result.check,
            inferred: result.inferred,
            measured: result.measured,
          }
          if (await library('sync', { ...job, items: result.rows, meta })) {
            extra +=
              ' · ' + result.engine + ' · ' + result.anchored + '/' + lines.length + ' sincronizados'
            if (result.rows.some((r) => r.skip))
              extra += ' · ' + result.rows.filter((r) => r.skip).length + ' sem narração'
            if (result.check.length) extra += ' · ' + result.check.length + ' para conferir'
            if (result.measured?.length) extra += ' · ' + result.measured.length + ' tempos medidos'
            if (result.inferred?.length) extra += ' · ' + result.inferred.length + ' tempos estimados'
          }
        } else if (x.studio) {
          extra += ' · Sem correspondências seguras no texto'
        } else if (!extra) {
          extra = ' · Não encontrei trechos seguros. Confira a narração no livro.'
        }
      } else if (x.duration && !x.automatic) {
        extra += ' · Tempos manuais preservados'
      }
    } else {
      let cues: Cue[] = notes.sync?.length ? notes.sync : listeningCues(x)
      if (!cues.length && !x.sub && x.kind === 'Escuta') {
        try {
          const speech = await transcribeAudio(work, async (done, total) =>
            library<boolean>('progress', { ...job, done, total, label: 'Reconhecendo narração' }),
          )
          if (!speech) return
          cues = speech.reference.map(({ body, s, e }) => ({ body, s, e }))
          if (!(await library('speech', { ...job, srt: srt(cues) }))) return
          extra = ' · ' + speech.engine
        } catch (e) {
          await finish('waiting', notifyError(e))
          return
        }
      }
      if (!cues.length) {
        await finish(
          'waiting',
          x.sub
            ? 'Legenda sem falas válidas'
            : 'Aguardando legenda ou Whisper local (whisper-cli.exe e ggml-base.bin)',
        )
        return
      }
      passages = cues.map(({ s, body }) => ({ s, body }))
      lines = cues.map((c) => c.body)
      const changes = await call<{ updated: number; pending: number }>('matchExamples', { ...job, cues })
      if (changes.updated) extra += ' · ' + changes.updated + ' exemplo(s) atualizado(s)'
      if (changes.pending) extra += ' · ' + changes.pending + ' para conferir'
    }
    if (!(await library('progress', { ...job, done: lines.length, total: lines.length }))) return
    if (!passages.length) passages = lines.map((body) => ({ body }))
    const report = await analyze(lines)
    const unit = x.kind === 'Mangá' ? 'página' : 'trecho'
    await finish('done', lines.length + ' ' + unit + (lines.length === 1 ? '' : 's') + extra, report)
  } catch (e) {
    await finish('error', notifyError(e))
  }
}
export function useProcessing(api: Services, focus: boolean) {
  const current = useRef({ api, focus })
  current.current = { api, focus }
  const deferred = useRef(false)
  useEffect(() => {
    if (!focus && deferred.current) {
      deferred.current = false
      void current.current.api.refresh().catch((e) => current.current.api.msg(notifyError(e)))
    }
  }, [focus])
  useEffect(() => {
    let stopped = false,
      scanning = false,
      working = false
    let scanTimer: number, workTimer: number
    function changed(work?: string) {
      window.dispatchEvent(new CustomEvent('nagi-jobs', { detail: work }))
      if (current.current.focus) deferred.current = true
      else void current.current.api.refresh().catch((e) => current.current.api.msg(notifyError(e)))
    }
    async function run() {
      if (stopped || working) return
      working = true
      window.clearTimeout(workTimer)
      let pending = false
      try {
        const job = await library<Job | null>('next')
        if (job) {
          pending = true
          await processJob(job)
          if (!stopped) changed(job.work)
        }
      } catch (e) {
        current.current.api.msg(notifyError(e))
      } finally {
        working = false
        if (!stopped) workTimer = window.setTimeout(run, pending ? 70 : 3000)
      }
    }
    async function scan() {
      if (stopped || scanning) return
      scanning = true
      window.clearTimeout(scanTimer)
      try {
        if ((await library<boolean>('scan')) && !stopped) changed()
        void run()
      } catch (e) {
        current.current.api.msg(notifyError(e))
      } finally {
        scanning = false
        if (!stopped) scanTimer = window.setTimeout(scan, 6000)
      }
    }
    library<number>('reset')
      .then((fixed) => {
        if (fixed && !stopped) {
          changed()
          current.current.api.msg(fixed + (fixed === 1 ? ' volume atualizado.' : ' volumes atualizados.'))
        }
        void scan()
        void run()
      })
      .catch((e) => current.current.api.msg(notifyError(e)))
    window.addEventListener('nagi-scan', scan)
    return () => {
      stopped = true
      window.clearTimeout(scanTimer)
      window.clearTimeout(workTimer)
      window.removeEventListener('nagi-scan', scan)
    }
  }, [])
}

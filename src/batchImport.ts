import { base, mediaKind } from './core'
import { suggestPart, plannedTitle, conflicts, partKey, normalizeTitle, type PartPlan } from './partPlan'

export type Inspection = {
  subtitle?: string | null
  choices?: {path:string;signature:string}[] | null
  kind: string
  evidence?: { uncertain: boolean; comic: boolean; pages: number; images: number; reason: string } | null
  digest: string
  bytes: number
  duplicate: '' | 'trash' | 'library'
  work?: string | null
}

export type ImportRow = {
  plan: PartPlan
  sourceTitle?: string
  inspection?: Inspection
  work?: string
  path: string
  kind: string
  title: string
  checked: boolean
  state: 'ready' | 'done' | 'exists' | 'error'
  error?: string
  reconfirm?: boolean
  chosenSub?: string
}
export type Receipt = {
  digest: string
  work: string
  trashed: number
  title?: string
  path?: string
  kind?: string
  plan?: string
}
export type ImportDraft = {
  saved?: number
  rows: ImportRow[]
  external: boolean
  confirmed: Receipt[]
}

// Never trust UI states or work IDs from a previous run. Only this batch's
// committed, active records can be undone after recovery.
export function resumeRows(draft: ImportDraft): ImportRow[] {
  const confirmed = new Map(draft.confirmed.map((item) => [item.digest, item]))
  return draft.rows.map((row) => {
    const saved = confirmed.get(row.inspection?.digest || '')
    const ready: ImportRow = {
      ...row,
      state: 'ready',
      work: undefined,
      checked: row.checked ?? true,
      error: undefined,
    }
    if (!saved) return ready
    if (saved.trashed)
      return {
        ...ready,
        state: 'exists',
        checked: false,
        inspection: row.inspection && { ...row.inspection, duplicate: 'trash', work: saved.work },
      }
    return { ...ready, state: 'done', checked: false, work: saved.work }
  })
}

export function newPaths(rows: ImportRow[], paths: string[]) {
  const id = (path: string) => path.replaceAll('/', '\\').toLowerCase()
  const seen = new Set(rows.map((r) => id(r.path)))
  const order = new Intl.Collator('ja', { numeric: true })
  return paths
    .filter((p) => {
      const k = id(p)
      if (seen.has(k)) return false
      seen.add(k)
      return true
    })
    .sort(order.compare)
}
export function importRow(path: string, kind: string = mediaKind(path)): ImportRow {
  const plan = suggestPart(path, kind)
  return {
    path,
    kind,
    plan,
    sourceTitle: plan.title,
    title: plannedTitle(plan, kind),
    checked: true,
    state: 'ready',
  }
}
export const pending = (r: ImportRow) => r.state === 'ready' || r.state === 'error'
export const queue = (rows: ImportRow[]) => rows.filter((r) => pending(r) && r.checked)
export async function importQueue(
  rows: ImportRow[],
  add: (r: ImportRow) => Promise<string | null>,
  apply: (r: ImportRow, n: number) => void,
  stopped: () => boolean,
) {
  let n = 0
  for (const row of queue(rows)) {
    if (stopped()) break
    let result: ImportRow
    try {
      const key = await add(row)
      result = {
        ...row,
        state: key ? 'done' : 'exists',
        work: key || undefined,
        checked: false,
        error: undefined,
      }
    } catch (e) {
      result = { ...row, state: 'error', error: e instanceof Error ? e.message : String(e) }
    }
    apply(result, ++n)
  }
}

export function checkedRow(path: string, inspection: Inspection): ImportRow {
  const row = importRow(path, inspection.kind)
  return {
    ...row,
    inspection,
    checked: !inspection.duplicate,
    state: inspection.duplicate ? 'exists' : 'ready',
  }
}
export function updatePlan(row: ImportRow, plan: PartPlan, kind = row.kind): ImportRow {
  return { ...row, plan, kind, title: plannedTitle(plan, kind) }
}

export function originalGroup(row: ImportRow) {
  const path = row.path.replaceAll('/', '\\')
  return JSON.stringify([
    row.kind,
    path.slice(0, path.lastIndexOf('\\') + 1).toLowerCase(),
    normalizeTitle(row.plan.edition || ''),
    normalizeTitle(row.sourceTitle ?? row.plan.title),
  ])
}

export function applyGroupTitle(rows: ImportRow[], source: ImportRow) {
  const group = originalGroup(source)
  const active = new Set(reviewBatch(rows).selected)
  return rows.map((row) => {
    if (!active.has(row) || row.plan.customTitle || originalGroup(row) !== group) return row
    return updatePlan(row, { ...row.plan, title: source.plan.title.trim(), customTitle: true })
  })
}

// Keep duplicate resolution derived from the checked rows. Unchecking the first copy
// promotes the next one without a second disk read.
export function reviewBatch(rows: ImportRow[], known = new Set<string>()) {
  const duplicates = new Map<string, string>()
  const digests = new Map<string, ImportRow>()
  const selected: ImportRow[] = []
  // Windows may sort "（３）- cópia.epub" before "（３）.epub".
  // Prefer a reviewed name, then a filename with a usable number.
  const rank = (r: ImportRow) =>
    (r.plan.customTitle || r.plan.manualNumber ? 8 : 0) +
    (r.plan.number != null ? 4 : 0) -
    (/(?:^|[\s_(-])(c[oó]pia|copy|duplicate|duplicado|コピー)(?=[\s_.)-]|$)/iu.test(base(r.path))
      ? 2
      : 0) -
    (r.reconfirm || r.error ? 16 : 0)
  const candidates = queue(rows).filter((r) => r.inspection)
  for (const row of candidates) {
    const digest = row.inspection!.digest
    const previous = digests.get(digest)
    if (!previous || rank(row) > rank(previous)) digests.set(digest, row)
  }
  for (const row of candidates) {
    const chosen = digests.get(row.inspection!.digest)!
    if (chosen === row) selected.push(row)
    else duplicates.set(row.path, chosen.path)
  }
  const done = rows.filter((r) => r.state === 'done')
  const issues = conflicts(
    [...done, ...selected].map((r) => ({ id: r.path, kind: r.kind, plan: r.plan })),
  )
  for (const row of done) issues.delete(row.path)
  for (const row of selected) {
    if (row.plan.number != null && known.has(partKey(row.kind, row.plan)))
      issues.set(row.path, 'Esta parte já existe. Confira o número ou informe outra edição.')
    if (needsReader(row)) issues.set(row.path, 'Escolha o leitor do EPUB.')
    if (row.inspection?.choices?.length && row.chosenSub===undefined) issues.set(row.path,'Compare as legendas e escolha uma opção.')
    if (row.reconfirm) issues.set(row.path, 'A origem mudou. Confirme o novo conteúdo.')
  }
  const executable = selected.filter((row) => !issues.has(row.path) && !row.error).sort(compareRows)
  const allowed = new Set(executable)
  const drafts = rows.filter((r) => pending(r) && !duplicates.has(r.path) && !allowed.has(r))
  const editions = new Set(
    [...done, ...selected].map((r) =>
      JSON.stringify([r.kind, normalizeTitle(r.plan.title), normalizeTitle(r.plan.edition || '')]),
    ),
  )
  return {
    issues,
    duplicates,
    selected,
    executable,
    drafts,
    editions: editions.size,
    bytes: executable.reduce((sum, r) => sum + (r.inspection?.bytes ?? 0), 0),
  }
}
export const needsReader = (r: ImportRow) => !!r.inspection?.evidence?.uncertain && !r.plan.readerChosen
export function rechecked(row: ImportRow, check: Inspection): ImportRow {
  const next = checkedRow(row.path, check)
  const changed = !!row.inspection && row.inspection.digest !== check.digest
  const preserveKind = row.plan.readerChosen && /\.epub$/i.test(row.path)
  const kind = preserveKind ? row.kind : check.kind
  const same = row.inspection || row.plan.customTitle || row.plan.manualNumber || preserveKind
  const plan = same ? { ...row.plan } : next.plan
  if (changed) delete plan.readerChosen
  return {
    ...updatePlan(next, plan, kind),
    sourceTitle: row.sourceTitle || next.sourceTitle,
    checked: pending(next) && (row.checked ?? true),
    chosenSub:!changed && check.choices?.every(c=>row.inspection?.choices?.some(x=>x.path===c.path && x.signature===c.signature)) &&
      (row.chosenSub==='' || check.choices.some(c=>c.path===row.chosenSub)) ? row.chosenSub : undefined,
    reconfirm: pending(next) && (changed || row.reconfirm),
  }
}
export async function recoverBatch(
  draft: ImportDraft,
  inspect: (path: string) => Promise<Inspection>,
  progress: (n: number) => void,
  stopped: () => boolean,
) {
  const waiting = resumeRows(draft).filter(pending)
  const recovered: ImportRow[] = []
  for (const row of waiting) {
    if (stopped()) {
      recovered.push({ ...row, error: 'Conferência interrompida.', state: 'error' })
      continue
    }
    try {
      recovered.push(rechecked(row, await inspect(row.path)))
    } catch (e) {
      recovered.push({ ...row, state: 'error', error: e instanceof Error ? e.message : String(e) })
    }
    progress(recovered.length)
  }
  return recovered
}
export function compareRows(a: ImportRow, b: ImportRow) {
  return (
    a.plan.title.localeCompare(b.plan.title, 'ja', { numeric: true }) ||
    a.kind.localeCompare(b.kind) ||
    (a.plan.season ?? 1) - (b.plan.season ?? 1) ||
    (a.plan.number ?? Infinity) - (b.plan.number ?? Infinity) ||
    a.path.localeCompare(b.path, 'ja', { numeric: true })
  )
}

export function catalogGroups(rows: ImportRow[]) {
  const groups = new Map<string,ImportRow[]>()
  for (const row of rows) {
    const {title,edition,season,axis} = row.plan
    const key = JSON.stringify([row.kind,normalizeTitle(title),axis,season ?? 1,normalizeTitle(edition || '')])
    const group = groups.get(key) ?? []
    group.push(row)
    groups.set(key,group)
  }
  return [...groups.values()].map(group=>group.sort(compareRows))
}

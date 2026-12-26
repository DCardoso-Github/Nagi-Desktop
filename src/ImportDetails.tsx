import { useState, useEffect } from 'react'
import {
  ArrowRight,
  BookOpen,
  Check,
  Copy,
  FileSearch,
  FolderOpen,
  GalleryVerticalEnd,
  Link2,
  RefreshCw,
  RotateCcw,
  ScanText,
} from 'lucide-react'
import {CompareSubs} from './CompareSubs'
import { base, notifyError } from './core'
import { iconOf } from './ui'
import { library } from './processing'
import { NumberFields } from './PartEditor'
import {
  type ImportRow,
  updatePlan,
  needsReader,
  originalGroup,
  applyGroupTitle,
  pending,
} from './batchImport'
import { partName } from './partPlan'
import type { useBatchImport, ImportProps } from './useBatchImport'
import { IdentityButton } from './Identification'

type Model = ReturnType<typeof useBatchImport>
export const sizeText = (bytes: number) =>
  bytes >= 1024 ** 3
    ? (bytes / 1024 ** 3).toLocaleString('pt-BR', { maximumFractionDigits: 2 }) + ' GB'
    : bytes < 1024 ** 2
      ? Math.ceil(bytes / 1024) + ' KB'
      : Math.ceil(bytes / 1024 ** 2).toLocaleString('pt-BR') + ' MB'
function Preview({ row }: { row: ImportRow }) {
  const [visible, show] = useState(needsReader(row))
  const [preview, load] = useState<{ text?: string; image?: string }>()
  const [error, fail] = useState('')
  const path = row.path,
    digest = row.inspection?.digest
  const supported = /\.(epub|cbz|zip)$/i.test(path)
  useEffect(() => {
    let active = true
    if (!visible || !supported || !digest) return
    library<{ text?: string; image?: string }>('importPreview', { path, digest })
      .then((data) => {
        if (active) load(data ?? {})
      })
      .catch((e) => {
        if (active) fail(notifyError(e))
      })
    return () => {
      active = false
    }
  }, [visible, path, digest, supported])
  if (!supported || !digest) return null
  return (
    <div className="int-preview">
      <button className="textbtn" onClick={() => show(!visible)} aria-expanded={visible}>
        <FileSearch />
        {visible ? 'Ocultar amostra' : 'Ver amostra'}
      </button>
      {visible && (
        <div>
          {error ||
            (!preview ? (
              'Carregando…'
            ) : (
              <>
                {preview.image && <img alt="Amostra do arquivo" src={preview.image} />}
                <span lang="ja">
                  {preview.text || (!preview.image ? 'Amostra indisponível. Confira a origem.' : '')}
                </span>
              </>
            ))}
        </div>
      )}
    </div>
  )
}

export function ImportDetails({ row, m, props }: { row: ImportRow; m: Model; props: ImportProps }) {
  const [spread, show] = useState(false)
  const file = base(row.path)
  const { plan, inspection: i } = row
  const { patch, review } = m
  const Icon = iconOf(row.kind)
  const duplicate = review.duplicates.get(row.path)
  const issue = review.issues.get(row.path)
  const selected = review.selected.filter(
    (r) => !r.plan.customTitle && originalGroup(r) === originalGroup(row),
  )
  const work = props.api.db.works.find((w) => w.id === (row.work || i?.work))
  const change = (p: Partial<typeof plan>) => patch(updatePlan(row, { ...plan, ...p }))
  const pick = (kind: string) => patch(updatePlan(row, { ...plan, readerChosen: true }, kind))
  const folder: Record<string, string> = {
    Mangá: 'Mangás',
    Novel: 'Novels',
    Vídeo: 'Animes e vídeos',
    Escuta: 'Audiobooks',
  }
  return (
    <section aria-label="Conferência do arquivo" className="int-inspector">
      <div className="int-head">
        <span className="int-icon">
          <Icon />
        </span>
        <div>
          <b>{file}</b>
          <small>
            {[row.kind, i && sizeText(i.bytes), i?.evidence?.pages && i.evidence.pages + ' páginas']
              .filter(Boolean)
              .join(' · ')}
          </small>
        </div>
      </div>
      {i?.choices?.length && pending(row)?<CompareSubs src={row.path} choices={i.choices} value={row.chosenSub} choose={chosenSub=>patch({...row,chosenSub})}/>:null}
      {!i?.choices?.length && i?.subtitle && <small title={i.subtitle}>Legenda detectada · {base(i.subtitle)}</small>}
      {row.error && (
        <div className="int-warning">
          <span role="alert">{row.error}</span>
          <button className="secondary" onClick={() => void m.retry(row)}>
            <RefreshCw />
            Analisar novamente
          </button>
        </div>
      )}
      {duplicate && (
        <p>
          O conteúdo é idêntico a <b>{duplicate}</b>. Desmarque o outro arquivo para usar este.
        </p>
      )}
      {row.state === 'exists' && (
        <div className="int-hint">
          {i?.duplicate === 'trash' ? (
            <>
              Esta obra está na Lixeira. A restauração mantém o histórico.
              <button className="secondary" onClick={() => void m.restore(row)}>
                <RotateCcw />
                Restaurar da Lixeira
              </button>
            </>
          ) : (
            <>Este conteúdo já está na Biblioteca.</>
          )}
        </div>
      )}
      {work && !pending(row) && (
        <div className="line wrap">
            <button className="secondary" onClick={() => m.save(() => props.view(work.id))}>
            Ver obra
            <ArrowRight />
          </button>
            {work.kind === 'Mangá' && (
              <button className="secondary" onClick={() => m.save(() => props.view(work.id, 'ocr'))}>
                <ScanText /> Processar OCR
              </button>
            )}
            <IdentityButton api={props.api} w={work} />
        </div>
      )}
      {pending(row) && !duplicate && i && !row.error && (
        <>
          {i.evidence && <small>{i.evidence.reason}</small>}
          {row.reconfirm && (
            <div className="int-warning">
              O arquivo foi substituído desde a última conferência.
              <button
                className="secondary"
                onClick={() => patch({ ...row, reconfirm: false, checked: true })}
              >
                <Check />
                Confirmar novo conteúdo
              </button>
            </div>
          )}
          {/\.epub$/i.test(file) && (
            <div className="int-reader" role="group" aria-label={'Formato de ' + file}>
              <button
                aria-pressed={!needsReader(row) && row.kind === 'Novel'}
                onClick={() => pick('Novel')}
              >
                <BookOpen />
                Novel
              </button>
              <button
                aria-pressed={!needsReader(row) && row.kind === 'Mangá'}
                onClick={() => pick('Mangá')}
              >
                <GalleryVerticalEnd />
                Mangá
              </button>
            </div>
          )}
          {issue && !row.reconfirm && !needsReader(row) && <small role="alert">{issue}</small>}
          <Preview key={i.digest} row={row} />
          <label>
            Título da obra
            <input
              aria-label={'Título de ' + file}
              maxLength={280}
              value={plan.title}
              onChange={(e) => change({ title: e.target.value, customTitle: true })}
            />
          </label>
          {plan.customTitle && plan.title.trim() && !!selected.length && (
            <div className="int-hint">
              {!spread ? (
                <button className="textbtn" onClick={() => show(true)}>
                  Aplicar título a mais {selected.length}{' '}
                  {selected.length === 1 ? 'arquivo' : 'arquivos'} do grupo
                </button>
              ) : (
                <>
                  <b>Usar “{plan.title.trim()}” em</b>
                  {selected.map((item) => (
                    <small key={item.path}>{base(item.path)}</small>
                  ))}
                  <div className="line">
                    <button className="textbtn" onClick={() => show(false)}>
                      Cancelar
                    </button>
                    <button
                      className="secondary"
                      onClick={() => {
                        m.set(applyGroupTitle(m.rows, row))
                        show(false)
                      }}
                    >
                      <Check />
                      Confirmar título
                    </button>
                  </div>
                </>
              )}
            </div>
          )}
          <div className="int-fields">
            <NumberFields plan={plan} label={file} disabled={m.busy} onChange={change} />
            <label>
              Edição
              <input
                value={plan.edition ?? ''}
                placeholder="Padrão"
                maxLength={80}
                onChange={(e) => change({ edition: e.target.value })}
              />
            </label>
          </div>
          <div className="int-line">
            <small>
              {plan.manualNumber
                ? 'Numeração manual'
                : plan.number == null
                  ? 'Sem número detectado'
                  : partName[plan.axis] + ' do arquivo'}
            </small>
            {['Mangá', 'Novel'].includes(row.kind) && (
              <button
                className="textbtn"
                onClick={() =>
                  change({ axis: plan.axis === 'volume' ? 'chapter' : 'volume', manualNumber: true })
                }
              >
                {plan.axis === 'volume' ? 'Usar capítulo' : 'Usar volume'}
              </button>
            )}
          </div>
          {!row.checked && (
            <button className="secondary" onClick={() => patch({ ...row, checked: true })}>
              Incluir na importação
            </button>
          )}
        </>
      )}
      <div className="int-path">
        <b>
          <FolderOpen />
          Origem
        </b>
        <span>{row.path}</span>
        {pending(row) && !duplicate && (
          <>
            <b>
              {m.external ? <Link2 /> : <Copy />}
              {m.external ? 'Manter na origem' : 'Destino previsto'}
            </b>
            <span>
              {m.external
                ? 'O arquivo precisa permanecer neste local.'
                : [
                    m.catalog.root || 'Biblioteca',
                    folder[row.kind],
                    plan.title,
                    row.title + (file.match(/\.[^.]+$/)?.[0] || ''),
                  ]
                    .filter(Boolean)
                    .join(' / ')}
            </span>
          </>
        )}
      </div>
    </section>
  )
}

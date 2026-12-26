import './dictionaryStats.css'
import { memo, useEffect, useState, type ReactNode, type MouseEvent } from 'react'
import { ChevronDown, ChevronUp } from 'lucide-react'
import { call, type Entry } from './core'
import { grammarSections } from './grammarGuide'
import { rubyParts, glossary, dictionaryText } from './glossary'
import { shortName, type Form } from './senseNavigation'
import { Illustrations } from './DictionaryEntry'
import { Pitch } from './Dictionaries'
import { readings, type MetaItem } from './pitch'

export function Headword({ term, reading }: { term: string; reading: string }) {
  return (
    <span lang="ja" className="lexeme">
      {rubyParts(term, reading).map(({ base, kana }, i) =>
        kana ? (
          <ruby key={i}>
            {base}
            <rt>{kana}</rt>
          </ruby>
        ) : (
          <span key={i}>{base}</span>
        ),
      )}
    </span>
  )
}

export function WordStats({
  term,
  reading,
  accent,
}: {
  term: string
  reading: string
  accent?: number
}) {
  const [items, set] = useState<MetaItem[]>([]),
    [full, change] = useState(false)
  useEffect(() => {
    let alive = true
    set([])
    call<MetaItem[]>('frequencies', { term, reading })
      .then((r) => {
        if (alive) set(r)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [term, reading])
  const { frequencies, accents, annotations, records } = readings(items, reading)
  if (!records.length && !accents.length) return null
  const active = accents.find(([n]) => n === accent) || accents[0]
  const visible = frequencies.slice(0, accents.length ? 2 : 3)
  return (
    <>
      <div className="statstrip">
        {!full && accents.length > 0 && (
          <div className="mainpitch">
            <Pitch reading={reading} n={active[0]} source={active[1]} />
          </div>
        )}
        {!full &&
          visible.map(([label, value]) => (
            <span className="rankpill" title={label + ' · ' + value} key={label}>
              <small>{label}</small>
              <b>{value}</b>
            </span>
          ))}
        <button
          className="statsbutton"
          title="Acento e frequência"
          aria-label="Detalhar acento e frequência"
          aria-expanded={full}
          onClick={() => change(!full)}
        >
          {!full && frequencies.length - visible.length + accents.length - Number(!!accents.length) > 0
            ? '+' + (frequencies.length - visible.length + Math.max(0, accents.length - 1))
            : null}
          {full ? (
            <>
              Recolher
              <ChevronUp />
            </>
          ) : (
            <ChevronDown />
          )}
        </button>
      </div>
      {full && <ReferenceDetails data={{ accents, annotations, records }} reading={reading} />}
    </>
  )
}

export function ReferenceDetails({
  data,
  reading,
}: {
  data: Pick<ReturnType<typeof readings>, 'accents' | 'annotations' | 'records'>
  reading: string
}) {
  const { accents, annotations, records } = data
  return (
    <section className="popstats">
      {accents.length > 0 && (
        <>
          <h4>Acento tonal</h4>
          {accents.map(([n, src]) => (
            <div className="pitchrow" key={n}>
              <Pitch reading={reading} n={n} source={src} />
              <small>
                <span lang="ja">{src.join(' · ')}</span>
                {Array.from(annotations.get(n) || [], (note) => (
                  <span className="pitch-note" key={note}>
                    {note}
                  </span>
                ))}
              </small>
            </div>
          ))}
        </>
      )}
      {[false, true].map((kanji) => {
        const corpus = records.filter((r) => r.kanji === kanji)
        return (
          corpus.length > 0 && (
            <div className="corpus" key={String(kanji)}>
              <h4>{kanji ? 'Frequência do kanji' : 'Frequência da palavra'}</h4>
              <div className="rankset">
                {corpus.map(({ label, specific, general }) => (
                  <span className="rankpill" key={label}>
                    <small>{label}</small>
                    {specific.length > 0 && <b>{specific.join(' · ')}</b>}
                    {general.length > 0 && (
                      <b>
                        {general.join(' · ')}
                        {!kanji && ' · grafia'}
                      </b>
                    )}
                  </span>
                ))}
              </div>
            </div>
          )
        )
      })}
    </section>
  )
}

// Use ruby only when a source explicitly provides a kana gloss in parentheses.
// Quotes remain part of the definition. Neither text nor tags become HTML.
function inline(text: string, cleaned = false) {
  const tokens = (cleaned ? text : dictionaryText(text)).split(/(「[^「」\n]{1,160}」)/gu)
  return tokens.map((s, i) => {
    const parts = s.split(
      /([\p{Script=Han}々]+[\u2009\u200b]*[（(][\p{Script=Hiragana}\p{Script=Katakana}ー]+[)）])/u,
    )
    const content = parts.map((p, k) => {
      const m = p.match(
        /^([\p{Script=Han}々]+)[\u2009\u200b]*[（(]([\p{Script=Hiragana}\p{Script=Katakana}ー]+)[)）]$/u,
      )
      return m ? (
        <ruby key={k}>
          {m[1]}
          <rt>{m[2]}</rt>
        </ruby>
      ) : (
        p
      )
    })
    return s.startsWith('「') ? (
      <span className="cited" key={i}>
        {content}
      </span>
    ) : (
      <span key={i}>{content}</span>
    )
  })
}

function DefinitionBody({ body, grammar }: { body: string; grammar: boolean }) {
  if (/^(?:\[|［|【)(?:意味|接続|英訳|例文|使い方|文型|Meaning|Structure|Examples)/mu.test(body)) {
    const parts = grammarSections(body)
    if (parts.length)
      return (
        <span className="sense-sections">
          {parts.map(({ title, lines }, i) => (
            <span key={i}>
              <strong lang="pt-BR">{title}</strong>
              {lines.map((line, j) => (
                <span
                  key={j}
                  className={
                    title === 'Exemplos' && /^[a-z“"(']/i.test(line) ? 'example-translation' : undefined
                  }
                >
                  {inline(line, true)}
                </span>
              ))}
            </span>
          ))}
        </span>
      )
  }
  if (grammar && body.includes('\n')) {
    return (
      <span className="grammar-lines">
        {body.split(/\n+/).map((line, i) => (
          <span key={i} className={/^[❶-❿①-⑳]/u.test(line) ? 'grammar-example' : undefined}>
            {inline(line, true)}
          </span>
        ))}
      </span>
    )
  }
  return <>{inline(body, true)}</>
}

const tagNames: Record<string, string> = {
  v5u: 'Verbo godan · う',
  v1: 'Verbo ichidan',
  vt: 'Transitivo',
  vi: 'Intransitivo',
  n: 'Substantivo',
  'adj-i': 'Adjetivo い',
  'adj-na': 'Adjetivo な',
  adv: 'Advérbio',
  uk: 'Geralmente em kana',
  vs: 'Verbo する',
}

export function DictionaryFlow({
  forms,
  selected,
  disabled,
  choose,
  lookup,
  action,
  audio,
  firstHeading = false,
  full,
}: {
  forms: Form[]
  selected?: Entry
  disabled?: boolean
  choose?: (item: Entry) => void
  lookup?: (q: string) => void
  action?: (entry: Entry, n: number) => ReactNode
  audio?: (form: Form) => ReactNode
  firstHeading?: boolean
  full?: (entries: Entry[]) => ReactNode
}) {
  return (
    <div className={forms.length > 24 ? 'dictflow long' : 'dictflow'}>
      {forms.map((f, i) => {
        const read = f.kind === 'kanji' ? f.term : f.reading
        const first = f.sources[0].items[0]
        return (
          <div className="lexform" key={f.key}>
            {(i > 0 || firstHeading) && (
              <div className="flowheading">
                <Headword term={f.term} reading={read} />
                {f.kind === 'kanji' && <small>Kanji</small>}
                {f.kind === 'grammar' && <small>Gramática</small>}
                {first.level && <span className="lexlevel" title={first.levelEstimated?'Nível estimado':undefined}>{first.levelEstimated?'≈':''}{first.level}</span>}
                {f.kind !== 'kanji' && audio?.(f)}
              </div>
            )}
            {f.sources.map(({ name, items }) => {
              return (
                <section
                  className="lexsource"
                  key={name}
                  data-source={name}
                  aria-label={name + ' · ' + f.term + ' ' + read}
                >
                  <div className="sourcetitle">
                    <span lang="ja" title={name}>
                      {shortName(name)}
                    </span>
                    <small lang="ja">
                      {f.term}
                      {read && f.term !== read ? '  ·  ' + read : ''}
                    </small>
                    {full?.(items)}
                  </div>
                  {items.map((e, k) => {
                    const picked = selected?.ref === e.ref
                    return (
                      <div key={e.ref} className={'poprow' + (picked ? ' picked' : '')}>
                        <Gloss
                          item={e}
                          n={items.length > 1 ? k + 1 : 0}
                          selected={picked}
                          disabled={!!disabled}
                          choose={choose}
                          lookup={lookup}
                        />
                        {action?.(e, k + 1)}
                      </div>
                    )
                  })}
                </section>
              )
            })}
          </div>
        )
      })}
    </div>
  )
}

const Gloss = memo(function Gloss({
  item,
  n,
  selected,
  disabled,
  choose,
  lookup,
}: {
  item: Entry
  n: number
  selected: boolean
  disabled: boolean
  choose?: (entry: Entry) => void
  lookup?: (q: string) => void
}) {
  const def =
    item.prefix && item.definition.startsWith(item.prefix + '\n')
      ? item.definition.slice(item.prefix.length + 1)
      : item.definition
  const { tag, body, number } = glossary({
    ...item,
    definition: n ? def.replace(/^[1-9]\ufe0f?\u20e3\s*/u, '') : def,
  })
  const tags = (item.details?.tags || []).map((t) => t.trim()).filter(Boolean)
  function explore(ev: MouseEvent<HTMLElement>) {
    if (disabled || !ev.shiftKey || !lookup) return false
    const q = pointedText(ev)
    if (!q) return false
    ev.preventDefault()
    window.getSelection()?.removeAllRanges()
    lookup(q)
    return true
  }
  return (
    <div className="sensecontent">
      {item.kind === 'kanji' && item.reading && (
        <div lang="ja" className="articlehead">
          {item.reading}
        </div>
      )}
      {item.heading && (
        <div className="articlehead" lang="ja" onClick={explore}>
          {inline(item.heading)}
        </div>
      )}
      <div
        role={choose ? 'button' : undefined}
        tabIndex={choose && (selected || !lookup || n <= 1) ? 0 : undefined}
        aria-pressed={choose ? selected : undefined}
        aria-disabled={disabled}
        className="popdef"
        title={lookup ? 'Shift + clique para consultar uma palavra desta definição' : undefined}
        onKeyDown={(ev) => {
          if (!disabled && (ev.key === ' ' || (ev.key === 'Enter' && !lookup)) && choose) {
            ev.preventDefault()
            choose(item)
          }
        }}
        onClick={(ev) => {
          if (!disabled && !explore(ev) && window.getSelection()?.isCollapsed !== false) choose?.(item)
        }}
      >
        <span className="ordinal">{n || number || 1}</span>
        <span className="sensecopy">
          {tag && <span className="wordclass">{tag}</span>}
          {tags.map((t, i) => (
            <span className="wordclass" title={tagNames[t] || t} key={i}>
              {t}
            </span>
          ))}
          <span className="glossbody" lang={item.source.startsWith('JMdict') ? 'en' : 'ja'}>
            <DefinitionBody body={body} grammar={item.kind === 'grammar'} />
          </span>
        </span>
      </div>
      <SenseDetails
        item={item}
        explore={(ev) => {
          if (!disabled && !explore(ev) && window.getSelection()?.isCollapsed !== false) choose?.(item)
        }}
      />
      <Illustrations item={item} select={disabled ? undefined : () => choose?.(item)} />
    </div>
  )
})
function SenseDetails({
  item,
  explore,
}: {
  item: Entry
  explore: (e: MouseEvent<HTMLElement>) => void
}) {
  const { examples = [], notes = [] } = item.details || {}
  const general = item.entryNotes || []
  if (!examples.length && !notes.length && !general.length) return null
  return (
    <div className="senseaside" onClick={explore}>
      {examples.length > 0 && (
        <div className="senseexamples" aria-label="Exemplos">
          {examples.map(({ text, lang, translation, translationLang }, i) => (
            <span key={i} className={'phrasepair' + (translation ? ' bilingual' : '')} lang={lang}>
              {translation && <small>{lang.toUpperCase()}</small>}
              {inline(text)}
              {translation && (
                <span lang={translationLang} className="translation">
                  <small>{translationLang?.toUpperCase()}</small>
                  {translation}
                </span>
              )}
            </span>
          ))}
        </div>
      )}
      {notes.length > 0 && (
        <div className="sensenotes" lang="ja">
          <small lang="pt-BR">Nota</small>
          {notes.map((note, i) => (
            <span key={i}>{inline(note.replace(/^see:\s*·\s*/, '→ '))} </span>
          ))}
        </div>
      )}
      {general.length > 0 && (
        <div className="sensenotes" lang="ja">
          <small lang="pt-BR">Nota do verbete</small>
          {general.map((note, i) => (
            <span key={i}>{inline(note)} </span>
          ))}
        </div>
      )}
    </div>
  )
}

function pointedText(e: MouseEvent<HTMLElement>) {
  const r = document.caretRangeFromPoint?.(e.clientX, e.clientY)
  if (!r || r.startContainer.nodeType !== Node.TEXT_NODE || !e.currentTarget.contains(r.startContainer))
    return ''
  const rest = r.startContainer.textContent?.slice(r.startOffset) || ''
  return rest.match(/^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}々ー]{1,20}/u)?.[0] || ''
}

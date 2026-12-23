import { useEffect, useState } from 'react'
import { BookOpen, Lightbulb, MessageSquareText, Shapes } from 'lucide-react'
import { call, type Entry } from './core'
import { type Topic } from './jlpt'
import { readingKana } from './pitch'
import { dictionaryText } from './glossary'
import { gradeLabel } from './jlpt'
import { grammarSections, studyNote } from './grammarGuide'
import { definitionChoices, selectedArticle } from './definitionChoice'
import { GlossText } from './CardAppearance'

export function ExampleText({ text, term }: { text: string; term: string }) {
  const needle = term.replace(/[〜～~…]/gu, '').trim()
  const at = needle ? text.indexOf(needle) : -1
  return (
    <p lang="ja">
      {at < 0 ? (
        text
      ) : (
        <>
          {text.slice(0, at)}
          <mark>{needle}</mark>
          {text.slice(at + needle.length)}
        </>
      )}
    </p>
  )
}

function Grammar({ topic }: { topic: Topic }) {
  const tip = studyNote(topic.term)
  const [full, setFull] = useState<string | null>()
  const [attempt, retry] = useState(0)
  useEffect(() => {
    if (!topic.more) return
    let alive = true
    void call<Entry[]>('lookup', { query: topic.term, prefix: false })
      .then((entries) => {
        const match = entries.find(
          (e) =>
            e.ref === topic.more &&
            e.kind === 'grammar' &&
            e.source === topic.source &&
            e.term.replace(/^[〜～~]/,'') === topic.term,
        )
        if (alive) setFull(match?.definition || null)
      })
      .catch(() => {
        if (alive) setFull(null)
      })
    return () => {
      alive = false
    }
  }, [topic.more, topic.source, topic.term, attempt])
  const sections = grammarSections(dictionaryText(full ?? topic.meaning ?? ''))
  return (
    <>
      {tip && (
        <section className="usage-tip">
          <h4>
            <Lightbulb />
            Como usar
          </h4>
          <p>{tip[1]}</p>
          <div className="formation">{tip[0]}</div>
        </section>
      )}
      {topic.example && (
        <section>
          <h4>
            <MessageSquareText />
            Exemplo
          </h4>
          <ExampleText text={topic.example} term={topic.term} />
        </section>
      )}
      {topic.more && full === null && (
        <small role="alert">
          Só a prévia está disponível.{' '}
          <button
            className="textbtn"
            onClick={() => {
              setFull(undefined)
              retry(attempt + 1)
            }}
          >
            Tentar novamente
          </button>
        </small>
      )}
      {topic.more && full === undefined && <small role="status">Abrindo verbete completo…</small>}
      {sections.map(({ title, lines }, i) => (
        <section key={i}>
          <h4>
            {title === 'Formação' ? (
              <Shapes />
            ) : title === 'Exemplos' ? (
              <MessageSquareText />
            ) : (
              <BookOpen />
            )}
            {title}
          </h4>
          {lines.map((line, k) =>
            title === 'Formação' ? (
              <div className="formation" key={k} lang="ja">
                {line}
              </div>
            ) : title === 'Exemplos' ? (
              <ExampleText text={line} term={topic.term} key={k} />
            ) : (
              <p key={k} lang={title === 'Em inglês' ? 'en' : topic.source === 'Nagi' ? 'pt-BR' : 'ja'}>
                {line}
              </p>
            ),
          )}
        </section>
      ))}
    </>
  )
}

function Lexicon({ topic }: { topic: Topic }) {
  const [articles, set] = useState<{ value: string; source: string; reading: string }[]>()
  const [choice, choose] = useState(0)
  const [attempt, retry] = useState(0)
  const [failed, fail] = useState(false)
  const article = articles?.[choice]
  const kanji = topic.area === 'Kanji'
  useEffect(() => {
    let live = true
    const timer = setTimeout(() => {
      void call<Entry[]>('lookup', { query: topic.term, prefix: false })
        .then((rows) => {
          if (!live) return
          const same = rows.filter(
            (row) =>
              row.term === topic.term &&
              row.kind !== 'grammar' &&
              (kanji ||
                !topic.reading ||
                !row.reading ||
                readingKana(row.reading) === readingKana(topic.reading)),
          )
          const groups = definitionChoices(
            same,
            { term: topic.term, reading: topic.reading, kind: kanji ? 'kanji' : 'term' },
            '',
          )
          set(
            groups.map((group) => {
              const entry = selectedArticle(group.source.items, [])
              return { source: entry.source, value: entry.definition, reading: group.form.reading }
            }),
          )
        })
        .catch(() => {
          if (live) fail(true)
        })
    }, 80)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [kanji, topic.term, topic.reading, attempt])
  return (
    <>
      {kanji && <section className="kanji-readings">
        <h4><BookOpen />{topic.strokes} {topic.strokes === 1 ? 'traço' : 'traços'} · {topic.grade ? 'Jōyō · ' + gradeLabel(topic.grade) : 'Fora da lista Jōyō'}</h4>
        {topic.on && <p lang="ja"><b>音読み</b>　{topic.on}</p>}
        {topic.kun && <p lang="ja"><b>訓読み</b>　{topic.kun}</p>}
      </section>}
      {topic.meaning && (
        <section>
          <h4>
            <BookOpen />
            Sentido
          </h4>
          <p>{topic.meaning}</p>
        </section>
      )}
      {articles && articles.length > 1 && (
        <select
          aria-label="Dicionário do verbete"
          value={choice}
          onChange={(e) => choose(Number(e.target.value))}
        >
          {articles.map((item, i) => (
            <option value={i} key={i}>
              {item.source || 'Dicionário'}
              {item.reading ? ' · ' + item.reading : ''}
            </option>
          ))}
        </select>
      )}
      {article && (
        <section>
          <h4>
            <BookOpen />
            {article.source || 'Dicionário'}
          </h4>
          {kanji && article.reading && article.reading !== topic.term && (
            <p lang="ja">{article.reading}</p>
          )}
          <div className="card-gloss">
            <GlossText value={article.value} />
          </div>
        </section>
      )}
      {failed ? (
        <small role="alert">
          Não foi possível consultar o dicionário.{' '}
          <button
            className="textbtn"
            onClick={() => {
              fail(false)
              retry(attempt + 1)
            }}
          >
            Tentar novamente
          </button>
        </small>
      ) : !articles ? (
        <small role="status">Consultando dicionários…</small>
      ) : (
        !article && !topic.meaning && <small>Sem definição exata nos dicionários ativos.</small>
      )}
      {topic.example && (
        <section>
          <h4>
            <MessageSquareText />
            Exemplo
          </h4>
          <ExampleText text={topic.example} term={topic.term} />
        </section>
      )}
    </>
  )
}

export function TopicArticle({ topic, follow }: { topic: Topic; follow: (word: string) => void }) {
  return (
    <div className="topic-article">
      {topic.related && (
        <section>
          <h4>
            <Shapes />
            Palavras com {topic.term}
          </h4>
          <div className="related-words">
            {topic.related.map((word) => (
              <button lang="ja" key={word} onClick={() => follow(word)}>
                {word}
              </button>
            ))}
          </div>
        </section>
      )}
      {topic.area === 'Gramática' ? <Grammar topic={topic} /> : <Lexicon topic={topic} />}
    </div>
  )
}

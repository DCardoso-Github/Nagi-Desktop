import { useMemo } from 'react'
import { Network, Layers3, ChevronRight } from 'lucide-react'
import type { Card, Data } from './core'
import { cardIndex, linksFor, spelling } from './cardWeb'

export type Browse = (card: Card, tab?: string) => void

export function LinkedTerm({ card, browse }: { card: Card; browse: Browse }) {
  return (
    <strong lang="ja">
      {Array.from(card.term).map((ch, i) =>
        /\p{Script=Han}/u.test(ch) ? (
          <button
            key={i}
            type="button"
            className="web-char"
            aria-label={'Kanji Web · ' + ch}
            title={'Kanji Web · ' + ch}
            onClick={() => browse(card, spelling(ch))}
          >
            {ch}
          </button>
        ) : (
          ch
        ),
      )}
    </strong>
  )
}
export function Connections({
  db,
  card,
  browse,
  showLinks,
}: {
  db: Data
  card: Card
  browse: Browse
  showLinks: boolean
}) {
  const index = cardIndex(db.cards)
  const total = index.terms.get(spelling(card.term))?.filter((c) => c.deck === card.deck).length || 1
  const links = useMemo(() => linksFor(index, card), [index, card])
  return (
    <div className="card-links">
      <button className="web-launch" onClick={() => browse(card, 'links')}>
        <Network /> Kanji Web
      </button>
      {total > 1 && (
        <button className="web-group" onClick={() => browse(card, 'word')}>
          <Layers3 />
          {total} cartões
        </button>
      )}
      {showLinks && links.length > 0 && (
        <div className="quick-links">
          {links.slice(0, 2).map((link) => (
            <button
              key={link.term}
              lang="ja"
              title={link.reason}
              className={link.reason === 'Vínculo pessoal' ? 'pinned' : ''}
              onClick={() =>
                link.cards.length ? browse(link.cards[0]) : browse(card, 'ref:' + link.term)
              }
            >
              {link.term}
              <ChevronRight />
            </button>
          ))}
          {links.length > 2 && (
            <button onClick={() => browse(card, 'links')} aria-label="Todas as expressões relacionadas">
              +{links.length - 2}
            </button>
          )}
        </div>
      )}
    </div>
  )
}

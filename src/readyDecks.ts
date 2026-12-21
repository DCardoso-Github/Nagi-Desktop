import { starter } from './jlpt'
import grammarRows from './grammarCards.txt?raw'

function deckCard(
  id: string,
  level: string,
  term: string,
  reading: string,
  definition: string,
  sentence: string,
  grammar: boolean,
) {
  const target = grammar && term === 'ている' && sentence.includes('でいる') ? 'でいる' : term
  return {
    term,
    reading,
    definition,
    ref: 'nagi:' + id,
    source: 'Nagi',
    kind: grammar ? 'grammar' : 'term',
    target,
    offset16: sentence.indexOf(target),
    sentence,
    labels: level,
    title: 'Nagi · ' + level,
    deck: 'Nagi · ' + (grammar ? 'Gramática' : 'Vocabulário') + '::' + level,
  }
}

const vocabulary = starter
  .filter((row) => !row.grammar)
  .map((row) => deckCard(row.id, row.level, row.term, row.reading, row.meaning, row.example, false))
const grammar = grammarRows
  .trim()
  .split(/\r?\n/)
  .map((line) => {
    const [id, level, term, meaning, sentence] = line.split('|')
    return deckCard(id, level, term, term, meaning, sentence, true)
  })

export const initialDecks = [...vocabulary, ...grammar]

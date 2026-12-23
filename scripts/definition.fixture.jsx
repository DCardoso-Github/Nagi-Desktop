import { Provider } from '@radix-ui/react-tooltip'
import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Layers3 } from 'lucide-react'
import { CardBrowser } from '../src/CardBrowser'
import { WindowBar } from '../src/Window'
import { initial } from '../src/core'
import { installLeveling } from '../src/leveling'
import '@fontsource-variable/inter/index.css'
import '@fontsource-variable/manrope/index.css'
import '../src/style.css'
import '../src/extended.css'
import '../src/studio.css'
import '../src/workspace.css'
import '../src/immersion.css'
import '../src/focus.css'
import '../src/cards.css'
import '../src/cardWeb.css'
import '../src/layout.css'
import '../src/collection.css'
import '../src/edition.css'
import '../src/update.css'
import '../src/desktop22.css'
import '../src/desktop23.css'
import '../src/collectionFlow.css'
import '../src/design/system.css'
import '../src/design/navigation.css'
import '../src/design/home.css'
import '../src/design/library.css'
import '../src/design/study.css'

function recording() {
  const count = 38400,
    data = new DataView(new ArrayBuffer(44 + 2 * count))
  function write(pos, text) {
    ;[...text].forEach((c, i) => data.setUint8(pos + i, c.charCodeAt(0)))
  }
  write(0, 'RIFF')
  data.setUint32(4, 36 + count * 2, true)
  write(8, 'WAVEfmt ')
  data.setUint32(16, 16, true)
  data.setUint16(20, 1, true)
  data.setUint16(22, 1, true)
  data.setUint32(24, 16000, true)
  data.setUint32(28, 32000, true)
  data.setUint16(32, 2, true)
  data.setUint16(34, 16, true)
  write(36, 'data')
  data.setUint32(40, count * 2, true)
  for (let i = 0; i < count; i++) {
    const t = i / count
    const amp = Math.sin(t * Math.PI * 4) ** 2 * (0.3 + 0.7 * Math.cos(t * 53) ** 2)
    data.setInt16(44 + 2 * i, Math.round(1700 * amp * Math.sin(i * 0.08)), true)
  }
  return URL.createObjectURL(new Blob([data], { type: 'audio/wav' }))
}
const audio = recording()
window.testAudio = recording()
const card = {
  term: '携帯',
  reading: 'けいたい',
  id: 'ke',
  deck: 'Imersão',
  source: 'デジタル大辞泉',
  level: 'N1',
  definition:
    'けい‐たい【携帯】\n［名］（スル）\n① 身につけたり、手に持ったりすること。「非常食を携帯する」\n② 「携帯電話」の略。',
  word_audio: audio,
  created: Date.now(),
  mastery: '',
  labels: '',
  reps: 0,
  due: 0,
  last_review: 0,
  kind: 'term',
  memo: 'anotação',
  related: '電話',
}
const db = {
  ...initial,
  works: [
    { id: 'tv', title: 'フールナイト', kind: 'Vídeo', part: 1, path: 'media.mp4' },
    { id: 'empty', title: 'Obra sem cartões', kind: 'Mangá' },
  ],
  examples: [
    {
      id: 'ex',
      work: 'tv',
      card: 'ke',
      sentence: 'あんた携帯持ってなかったもんね。',
      target: '携帯',
      offset16: 3,
      voice: audio,
      has_clip: 1,
      translation: 'tradução',
      prompt: 'teste',
      focus: 'teste',
    },
  ],
  cards: [
    card,
    {
      ...card,
      id: 'honkaku',
      term: '本格的',
      reading: 'ほんかくてき',
      created: Date.now() - 86400000,
      definition:
        'ほんかく‐てき【本格的】\n［形動］\n① 本来の格式・方式に従うさま。\n② 本調子になるさま。',
    },
  ],
}
const entry = {
  ref: '1',
  term: card.term,
  reading: card.reading,
  source: card.source,
  kind: 'term',
  definition: card.definition,
}
window.dict = [
  entry,
  {
    ...entry,
    ref: '2',
    source: '学習国語辞典',
    definition:
      'けいたい【携帯】\n① 外出するとき、身につけて持っていくこと。「水筒を携帯する」\n② 持ち運べる小型の電話。「携帯で話す」\n③ いつも手元に置くこと。',
  },
  { ...entry, ref: '3', source: 'JMdict', definition: 'carrying (on one’s person)' },
  { ...entry, ref: '4', source: 'JMdict', definition: 'mobile phone' },
]
function Example() {
  const [data, set] = useState(db)
  const msg = (message) => {
    window.notice = message
  }
  async function refresh() {
    if (window.edited) set({ ...data, cards: [{ ...card, ...window.edited }, data.cards[1]] })
  }
  return (
    <>
      <WindowBar
        reading={false}
        video={false}
        sandbox={false}
        msg={msg}
        palette={() => {}}
        navigation={
          <span className="detached-name">
            <Layers3 />
            Explorador de cartões
          </span>
        }
      />
      <div className="shell top-shell detached-shell">
        <main className="page" data-space="Cartões">
          <CardBrowser api={{ db: data, refresh, msg }} seed="" review={() => {}} />
        </main>
      </div>
    </>
  )
}
localStorage.setItem('theme', location.search === '?dark' ? 'dark' : 'light')
installLeveling()
createRoot(document.getElementById('root')).render(
  <Provider>
    <Example />
  </Provider>,
)

// Vite only. Use the production controls with temporary in-memory state.
import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { isTauri } from '@tauri-apps/api/core'
import { Provider } from '@radix-ui/react-tooltip'
import { BookOpen, Check, Library, Moon, Sun } from 'lucide-react'
import { MotionConfig } from 'motion/react'
import { Segments, Scale } from '../src/design/Controls'
import { Picker } from '../src/design/Picker'
import { Modal } from '../src/ui'
import '@fontsource-variable/inter/index.css'
import '@fontsource-variable/manrope/index.css'
import '../src/style.css'
import '../src/design/system.css'
import './components.css'

if (!import.meta.env.DEV || isTauri()) throw Error('Catálogo exclusivo do servidor de desenvolvimento.')

const options = [
  { value: 'todas', label: 'Todas', icon: <Library /> },
  { value: 'manga', label: 'Mangás', icon: <BookOpen /> },
]
const sources = [
  'Digital',
  'はし · 橋',
  'ばら · 薔薇',
  'ぱん · パン',
  'Dicionário de expressões japonesas e exemplos em contexto',
].map((label, value) => ({ value, label }))

function Gallery() {
  const [dark, theme] = useState(false)
  const [size, setSize] = useState(24)
  const [selected, select] = useState(0)
  const [area, choose] = useState('todas')
  const [opened, setOpened] = useState(false)
  const [status, notify] = useState('')
  function toggle() {
    document.documentElement.dataset.theme = dark ? 'light' : 'dark'
    theme(!dark)
  }
  return (
    <main className="demo-controls">
      <header>
        <div>
          <small>Nagi · Desenvolvimento</small>
          <h1>Componentes</h1>
        </div>
        <button className="secondary" onClick={toggle}>
          {dark ? <Sun /> : <Moon />}Tema {dark ? 'claro' : 'escuro'}
        </button>
      </header>
      <div className="demo-examples">
        <section>
          <h2>Seleção</h2>
          <p>Biblioteca e Ajustes. Use as setas para percorrer a lista e Esc para voltar.</p>
          <Segments label="Formato" options={options} value={area} onChange={choose} />
          <Picker items={sources} label="Fonte de consulta" value={selected} onChoose={select} />
          <div aria-live="polite">
            {options.find((o) => o.value === area)?.label} · {sources[selected].label}
          </div>
        </section>
        <section>
          <h2>Leitura</h2>
          <p>Ajustes e leitor. Experimente os limites da escala com Home e End.</p>
          <div className="demo-jp" lang="ja" style={{ fontSize: size }}>
            <ruby>
              桜<rt>さくら</rt>
            </ruby>
            の花が咲き始めた。
          </div>
          <Scale label="Tamanho do texto" unit=" px" min={14} max={40} value={size} change={setSize} />
        </section>
        <section>
          <h2>Comandos e confirmação</h2>
          <p>
            Menu de ações, botão desativado, diálogo e aviso de conclusão. Os dados são descartados ao
            sair.
          </p>
          <div className="line wrap">
            <button className="primary" onClick={() => setOpened(true)}>
              Conferir seleção
            </button>
            <button className="secondary" disabled>
              Processando
            </button>
            <Picker
              menu
              label="Ações de teste"
              items={[
                { value: 'reset', label: 'Restaurar tamanho' },
                { value: 'dialog', label: 'Conferir seleção' },
              ]}
              onChoose={(value) => (value === 'reset' ? setSize(24) : setOpened(true))}
            />
          </div>
          <output role="status">{status}</output>
          {opened && (
            <Modal title="Conferir seleção" close={() => setOpened(false)}>
              <p>
                {sources[selected].label} · {size} px
              </p>
              <div className="line">
                <button className="secondary" onClick={() => setOpened(false)}>
                  Cancelar
                </button>
                <button
                  className="primary"
                  onClick={() => {
                    notify('Seleção conferida')
                    setOpened(false)
                  }}
                >
                  <Check />
                  Concluir
                </button>
              </div>
            </Modal>
          )}
        </section>
        <section>
          <h2>Estados do Início</h2>
          <p>Conferir a retomada, o foco e o comportamento das capas no fluxo de demonstração.</p>
          <a href="./">Abrir a prévia local</a>
          <p>Ctrl + Shift + B alterna a lateral. Alt + ← volta à seleção anterior.</p>
        </section>
      </div>
    </main>
  )
}
createRoot(document.getElementById('root')!).render(
  <Provider>
    <MotionConfig reducedMotion="user">
      <Gallery />
    </MotionConfig>
  </Provider>,
)

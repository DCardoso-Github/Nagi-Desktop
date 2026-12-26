import { useState } from 'react'
import { Archive, ArrowDownToLine, ChevronRight, Search } from 'lucide-react'
import { ExchangeButton } from './Exchange'
import { Modal, type Services } from './ui'
import { Anki } from './Anki'
import { PackShelf, WebCards } from './Packs'

export function CardSources({
  api,
  close,
  navigate,
}: {
  api: Services
  close: () => void
  navigate?: (id: string) => void
}) {
  const [section, select] = useState('')
  const back = () => select('')
  const open = (id: string) => {
    if (!navigate) return select(id)
    close()
    navigate(id)
  }
  return (
    <Modal wide={!!section} title={section ? 'Adicionar cartões' : 'Gerenciar cartões'} close={close}>
      {section && (
        <button className="textbtn" onClick={back}>
          Voltar às fontes
        </button>
      )}
      {section === 'anki' ? (
        <Anki api={api} view={back} />
      ) : section === 'packs' ? (
        <PackShelf api={api} view={select} />
      ) : section === 'web' ? (
        <WebCards api={api} />
      ) : (
        <div className="deck-sources">
          {(
            [
              [
                'anki',
                ArrowDownToLine,
                'Importar do Anki',
                'Abra um arquivo .apkg e confira os campos e as mídias.',
              ],
              ['packs', Archive, 'Baralhos prontos', 'Escolha um conjunto de vocabulário ou gramática.'],
              ['web', Search, 'Buscar cartões', 'Encontre cartões para complementar o baralho.'],
            ] as const
          ).map(([id, Icon, title, description]) => (
            <button key={id} aria-label={title} onClick={() => open(id)}>
              <Icon />
              <span>
                <b>{title}</b>
                <small>{description}</small>
              </span>
              <ChevronRight />
            </button>
          ))}
          <ExchangeButton api={api} />
        </div>
      )}
    </Modal>
  )
}

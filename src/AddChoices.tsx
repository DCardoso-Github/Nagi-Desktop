import {
  ArrowUpRight,
  AudioLines,
  BookOpen,
  Captions,
  ChevronRight,
  Clapperboard,
  Files,
  FolderInput,
  Headphones,
  ListChecks,
  PenLine,
  ScanText,
} from 'lucide-react'

type Props = {
  pick: (extensions?: string[]) => void
  voices: string[]
  tools: (section: string) => void
  manual: () => void
  batch: () => void
  busy: boolean
}

export function AddChoices({ pick, voices, tools, manual, batch, busy }: Props) {
  const types = [
    ['Vídeo', Clapperboard, 'Anime e filmes', ['mp4', 'mkv', 'webm']],
    [
      'Leitura',
      BookOpen,
      'Livros e mangás',
      ['txt', 'epub', 'pdf', 'cbz', 'zip', 'jpg', 'jpeg', 'webp', 'png'],
    ],
    ['Escuta', Headphones, 'Áudio e capítulos', voices],
  ] as const
  const links = [
    ['mangas', ScanText, 'Volumes e OCR'],
    ['audio', AudioLines, 'Livros e áudio'],
    ['fila', ListChecks, 'Fila e pastas'],
    ['online', Captions, 'Fontes externas'],
  ] as const
  return (
    <fieldset className="add-choices" disabled={busy}>
      <div className="add-entry">
        <button onClick={() => pick()} aria-label="Selecionar arquivos">
          <Files />
          <span>
            <b>Selecionar arquivos</b>
            <small>O Nagi identifica o tipo de mídia.</small>
          </span>
          <ChevronRight />
        </button>
        <button className="batch-entry" onClick={batch} aria-label="Importar em lote">
          <FolderInput />
          <span>
            <b>Importar em lote</b>
            <small>Organize pastas, séries e volumes.</small>
          </span>
          <ChevronRight />
        </button>
      </div>
      <section>
        <h3>Abrir por formato</h3>
        <div className="add-types">
          {types.map(([name, Icon, description, formats]) => (
            <button
              key={name}
              onClick={() => pick([...formats])}
              aria-label={name}
              title={formats.join(' · ').toUpperCase()}
            >
              <Icon />
              <span>
                <b>{name}</b>
                <small>{description}</small>
              </span>
            </button>
          ))}
        </div>
      </section>
      <section>
        <h3>Ferramentas</h3>
        <div className="add-tools">
          {links.map(([id, Icon, label]) => (
            <button key={id} onClick={() => tools(id)}>
              <Icon />
              {label}
              <ArrowUpRight />
            </button>
          ))}
        </div>
      </section>
      <div className="add-manual">
        <span>Obra sem arquivo local?</span>
        <button className="textbtn" onClick={manual}>
          <PenLine />
          Registro manual
        </button>
      </div>
    </fieldset>
  )
}

import { useEffect, useState } from 'react'
import { Keyboard, PanelLeftClose, PanelLeftOpen, Trash2, type LucideIcon } from 'lucide-react'
import { Tip } from '../Window'
import type { Data } from '../core'
import { usePreference } from '../preferences'

export function useNavigationSize(db: Data) {
  const [small, setSmall] = useState(() => window.matchMedia('(max-width: 1140px)').matches)
  useEffect(() => {
    const media = window.matchMedia('(max-width: 1140px)')
    function changed() { setSmall(media.matches) }
    media.addEventListener('change', changed)
    return () => media.removeEventListener('change', changed)
  }, [])
  // A small second monitor should not replace the user's normal desktop preference.
  return usePreference(db, small ? 'sidebar-small' : 'sidebar-desktop', true)
}

export function NavigationToggle({ compact, toggle }: { compact: boolean; toggle: () => void }) {
  const label = compact ? 'Expandir menu' : 'Recolher menu'
  const Icon = compact ? PanelLeftOpen : PanelLeftClose
  return <Tip title={label}>
    <button aria-expanded={!compact} aria-label={label} aria-controls="primary-menu"
      className="chrome n-menu-toggle" onClick={toggle}><Icon/></button>
  </Tip>
}

type Destination = { name: string; label: string; icon: LucideIcon; shortcut: string; select: () => void }
type Props = {
  items: Destination[]
  active: string
  compact: boolean
  bin: () => void
  help: () => void
}

export function Navigation({items, active, compact, bin, help}: Props) {
  function link({name, label, icon: Icon, shortcut, select}: Destination) {
    const button = <Tip key={name} title={label + ' · ' + shortcut}>
      <button className="n-destination" aria-label={'Ir para ' + label}
        aria-current={name === active ? 'page' : undefined} onClick={select}>
        <Icon aria-hidden/><span>{label}</span>
      </button>
    </Tip>
    return button
  }
  return <nav id="primary-menu" aria-label="Menu principal" className="n-navigation" data-compact={compact}>
    <div className="n-nav-section" role="group" aria-label="Coleção">
      <strong aria-hidden>Coleção</strong>
      {items.filter(x => ['Início','Biblioteca','Imersão','Descobrir'].includes(x.name)).map(link)}
    </div>
    <div className="n-nav-section" role="group" aria-label="Estudo">
      <strong aria-hidden>Estudo</strong>
      {items.filter(x => ['Revisão','Treinar','Cartões','Progresso'].includes(x.name)).map(link)}
    </div>
    <div className="n-nav-section" role="group" aria-label="Recursos">
      <strong aria-hidden>Recursos</strong>
      {items.filter(x => x.name === 'Dicionários' || x.name === 'Ferramentas').map(link)}
    </div>
    <div className="n-nav-section n-nav-system">
      <Tip title="Lixeira"><button className="n-destination" aria-label="Abrir lixeira" onClick={bin}>
        <Trash2 aria-hidden/><span>Lixeira</span>
      </button></Tip>
      {items.filter(x => x.name === 'Configurações').map(link)}
      <Tip title="Atalhos de teclado · ?"><button className="n-destination" aria-label="Consultar atalhos de teclado" onClick={help}>
        <Keyboard aria-hidden/><span>Atalhos de teclado</span>
      </button></Tip>
    </div>
  </nav>
}

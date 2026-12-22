// Vite-only entry. Never included by index.html or the packaged desktop app.
import { mockConvertFileSrc, mockIPC, mockWindows } from '@tauri-apps/api/mocks'
import { isTauri } from '@tauri-apps/api/core'
import { initial, demo, type Data } from '../src/core'

if (!import.meta.env.DEV || isTauri()) throw Error('Prévia exclusiva do servidor de desenvolvimento.')

const db: Data = {
  ...initial,
  works: [{ ...demo, title: '夏の手紙', changed: Date.now(), progress: 'Trecho 3', position: 3 }],
  sessions: [{ id: 'local', work: demo.id, stamp: Date.now(), seconds: 90, note: '', manual: 1 }],
  settings: [{ key: 'showcase', value: '1' }],
}

mockWindows('main')
mockConvertFileSrc('windows')
mockIPC((cmd, args) => {
  if (cmd === 'plugin:dialog|open') return null
  const { action, payload } = args as { action?: string; payload?: Record<string, unknown> } ?? {}
  if (action === 'snapshot') return structuredClone(db)
  if (action === 'setting' && typeof payload?.key === 'string' && typeof payload.value === 'string') {
    db.settings = db.settings.filter(s => s.key !== payload.key)
    db.settings.push({ key: payload.key, value: payload.value })
    return true
  }
  if (action === 'aiInstalled') return false
  if (action === 'library') {
    switch (payload?.op) {
      case 'status': return { folders: [], jobs: [], proposals: [], problems: [] }
      case 'listImports': return { root: '', list: [] }
      case 'reset': return 0
      case 'scan': return false
      case 'next': return null
    }
  }
  throw Error('Esta ação precisa da versão desktop da Nagi.')
}, { shouldMockEvents: true })

if (!localStorage.getItem('nagi.demo.theme')) localStorage.setItem('nagi.demo.theme', 'light')
await import('../src/main')

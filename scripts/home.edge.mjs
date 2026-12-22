// Local visual regression harness. No installed profile, network services or personal media.
import { chromium, expect } from '@playwright/test'
import { createServer } from 'vite'
import { mkdirSync } from 'node:fs'
import { checkLibrary, prepareLibrary } from './hybrid.edge.mjs'
const phase = process.argv[2] === 'baseline' ? 'baseline' : 'home'
const out = '.test-output/' + phase
mkdirSync(out, { recursive: true })
const vite = await createServer({
  server: { host: '127.0.0.1', port: 0, open: false },
  logLevel: 'error',
})
let browser
try {
  await vite.listen()
  browser = await chromium.launch({ channel: 'msedge', headless: true })
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    reducedMotion: 'reduce',
    timezoneId: 'America/Sao_Paulo',
  })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(30000)
  page.setDefaultNavigationTimeout(90000)
  await page.clock.setFixedTime(new Date('2026-12-22T13:00:00-03:00'))
  const setup = (prepare) => {
    const today = Date.now(),
      day = 86400000
    const scenario = location.search.slice(1)
    const works = [
      ['桜の駅', 'Mangá', 1, 'Página 42', 3],
      ['蛍の剣', 'Anime', 0, '12:16', 7],
      ['雨の日の本屋', 'Novel', 4, 'Capítulo 4', 2],
      ['空のラジオ', 'Escuta', 6, '08:25', 1],
      ['最後の矢', 'Mangá', 5, '', 1],
      ['屋上の旋律', 'Filme', 3, ''],
      ['海の向こう', 'Escuta', 7, ''],
      ['東京零時', 'Série', 2, ''],
      ['狐の約束', 'Anime', 8, ''],
    ].map(([title, kind, index, progress, part], i) => ({
      id: 'sample-' + index,
      title,
      kind,
      part,
      progress,
      cover: '',
      subtitle: '',
      path: 'D:/Exemplos/' + title + '.test',
      fileOnline: scenario === 'missing' && !i ? 0 : 1,
      changed: today - i * day,
      added: today - i * day,
      position: i === 0 ? 42 : 3,
      status: i < 4 ? 'Em andamento' : 'Planejada',
    }))
    const sessions = [18, 34, 22, 45, 31, 16, 28].map((minutes, i) => ({
      id: 's' + i,
      work: works[i % 4].id,
      manual: 0,
      stamp: today - i * day,
      seconds: minutes * 60,
      note: '',
    }))
    const cards = Array.from({ length: 12 }, (_, i) => ({
      id: 'c' + i,
      reps: 3,
      due: 1,
      deck: 'Estudo',
      term: '空',
      reading: 'そら',
      kind: 'term',
    }))
    const db = {
      settings: [{ key: 'showcase', value: '1' }],
      cards,
      examples: [],
      reviews: [],
      packages: [],
      levels: [],
      sources: [],
      sessions,
      works,
    }
    if (scenario === 'empty') Object.assign(db, { works: [], sessions: [], cards: [] })
    localStorage.setItem('nagi.demo.theme', scenario.endsWith('dark') ? 'dark' : 'light')
    if (scenario.startsWith('library')) prepare(db, works, today, day)
    window.calls = []
    window.__TAURI_INTERNALS__ = {
      convertFileSrc: (s) => s,
      transformCallback: () => 1,
      invoke: async (cmd, args = {}) => {
        const { action, payload: p } = args
        window.calls.push([cmd, action, p])
        if (action === 'snapshot') return structuredClone(db)
        if (action === 'library' && p.op === 'linkTitles') {
          if (db.libraryRevision === 3) db.libraryRevision++
          if (db.libraryRevision !== p.revision) return {conflict:true,revision:db.libraryRevision}
          return {revision:++db.libraryRevision}
        }
        if (action === 'homeSummary' && scenario === 'old-bridge') throw new Error('Unknown action')
        if (action === 'homeSummary')
          return structuredClone({
            libraryRevision: db.libraryRevision,
            works: db.works,
            settings: db.settings,
            sessions: db.sessions,
            due: db.cards.length,
            fresh: 0,
            answers: [],
            drafts: scenario === 'draft' ? 1 : 0,
          })
        if (action === 'library' && p.op === 'status')
          return { folders: [], jobs: [], proposals: [], problems: [] }
        if (action === 'library' && p.op === 'listImports') return { root: '', list: [] }
        return null
      },
    }
  }
  await page.addInitScript({ content: '('+setup.toString()+')('+prepareLibrary.toString()+')' })
  const btn = (name) => page.getByRole('button', { name, exact: true })
  const visit = async (scene = '') => {
    await page.goto(vite.resolvedUrls.local[0] + '?' + scene)
    await page.locator('.study-home').waitFor()
    await page.evaluate(() => document.fonts.ready)
  }
  const shoot = async (name) => {
    await page.evaluate(async () => {
      const art = document.querySelector('.sample-art')
      if (!art) return
      const img = new Image()
      img.src = getComputedStyle(art).backgroundImage.slice(5, -2)
      await img.decode()
    })
    await page.evaluate(
      () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
    )
    await page.screenshot({ path: out + '/' + name + '.png', animations: 'disabled' })
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  }
  await visit()
  await shoot('expandida')
  await btn('Recolher menu').click()
  await shoot('recolhida')
  await page.reload()
  await page.locator('.study-home').waitFor()
  await expect(btn('Expandir menu')).toHaveAttribute('aria-expanded', 'false')
  await btn('Expandir menu').click()
  if (phase === 'home') {
    expect(await page.evaluate(() => window.calls.some((c) => c[1] === 'snapshot'))).toBe(false)
    await page.keyboard.press('Control+Shift+B')
    await expect(btn('Expandir menu')).toBeVisible()
    await page.keyboard.press('Control+Shift+B')
    await expect(btn('Recolher menu')).toBeVisible()
    // Toggle the Tauri runtime flag only to test the dedicated window hand-off.
    await page.evaluate(() => {
      window.isTauri = true
    })
    await btn('Continuar').focus()
    await page.keyboard.press('Enter')
    await page.evaluate(() => {
      window.isTauri = false
    })
    await expect
      .poll(() => page.evaluate(() => window.calls.find((c) => c[1] === 'readerWindow')?.[2]?.id))
      .toBe('sample-1')
    await btn('Ver obra').focus()
    await page.keyboard.press('Enter')
    await expect(page.locator('main[data-space="Biblioteca"]')).toBeVisible()
    expect(await page.evaluate(() => window.calls.filter((c) => c[1] === 'snapshot').length)).toBe(1)
    await page.keyboard.press('Alt+ArrowLeft')
    await expect(btn('Ver obra')).toBeFocused()
    await expect(btn('Ir para um ajuste')).toHaveCount(0)
    await visit('dark')
    await shoot('escura')
    await visit('draft')
    await expect(page.getByText('Uma importação pendente')).toBeVisible()
    await visit('old-bridge')
    await expect(btn('Continuar')).toBeVisible()
    expect(await page.evaluate(() => window.calls.filter((c) => c[1] === 'snapshot').length)).toBe(1)
    await visit('missing')
    await btn('Reconectar arquivo').click()
    expect(await page.evaluate(() => window.calls.some((c) => c[0] === 'plugin:dialog|open'))).toBe(true)
    await expect(btn('Reconectar arquivo')).toBeFocused()
    await page.setViewportSize({ width: 860, height: 630 })
    await visit()
    await shoot('estreita')
    await btn('Expandir menu').click()
    await shoot('estreita-expandida')
    await page.emulateMedia({ forcedColors: 'active' })
    await expect(btn('Continuar')).toBeVisible()
    await page.emulateMedia({ forcedColors: 'none' })
    await page.setViewportSize({ width: 1440, height: 900 })
  }
  await visit('empty')
  await shoot('vazia')
  await expect(btn('Adicionar obra')).toHaveCount(1)
  if (phase === 'home') {
    await page.goto(vite.resolvedUrls.local[0] + 'dev/components.html')
    const picker = page.getByRole('combobox', { name: 'Fonte de consulta' })
    await picker.press('ArrowDown')
    await page.keyboard.press('End')
    await page.keyboard.press('Enter')
    await expect(picker).toContainText('Dicionário de expressões')
    await btn('Aumentar Tamanho do texto').click()
    await btn('Conferir seleção').press('Enter')
    await expect(page.getByRole('dialog')).toContainText('25 px')
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(btn('Conferir seleção')).toBeFocused()
    await shoot('catalogo')
    await checkLibrary(page,visit,shoot)
  }
  expect(errors).toEqual([])
  console.log('Visual OK', out)
} finally {
  await browser?.close()
  await vite.close()
}

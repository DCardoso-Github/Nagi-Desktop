import { expect } from '@playwright/test'
import { mkdir } from 'node:fs/promises'

function setup(recovery) {
  localStorage.setItem('theme', recovery ? 'dark' : 'light')
  const path = (n) => 'D:/Mangás/メダリスト/メダリスト 第' + String.fromCharCode(0xff10 + n) + '巻.cbz'
  const anime = 'D:/Anime/Medalist S01E01.mkv',
    epub = 'D:/Livros/Leitura 01.epub'
  const files = [5, 4, 3, 2, 1].map(path)
  files.push(
    'D:/Cópias/メダリスト 第３巻 - cópia.cbz',
    anime,
    'D:/Mangás/薬屋のひとりごと 第１巻.cbz',
    epub,
  )
  const db = {
    settings: [
      { key: 'identifyOnline', value: 'no' },
    ],
    cards: [],
    examples: [],
    reviews: [],
    packages: [],
    levels: [],
    sources: [],
    sessions: [],
    works: [],
  }
  const inspect = (p) => ({
    digest: p.includes('cópia') ? path(3) : p,
    duplicate: '',
    kind: p === epub ? 'Novel' : p === anime ? 'Vídeo' : 'Mangá',
    bytes: p === anime ? 438000000 : 86000000,
    evidence:
      p === epub
        ? { pages: 83, uncertain: true, reason: 'Pouco texto ou páginas ilustradas. Escolha o leitor.' }
        : null,
  })
  let draft
  if (recovery) {
    const rows = [1, 2, 3, 4, 5, 6].map((n) => {
      const origin = n === 6 ? epub : path(n)
      const inspection = inspect(origin)
      const plan = {
        number: n === 6 ? 1 : n,
        title: n === 6 ? 'Leitura' : 'メダリスト',
        axis: 'volume',
        season: null,
      }
      return {
        title: plan.title,
        path: origin,
        plan,
        inspection,
        kind: inspection.kind,
        checked: true,
        state: 'ready',
      }
    })
    draft = { batch: 'test', rows, external: false, saved: Date.now() }
    for (const r of rows.slice(0, 3))
      db.works.push({
        ...r,
        id: r.path,
        digest: r.path,
        batch: 'test',
        trashed: r.plan.number === 2 ? 1 : 0,
        title: 'メダリスト 第' + r.plan.number + '巻',
        partPlan: JSON.stringify(r.plan),
        status: 'Em andamento',
        changed: 1,
        position: 0,
        progress: '',
      })
  }
  const committed = (id) =>
    db.works.filter((w) => w.batch === id).map((w) => ({ ...w, work: w.id, plan: w.partPlan }))
  window.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } },
    convertFileSrc: (s) => s,
    transformCallback: () => 1,
    invoke: async (cmd, args = {}) => {
      if (cmd === 'plugin:dialog|open') return files
      const { action, payload: p } = args
      if (action === 'snapshot')
        return structuredClone({ ...db, works: db.works.filter((w) => !w.trashed) })
      if (action === 'library') {
        if (p.op === 'listImports')
          return {
            root: 'D:/Nagi/Biblioteca',
            list: draft
              ? [
                  {
                    batch: draft.batch,
                    total: draft.rows.length,
                    saved: draft.saved,
                    title: 'メダリスト',
                  },
                ]
              : [],
          }
        if (p.op === 'inspectImport')
          return {
            ...inspect(p.path),
            ...(recovery && p.path === path(4) ? { digest: 'replacement' } : {}),
          }
        if (p.op === 'importPreview')
          return p.path !== epub ? {} : { text: '小さな駅の向こうに、桜の木が一本だけ立っていた。' }
        if (p.op === 'resumeImport') return structuredClone({ ...draft, confirmed: committed(p.batch) })
        if (p.op === 'saveImport') {
          draft = structuredClone({ ...p, saved: Date.now() })
          return draft.saved
        }
        if (p.op === 'dismissImport') draft = undefined
        if (p.op === 'batchItems') return structuredClone(committed(p.batch))
        if (p.op === 'status')
          return {
            folders: [],
            proposals: [],
            problems: [],
            paused: false,
            jobs: db.works
              .filter((w) => !w.trashed)
              .sort((a, b) => Number(b.path === path(1)) - Number(a.path === path(1)))
              .map((w, n) => ({
                work: w.id,
                title: w.title,
                kind: w.kind,
                revision: 1,
                online: 1,
                state: n === 0 ? 'running' : 'queued',
                report: '',
                total: n === 0 ? 180 : 0,
                done: n === 0 ? 12 : 0,
                detail: n === 0 ? 'OCR em lote · CPU' : '',
              })),
          }
      }
      if (action === 'addWork') {
        if (!draft || draft.saved !== p.checkpoint || db.works.some((w) => w.digest === p.digest))
          throw Error('Confirmação incorreta')
        db.works.push({
          ...p,
          id: p.digest,
          importBatch: p.batch,
          partPlan: JSON.stringify(p.plan),
          status: 'Em andamento',
          changed: 1,
          position: 0,
          progress: '',
          trashed: 0,
        })
        return p.digest
      }
      return null
    },
  }
}
export async function exerciseImport(browser, url) {
  const folder = '.test-output/intake'
  await mkdir(folder, { recursive: true })
  for (const recovery of [false, true]) {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
      reducedMotion: 'reduce',
    })
    page.setDefaultTimeout(7500)
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.addInitScript(setup, recovery)
    await page.goto(url, { timeout: 60000 })
    const btn = (name) => page.getByRole('button', { name, exact: true })
    const shot = async (name) => {
      await page.evaluate(() => document.fonts.ready)
      await page.screenshot({ path: folder + '/' + name + '.png', animations: 'disabled' })
      expect(await page.locator('.intake').evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(
        true,
      )
    }
    await page.locator('.ng-brand').click()
    await page.locator('.ng-hub [data-dest=library]').click()
    await btn('Filtros e ordenação').click()
    await btn('Importar em lote').click()
    if (!recovery) {
      await btn('Adicionar arquivos').click()
      await btn('Importar 7').waitFor()
      await expect(btn('1 cópia')).toBeVisible()
      await expect(btn('1 rascunho')).toBeVisible()
      await expect(btn('7 prontos')).toBeVisible()
      await page.locator('.int-row').filter({ hasText: '第２巻' }).click()
      await expect(page.locator('.int-row').filter({ hasText: '- cópia.cbz' })).toContainText(
        'Mesmo conteúdo de メダリスト 第３巻.cbz',
      )
      await shot('lote')
      await page.setViewportSize({ width: 920, height: 720 })
      await shot('estreita')
      await page.setViewportSize({ width: 1440, height: 900 })
      await btn('Importar 7').click()
      await expect(page.locator('.int-summary')).toContainText('7 itens ativos')
      await btn('1 rascunho').click()
      await page.locator('.int-preview [lang=ja]').waitFor()
      await shot('leitor')
      await page.locator('.int-reader').getByText('Novel').click()
      await btn('Importar 1').click()
      await expect(page.locator('.int-summary')).toContainText('8 itens ativos')
      await btn('8 importados').click()
      await page.locator('.int-row').filter({ hasText: '薬屋' }).click()
      await btn('Processar OCR').click()
      await expect(page.locator('.studio-row.marked')).toHaveCount(1)
      await expect(page.locator('.studio-row.marked')).toContainText('薬屋')
      await page.locator('.studio').getByRole('button', { name: 'Fila', exact: true }).click()
      await expect(page.locator('.queue-item')).toHaveCount(8)
      await page
        .locator('.queue-item')
        .first()
        .getByRole('button', { name: /Detalhes do processamento/ })
        .click()
      await expect(page.locator('.queue-receipt')).toContainText('12 de 180 páginas')
      await page.screenshot({ path: folder + '/fila.png', animations: 'disabled' })
    } else {
      await btn('Retomar lote').click()
      await expect(page.locator('.int-summary')).toContainText(
        '2 itens ativos neste lote · 1 na Lixeira',
      )
      await page.locator('.int-row').filter({ hasText: '第４巻' }).click()
      await btn('Confirmar novo conteúdo').waitFor()
      await shot('retomada')
      await btn('Importar 1').click()
      await expect(page.locator('.int-summary')).toContainText('3 itens ativos')
      await btn('Desfazer lote').click()
      await expect(page.locator('.arrange-line')).toHaveCount(3)
      await shot('desfazer')
    }
    expect(errors).toEqual([])
    await page.close()
  }
}

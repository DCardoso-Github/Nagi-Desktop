import { chromium } from '@playwright/test'
import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import { mkdir, readFile } from 'node:fs/promises'
const browser = await chromium.launch({ channel: 'msedge', headless: true })
await mkdir('.test-output', { recursive: true })
const page = await browser.newPage({ viewport: { width: 1320, height: 848 } })
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
page.setDefaultTimeout(15000)
const fixture = process.env.NAGI_FIXTURE
  ? JSON.parse(await readFile(process.env.NAGI_FIXTURE, 'utf8'))
  : null
if (fixture) {
  fixture.audio = {}
  for (const path of [
    ...fixture.cards.map((c) => c.word_audio),
    ...fixture.examples.map((e) => e.voice),
  ].filter(Boolean)) {
    const ext = path.split('.').pop()
    fixture.audio[path] =
      'data:audio/' +
      (ext === 'mp3' ? 'mpeg' : ext) +
      ';base64,' +
      (await readFile(path)).toString('base64')
  }
}
await page.addInitScript((fixture) => {
  window.plays = []
  const OrigAudio = window.Audio
  window.Audio = class extends OrigAudio {
    constructor(...args) {
      super(...args)
      for (const evt of ['playing', 'ended', 'error'])
        this.addEventListener(evt, () =>
          window.plays.push([
            evt,
            Object.keys(fixture?.audio || {}).find((k) => fixture.audio[k] === this.src),
          ]),
        )
    }
  }
  const db = {
    sources: [],
    works: [
      {
        id: 'sandbox',
        kind: 'Novel',
        title: 'Teste de leitura',
        path: 'local.epub',
        status: 'Em andamento',
        position: 0,
        changed: 1,
      },
    ],
    cards: fixture?.cards ?? [],
    examples: fixture?.examples ?? [],
    sessions: [],
    packages: [],
    reviews: [],
    levels: [],
    settings: [],
  }
  const setting = (key, value) => {
    db.settings = db.settings.filter((s) => s.key !== key)
    db.settings.push({ key, value })
  }
  localStorage.setItem(
    'nagi.15.personal.pins',
    JSON.stringify([
      { tab: 'Aprender', label: 'Consulta antiga', seed: 'hiragana' },
      { tab: 'Estudo', label: 'Praticar', seed: '' },
      { tab: 'Testes', label: 'Provas anteriores', seed: 'Provas anteriores' },
      { tab: 'JLPT', label: 'Antigo JLPT', seed: '' },
      { tab: 'Biblioteca', label: 'Vídeos', seed: 'tipo:Vídeos' },
    ]),
  )
  const bin = new Map()
  window.db = db
  window.actions = []
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => {} }
  window.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } },
    transformCallback: () => 1,
    unregisterCallback: () => {},
    invoke: async (_, args = {}) => {
      const { action, payload: p } = args
      if (action === 'bookmark') {
        db.sources = [{ id: 'web', kind: 'Estudo', title: p.title }]
        setting('learn:web:1', JSON.stringify({ ...p, work: 'web', id: '1' }))
        return { work: 'web', added: 1 }
      }
      if (action === 'jlpt') return { grammar: [], words: [] }
      if (action === 'frequencies')
        return [
          {
            dict: 'Teste',
            kind: 'pitch',
            info: JSON.stringify({ reading: 'つよい', pitches: [{ position: 2 }] }),
          },
        ]
      if (action === 'lookup')
        return [
          {
            term: '強い',
            reading: 'つよい',
            kind: 'term',
            definition: 'つよ・い【強い】\n① 力がある。「風が強い」\n② 丈夫だ。',
            source: 'Teste',
            ref: '1',
          },
        ]
      if (action === 'trash') {
        if (p.restore) {
          db.works = db.trash
          db.trash = []
        } else {
          db.trash = db.works
          db.works = []
        }
        return true
      }
      if (action === 'recycleList') return [
        ...(db.trash || []).map(w=>({kind:'work',name:w.title,id:w.id,stamp:1,amount:1})),
        ...Array.from(bin.values(), x=>x.item),
      ]
      if(action==='recycleItems' && p.op==='restore'){
        for(const item of p.items){
          if(item.kind==='work'){
            db.works.push(...db.trash.filter(w=>w.id===item.id))
            db.trash=db.trash.filter(w=>w.id!==item.id)
          }else bin.delete(item.id)
        }
        return true
      }
      if (action === 'cardTrashList') return Array.from(bin.values(), (x) => x.item)
      if (action === 'cardTrash') {
        if (p.op === 'restore') {
          for (const { id } of p.ids) bin.delete(id)
        } else if (p.op === 'cards') {
          for (const id of p.ids) {
            const c = db.cards.find((c) => c.id === id)
            bin.set(id, {
              item: { id, kind: 'card', name: c.term, deck: c.deck, stamp: Date.now() },
              ids: [id],
            })
          }
        } else if (p.op === 'deck') {
          const ids = db.cards
            .filter((c) => c.deck === p.deck || c.deck.startsWith(p.deck + '::'))
            .map((c) => c.id)
          if (p.count !== ids.length) throw Error('Quantidade de cartões incorreta')
          bin.set('deck', {
            item: { id: 'deck', kind: 'deck', name: p.deck, amount: p.count, stamp: Date.now() },
            ids,
          })
        }
        return true
      }
      if (action === 'homeSummary') return structuredClone({ ...db, due: db.cards.length, fresh: 0, answers: [] })
      if (action === 'snapshot') {
        const hidden = new Set(Array.from(bin.values()).flatMap((x) => x.ids))
        return structuredClone({
          ...db,
          cards: db.cards.filter((c) => !hidden.has(c.id)),
          examples: db.examples.filter((ex) => !hidden.has(ex.card)),
        })
      }
      if (action === 'setting') setting(p.key, p.value)
      window.actions.push(action)
      if (action === 'preview')
        return [
          { grade: 1, delay: 60 },
          { grade: 3, delay: 1000 },
        ]
      if (action === 'anki' && p.op === 'detail')
        return { notes: fixture.notes.filter((n) => n.card === p.card), media: [] }
      if (action === 'capture') {
        db.examples.push({ ...p, id: 'marker-ex' })
        return { card: p.card, example: 'marker-ex' }
      }
      if (action === 'installPack') {
        const c = p.items[0]
        db.cards.push({ ...c, id: 'c', usage: c.ref.slice(5), created: 1, reps: 0, due: 0, mastery: '' })
        db.examples.push({ ...c, work: 's', card: 'c', id: 'ex' })
      }
      if (action === 'library') return { folders: [], jobs: [], proposals: [], problems: [] }
      return []
    },
    convertFileSrc: (s) => fixture?.audio?.[s] || s,
  }
}, fixture)
const shot = async (name) => {
  await page.waitForTimeout(320)
  if (process.env.NAGI_LIGHT) name += '-light'
  assert(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    name + ' tem rolagem horizontal',
  )
  return page.screenshot({ path: '.test-output/' + name + '.png' })
}
const hub = async key=>{
  await page.locator('.ng-brand').click()
  if(['dict','train','cards','review','progress'].includes(key))await page.locator('.ng-hub [data-dest=study]').click()
  await page.locator('.ng-hub [data-dest="'+key+'"]').click()
}
const click = (name) => page.getByRole('button', { name, exact: true }).first().click()
try {
  if(!process.env.NAGI_URL) await page.route('https://nagi.invalid/**', async route => {
    const name = new URL(route.request().url()).pathname.slice(1) || 'index.html'
    if (!/^(?:assets\/[-.A-Za-z0-9_]+|index\.html)$/.test(name)) return route.abort()
    return route.fulfill({ path: 'dist/' + name })
  })
  await page.goto(process.env.NAGI_URL || 'https://nagi.invalid/')
  if (process.env.NAGI_LIGHT) await click('Tema claro')
  const noArchive = async () => {
    assert.doesNotMatch(
      (await page.locator('body').innerText()).replace(/(?:Consultar|Trechos com) “[^”]+”/g, ''),
      /Aprender|Praticar|Provas anteriores|Simulados JLPT|Consulta antiga|Antigo JLPT|Consultar gramática|Consultar lição/,
    )
  }
  await page.locator('.ng-home').waitFor()
  await page.keyboard.press('Control+Shift+b')
  await noArchive()
  assert.equal(await page.locator('[data-dest^=pin-]').count(), 1)
  assert.equal(await page.locator('[data-dest^=pin-]').innerText(),'Vídeos')
  await page.locator('[data-dest=pins]').click()
  await page.getByRole('dialog').waitFor()
  await noArchive()
  await page.getByRole('dialog').getByRole('button', { name: 'Mangás', exact: true }).click()
  await page.keyboard.press('Escape')
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  assert.deepEqual(
    await page.evaluate(() =>
      JSON.parse(localStorage.getItem('nagi.15.personal.pins'))
        .map((p) => p.tab)
        .sort(),
    ),
    ['Aprender', 'Biblioteca', 'Biblioteca', 'Estudo', 'JLPT', 'Testes'],
  )
  await page.keyboard.press('Control+k')
  const search = page.getByPlaceholder('Buscar obras, palavras e comandos')
  await search.waitFor()
  for (const t of ['Aprender', 'Praticar', 'Provas anteriores']) {
    await search.fill(t)
    await noArchive()
  }
  await page.keyboard.press('Escape')
  await page.keyboard.press('Control+7')
  await page.locator('.v1-modes').waitFor()
  await page.keyboard.press('Control+8')
  await page.getByRole('heading', { level: 1, name: 'Descobrir' }).waitFor()
  await page.keyboard.press('Control+1')
  await page.locator('.ng-home').waitFor()
  await hub('immersion')
  await page.getByRole('heading', { level: 1, name: 'Imersão' }).waitFor()
  await page.locator('.im-tabs [aria-pressed=true]').waitFor()
  await page.locator('[data-week]').click()
  await page.getByRole('button', { name: 'Ver minutos de imersão' }).waitFor()
  await hub('library')
  await page.getByRole('heading', { level: 1, name: 'Biblioteca' }).waitFor()
  assert.equal(await page.getByRole('button', { name: 'Estúdio', exact: true }).count(), 0)
  await shot('immersao191')
  await page.locator('.hy-main').first().click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Excluir obra' }).click()
  await click('Mover para a lixeira')
  await page.locator('.hy-main').waitFor({ state: 'hidden' })
  await hub('bin')
  await click('Restaurar Teste de leitura')
  await page.keyboard.press('Escape')
  await page.locator('.hy-main').first().waitFor()
  await page.locator('.hy-main').first().click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Preparar áudio e legendas' }).click()
  await page.locator('.studio').waitFor()
  await page.keyboard.press('Escape')
  await hub('dict')
  await page.locator('input[placeholder^="Pesquisar grafia"]').fill('強い')
  await page.locator('.mainpitch .pitch').waitFor()
  assert.match(await page.locator('.mainpitch .pitch').getAttribute('title'), /Nakadaka/)
  assert.doesNotMatch(await page.locator('body').innerText(), /Ver conteúdo original|Nakadaka/)
  assert.equal((await page.locator('.proncontrol .listen').innerText()).trim(), '')
  await page.locator('input[placeholder^="Pesquisar grafia"]').focus()
  await page.keyboard.press('Shift+F10')
  await page.getByRole('menuitem', { name: 'Copiar', exact: true }).waitFor()
  await page.keyboard.press('Escape')
  await shot('dict20')
  if (fixture) {
    await hub('review')
    await page.locator('.deck-line [data-origin]').first().click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Opções do baralho' }).click()
    await shot('options20')
    await page.keyboard.press('Escape')
    await click('Gerenciar')
    await click('Explorar cartões')
    await page.locator('.ng-feature').waitFor()
    await click('Gerenciar lista')
    await page.locator('.browser-results tbody tr').first().waitFor()
    await shot('browser21')
    const firstCheck = page.locator('.browser-results tbody input[type=checkbox]').first()
    await firstCheck.check()
    await firstCheck.press('Delete')
    await page.getByRole('button', { name: 'Mover para a lixeira', exact: true }).waitFor()
    await click('Cancelar')
    await firstCheck.uncheck()
    const rowCount = await page.locator('.browser-results tbody tr').count()
    const restore = async () => {
      await click('Mover para a lixeira')
      await page.waitForFunction(
        (n) => document.querySelectorAll('.browser-results tbody tr').length < n,
        rowCount,
      )
      await page.getByRole('button', { name: 'Lixeira', exact: true }).click()
      await page.getByRole('button', { name: 'Restaurar', exact: true }).click()
      await page.waitForFunction(
        (n) => document.querySelectorAll('.browser-results tbody tr').length === n,
        rowCount,
      )
      await page.getByText('A lixeira está vazia.').waitFor()
      await page.keyboard.press('Escape')
    }
    await firstCheck.check()
    await page.getByRole('button', { name: 'Mover seleção para a lixeira' }).click()
    await restore()
    const parentDeck = fixture.cards.find((c) => c.deck.includes('::'))?.deck.split('::')[0]
    if (parentDeck) {
      await page
        .locator('.browser-side')
        .getByRole('button', { name: parentDeck, exact: true })
        .click({ button: 'right' })
      await page.getByRole('menuitem', { name: 'Excluir baralho' }).click()
      await restore()
    }
    assert.equal(await page.locator('main .heading,main .subtabs').count(), 0)
    await page.locator('.browser-results tbody tr').first().click({ button: 'right' })
    await page.getByRole('menuitem', { name: /Excluir cart/ }).click()
    await page.getByRole('button', { name: 'Mover para a lixeira' }).waitFor()
    await click('Cancelar')
    await page.locator('.browser-results tbody tr').first().click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Zerar aprendizado' }).click()
    await page.getByRole('button', { name: 'Zerar aprendizado' }).waitFor()
    await click('Cancelar')
    await page.getByLabel('Buscar cartão', { exact: true }).fill('type:grammar')
    await page.waitForFunction(() => document.querySelectorAll('.browser-results tbody tr').length === 1)
    await page.locator('.browser-scroll td').nth(1).click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Pré-visualizar' }).click()
    await page.locator('.modal .grammar-info').waitFor()
    await page.keyboard.press('Escape')
  }
  await hub('review')
  await click('Gerenciar')
  await click('Importar e exportar')
  await click('Baralhos prontos')
  await page.locator('.deck-options-grid').waitFor()
  assert.equal(await page.locator('.deck-options-grid button.primary').count(), 2)
  assert.equal(await page.locator('.deck-options-grid button.secondary').count(), 2)
  await noArchive()
  await shot('baralhos191')
  await hub('progress')
  await page.getByRole('button',{name:'Jōyō Kanji',exact:true}).waitFor()
  await shot('progress21')
  await hub('immersion')
  await page.getByText('Caracteres lidos').waitFor()
  await page.locator('.im-level').waitFor()
  assert.equal(await page.locator('.im-tabs button').count(), 4)
  await shot('history21')
  if (fixture) {
    for (const name of ['Gramática', 'Vocabulário']) {
      await hub('review')
      const folder = page.locator('.deck-folder button').filter({ hasText: name })
      if ((await folder.count()) && (await folder.getAttribute('aria-expanded')) === 'false')
        await folder.click()
      await page
        .locator('[data-origin^="deck:Nagi · ' + name + '"]')
        .first()
        .click()
      await click('Começar revisão')
      await click('Ampliar cartão')
      await page.getByText('110%', { exact: true }).waitFor()
      await click('Diminuir cartão')
      await page.getByText('Mostrar resposta', { exact: false }).first().click()
      if (name === 'Gramática') {
        await page.locator('.construction').waitFor()
        assert.equal(await page.locator('.card-hero .listen, .card-example .listen').count(), 0)
        if (await page.locator('.card-paging').count()) {
          for (let i = 0; i < 8; i++) {
            await click('Próximo exemplo')
            assert.equal(await page.locator('.card-example').count(), 1)
          }
          await click('Exemplo anterior')
          assert.equal(await page.locator('.card-example').count(), 1)
        }
      } else {
        await page.locator('.card-hero').first().waitFor()
        await page.waitForFunction(() => window.plays.length >= 4, null, { timeout: 13000 })
        const plays = await page.evaluate(() => window.plays)
        const c = fixture.cards.find((c) => c.kind === 'term')
        const ex = fixture.examples.find((e) => e.card === c.id)
        assert.deepEqual(plays, [
          ['playing', c.word_audio],
          ['ended', c.word_audio],
          ['playing', ex.voice],
          ['ended', ex.voice],
        ])
        console.log('Áudio OK')
        await page.locator('.card-sentence mark').hover()
        await page.keyboard.press('Shift')
        await page.locator('.review-dictionary').waitFor()
        await page.locator('.review-dictionary.minipop .lextop .statstrip .mainpitch').waitFor()
        assert.equal(await page.locator('.review-dictionary .popdef').count(), 2)
        await page.locator('.review-dictionary .popcontext mark').waitFor()
        await page.getByRole('button', { name: 'Ampliar verbete' }).click()
        await page.getByRole('button', { name: 'Ampliar verbete' }).click()
        await shot('lookup21')
        await page.keyboard.press('Escape')
        await page.locator('.review-dictionary').waitFor({ state: 'hidden' })
      }
      await noArchive()
      await shot(name === 'Gramática' ? 'grammar191' : 'vocab191')
      await click('Sair da revisão')
    }
  }
  const mine = fixture?.cards.find((c) => c.deck === 'Imersão')
  if (mine) {
    for (const interrupt of [false, true]) {
      await hub('review')
      await page.locator('[data-origin="deck:Imersão"]').click()
      await click('Começar revisão')
      await page.evaluate(() => (window.plays = []))
      await page.keyboard.press('Space')
      await page.waitForFunction(() => window.plays.length >= 1)
      if (!interrupt) {
        await page.waitForFunction(() => window.plays.length >= 4, null, { timeout: 18000 })
        const sentence = fixture.examples.find((e) => e.card === mine.id)
        assert.deepEqual(await page.evaluate(() => window.plays), [
          ['playing', mine.word_audio],
          ['ended', mine.word_audio],
          ['playing', sentence.voice],
          ['ended', sentence.voice],
        ])
      }
      await click('Sair da revisão')
      if (interrupt) {
        await page.waitForTimeout(1600)
        assert.equal((await page.evaluate(() => window.plays)).length, 1)
      }
    }
    console.log('Imersão e interrupção OK')
  }
  assert.equal(
    await page.evaluate(() => window.actions.some((a) => a === 'learn' || a === 'speech')),
    false,
  )
  assert(
    !(await page.evaluate(() =>
      window.actions.some((a) => ['practiceHistory', 'pitchBank', 'workbook'].includes(a)),
    )),
  )
  await hub('home')
  await click('Adicionar obra')
  await click('Fontes externas')
  await page.getByRole('button', {name:/^YouTube/}).click()
  await page.getByLabel('Endereço do vídeo').fill('https://youtu.be/FakeClip000')
  await page.getByLabel('Legenda própria').setInputFiles({
    name: 'clip.srt',
    mimeType: 'text/plain',
    buffer: Buffer.from('1\n00:00:03,000 --> 00:00:07,000\n窓が開いている。'),
  })
  await page.getByTitle('Salvar trecho').click()
  await page.getByRole('button', {name:/^Marcadores/}).click()
  await page.getByText('窓が開いている。').first().waitFor()
  const panel = await browser.newPage()
  panel.setDefaultTimeout(20000)
  await panel.addInitScript(() => {
    let data = { clips: [] }
    window.chrome.storage = {
      local: {
        get: async () => structuredClone(data),
        set: async (v) => {
          data = v
        },
      },
    }
    window.chrome.tabs = {
      query: async () => [{ url: 'https://www.netflix.com/watch/1', title: 'Exemplo de aula' }],
    }
  })
  await panel.goto(pathToFileURL('browser/panel.html').href)
  await panel.locator('#use').click()
  await panel.locator('#body').fill('ドアが閉まっている。')
  await panel.locator('#at').fill('12')
  await panel.locator('#add').click()
  const [download] = await Promise.all([
    panel.waitForEvent('download', { timeout: 120000 }),
    panel.locator('#out').click({ timeout: 120000 }),
  ])
  await page.getByLabel('Importar marcadores').setInputFiles(await download.path())
  await page.getByText('ドアが閉まっている。').first().waitFor()
  await panel.close()
  assert.deepEqual(errors, [])
  console.log('OK · Navegação, atalhos antigos, baralhos, imersão, progresso e marcadores.')
} catch (e) {
  console.error(e)
  await shot('error191')
  console.log(
    errors,
    await page
      .locator('body')
      .innerText()
      .then((s) => s.slice(-700)),
  )
  throw e
} finally {
  await browser.close()
}

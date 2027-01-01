// Local WebView2 integration check. Use test-review-windows.ps1 with NAGI_TEST_HOME
// pointing at an empty temporary profile. Never modify an existing collection.
import { chromium } from '@playwright/test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { readFileSync, existsSync } from 'node:fs'
import { join, resolve, relative } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'
const root = resolve(process.env.NAGI_TEST_HOME || '.')
assert.match(relative(resolve('.tools'), root), /^review-webview-[a-f0-9-]+$/)
const dbFile = join(root, 'study.sqlite')
const mode = process.argv[2]
assert.ok(!mode || ['seed','cold','warm'].includes(mode))
const file = join(root, mode ? 'webview-' + mode : 'webview', 'EBWebView', 'DevToolsActivePort')
for (let n = 0; n < 160 && (!existsSync(file) || !existsSync(dbFile)); n++) await pause(250)
const [port, socket] = readFileSync(file, 'utf8').trim().split(/\r?\n/)
assert.match(port, /^\d+$/)
assert.match(socket, /^\/devtools\/browser\//)
const browser = await chromium.connectOverCDP('ws://127.0.0.1:' + port + socket)
const context = browser.contexts()[0]
const db = new DatabaseSync(dbFile)
db.exec('pragma busy_timeout=8000')
const pages = context.pages()
const main = pages[0] || (await context.waitForEvent('page'))
const hub = async (key) => {
  await main.locator('.ng-brand').click()
  await main.locator('.ng-hub [data-dest="' + key + '"]').click()
}
async function checkReview() {
  main.setDefaultTimeout(12000)
  await main.locator('.ng-brand').waitFor()
  assert.equal(db.prepare('select count(*) as n from cards').get().n, 0)
  db.exec("INSERT INTO works(id,title,kind,path,changed) VALUES('w','海','Novel','D:/test.epub',0)")
  const create = db.prepare(
    "INSERT INTO cards(id,sense,term,reading,definition,source,created,word_audio,word_synth,deck,kind) VALUES(?,?,?,?,?,'dic',?,'',0,?,'term')",
  )
  const example = db.prepare(
    "INSERT INTO examples(id,card,work,sentence,target,offset16,pos,image,voice,synth,created) VALUES(?,?,'w',?,?,0,1,'','',0,0)",
  )
  for (const [id, w, reading, word, deck] of [
    ['a', '海', 'うみ', 'mar', 'Vocabulário'],
    ['b', '山', 'やま', 'montanha', 'Mineração'],
  ]) {
    create.run(id, id, w, reading, word, Date.now(), deck)
    example.run('e' + id, id, w + 'です', w)
  }
  await main.reload()
  await main.locator('.ng-brand').waitFor()
  const created = context.waitForEvent('page', { timeout: 15000 })
  await hub('cards')
  const cards = await created
  cards.setDefaultTimeout(12000)
  await cards.getByRole('button', { name: 'Explorar', exact: true }).click()
  await cards.getByRole('button', { name: 'Classificar em lote' }).click()
  await cards.getByLabel('Novo valor').selectOption('N2')
  await cards.getByRole('button', { name: 'Aplicar a 2 cartões' }).click()
  await cards.getByRole('button', { name: 'Desfazer lote' }).waitFor()
  assert.equal(db.prepare("select count(*) n from card_study where override_level='N2'").get().n, 2)
  await cards.getByRole('button', { name: 'Desfazer lote' }).click()
  await cards.getByRole('button', { name: 'Desfazer lote' }).waitFor({ state: 'hidden' })
  assert.equal(db.prepare("select count(*) n from card_study where override_level='N2'").get().n, 0)
  await cards.getByLabel('Baralho da revisão').selectOption('Vocabulário')
  await cards.getByRole('button', { name: 'Revisar agora · 1' }).click()
  await main.locator('.front').waitFor()
  await main.keyboard.press('Space')
  await main.locator('.grades button').last().click()
  await main.locator('.ng-finish').waitFor()
  const count = () => db.prepare('select count(*) n from reviews').get().n
  assert.equal(count(), 1)
  assert.equal(db.prepare('select card from reviews').get().card, 'a')
  await main.getByRole('button', { name: 'Desfazer', exact: true }).click()
  await main.locator('.grades button').last().waitFor()
  assert.equal(count(), 0)
  await main.locator('.grades button').last().click()
  await main.locator('.ng-finish').waitFor()
  assert.equal(count(), 1)
  assert.equal(db.prepare('select count(*) n from review_void').get().n, 1)
  assert.equal(db.prepare("select reps from cards where id='b'").get().reps, 0)
  await cards.getByRole('button', { name: 'Explorar', exact: true }).click()
  await cards.getByRole('button', { name: /Estatísticas ·/ }).click()
  const statsDeck = cards.getByLabel('Baralho das estatísticas')
  await statsDeck.selectOption('Vocabulário')
  // An external change must refresh the choices without resetting the report.
  db.exec("UPDATE cards SET deck='Mineração 2' WHERE id='b'")
  await cards.evaluate(() => window.dispatchEvent(new Event('focus')))
  await statsDeck.getByText('Mineração 2', { exact: true }).waitFor({ state: 'attached' })
  assert.equal(await statsDeck.inputValue(), 'Vocabulário')
  const analysis = cards.locator('section.ng-analysis')
  for (const [tab, heading] of [
    ['Atividade', /Mediana/],
    ['Diagnóstico', /Erros recorrentes/],
    ['Algoritmos', /Previsões registradas antes da resposta/],
  ]) {
    await analysis.locator('.ng-tabs').getByText(tab, { exact: true }).click()
    await analysis.getByText(heading).first().waitFor()
    assert.equal(await statsDeck.inputValue(), 'Vocabulário')
  }
  await cards.locator('.ng-tabs').getByText('Simulação', { exact: true }).click()
  await cards.getByRole('button', { name: 'Comparar', exact: true }).click()
  await cards
    .getByText(/20 novos\/dia/)
    .first()
    .waitFor({ timeout: 25000 })
  assert.equal(count(), 1)
  await cards.locator('.ng-tabs').getByText('Memória', { exact: true }).click()
  await cards.locator('.ng-analysis .ng-row:enabled').first().click()
  await cards.locator('.ng-analysis').first().waitFor({ state: 'hidden' })
  assert.equal(await cards.locator('.browser-results tbody tr').count(), 1)
  await main.getByRole('button', { name: 'Concluir', exact: true }).click()
  const defer = db.prepare('INSERT INTO card_study(card,deferred) VALUES(?,?)')
  for (let i = 0; i < 30; i++) {
    const id = 's' + i
    create.run(id, id, '海' + i, 'うみ', 'mar ' + i, Date.now(), 'Seleção')
    example.run('e' + id, id, '海' + i + 'です', '海' + i)
    if (i >= 8) defer.run(id, Date.now() + 86400000)
  }
  await main.reload()
  await main.locator('.ng-brand').waitFor()
  await cards.reload()
  await cards.locator('.browser-toolbar .search input').fill('deck:Seleção')
  await cards
    .locator('.browser-results tbody tr')
    .filter({ hasText: '海29' })
    .or(cards.locator('.browser-results tbody tr').filter({ hasText: '海0' }))
    .first()
    .waitFor()
  await cards.getByRole('button', { name: 'Explorar', exact: true }).click()
  await cards.getByRole('button', { name: 'Estatísticas · 30' }).waitFor()
  await main.evaluate(() =>
    localStorage.setItem('nagi.15.personal.deck-options.Seleção', JSON.stringify({ limit: 3 })),
  )
  await cards.getByRole('button', { name: 'Treinar · 30' }).click()
  await main.locator('.front').waitFor()
  const progress = main.getByRole('progressbar', { name: 'Andamento da revisão' })
  assert.equal(await progress.getAttribute('aria-valuemax'), '30')
  await main.keyboard.press('Space')
  await main.locator('.grades button').last().click()
  assert.equal(count(), 1)
  await main.getByRole('button', { name: 'Sair da revisão' }).click()
  await main.evaluate(() => localStorage.removeItem('nagi.15.personal.deck-options.Seleção'))
  await cards.getByRole('button', { name: 'Explorar', exact: true }).click()
  await cards.getByRole('button', { name: 'Revisar agora · 8' }).click()
  await main.locator('.front').waitFor()
  assert.equal(
    await main.getByRole('progressbar', { name: 'Andamento da revisão' }).getAttribute('aria-valuemax'),
    '8',
  )
  assert.equal(count(), 1)
  console.log(
    'OK · seleção 8/30, duas janelas, baralho exato, desfazer, corrigir, simular e abrir grupo no navegador.',
  )
}
try {
  if (mode) {
    const {benchmark} = await import('./benchmark-review-windows.mjs')
    await benchmark({ main, context, db, root, mode, cardCount: Number(process.argv[3] ?? 20000) })
  } else await checkReview()
} catch (e) {
  for (const page of context.pages())
    console.error(
      (
        await page
          .locator('body')
          .innerText()
          .catch(() => '')
      ).slice(0, 750),
    )
  throw e
} finally {
  db.close()
  await browser.close()
}

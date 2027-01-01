// Invoked only by test-review-windows.ps1 -Benchmark in a disposable profile.
import assert from 'node:assert/strict'
import { existsSync, statSync } from 'node:fs'
import { join } from 'node:path'

export async function benchmark({ main, context, db, root, mode, cardCount }) {
  assert.ok([20000, 40000].includes(cardCount))
  const answers = cardCount * 5
  const started = Number(process.env.NAGI_BENCH_ORIGIN)
  assert.ok(Number.isFinite(started))
  main.setDefaultTimeout(180000)
  await main.locator('.ng-home').waitFor()
  const home = Date.now() - started
  const count = () => db.prepare('SELECT count(*) n FROM reviews').get().n
  if (mode === 'seed') {
    assert.equal(count(), 0)
    assert.equal(db.prepare('SELECT count(*) n FROM cards').get().n, 0)
    db.exec(`BEGIN;
      INSERT INTO works(id,title,kind,path,changed) VALUES('w','海','Novel','D:/fixture.epub',0);
      WITH RECURSIVE series(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM series WHERE n<${cardCount})
      INSERT INTO cards(id,sense,term,reading,definition,source,created,word_audio,word_synth,deck,kind,due,last_review,stability,difficulty,fast,reps)
      SELECT 'c'||n,'s'||n,'海'||n,'うみ','mar '||n,'dic',1690000000000+n,'',0,
        CASE n%3 WHEN 0 THEN 'Principal' WHEN 1 THEN 'Principal::Kanji' ELSE 'Vocabulário' END,
        'term',1701000000000+n,1700827200000+n,2.4,4.8,0.1,5 FROM series;
      INSERT INTO examples(id,card,work,sentence,target,offset16,pos,image,voice,synth,created)
      SELECT 'e'||id,id,'w',term||'です',term,0,1,'','',0,created FROM cards;
      INSERT INTO tags SELECT id,'JLPT N'||(1+rowid%5) FROM cards;
      WITH grades(k) AS(VALUES(0),(1),(2),(3),(4))
      INSERT INTO reviews SELECT 'r-'||id||'-'||k,id,last_review-(4-k)*172800000,
        1+(k+cards.rowid)%4,1500+k*500,2,due-(4-k)*172800000,2.4,4.8,0.1 FROM cards, grades;
      COMMIT;`)
    assert.equal(count(), answers)
    return
  }
  const queue = main.locator('.ng-review:not([aria-busy=true])')
  const ready = queue.waitFor().then(() => Date.now() - started)
  await main.locator('.ng-brand').click()
  const open = main.locator('.ng-hub [data-dest=cards]')
  await open.waitFor()
  const created = context.waitForEvent('page', { timeout: 60000 })
  const click = Date.now()
  await open.click()
  const cards = await created
  cards.setDefaultTimeout(90000)
  await cards.locator('.browser-results tbody tr').first().waitFor()
  const table = Date.now()
  await cards.getByRole('button', { name: 'Explorar', exact: true }).click()
  const stats = cards.getByRole('button', { name: `Estatísticas · ${cardCount}`, exact: true })
  await stats.waitFor()
  const request = Date.now()
  await stats.click()
  const section = cards.locator('section.ng-analysis')
  const period = section.getByLabel('Período')
  await period.waitFor()
  const overview = Date.now()
  await period.selectOption('0')
  const metrics = section.locator('.ng-metrics').first()
  await metrics
    .getByText(new RegExp(String(answers / 1000) + '\\.?000'))
    .first()
    .waitFor()
  const report = Date.now()
  const text = (await metrics.innerText()).replaceAll('.', '')
  assert.ok(text.includes(cardCount + ' cartões distintos'))
  assert.ok(text.includes((answers * 3) / 4 + '/' + answers))
  // Each card has four interday reviews after its first answer, with one lapse.
  assert.ok(text.includes(cardCount * 3 + '/' + cardCount * 4))
  const totals = await ready
  assert.equal(count(), answers)
  assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok')
  const cache = join(root, 'instant-cache-v1.bin')
  assert.ok(existsSync(cache) && statSync(cache).size > 40, 'Estado do sm113 ausente')
  const queueText = (await queue.innerText()).replaceAll('\n', ' ')
  assert.equal(queueText.replaceAll('.', '').match(/\d+/)?.[0], String(cardCount))
  console.log(
    JSON.stringify({
      mode,
      cardCount,
      answers,
      homeMs: home,
      firstPageMs: table - click,
      overviewMs: overview - request,
      allTimeMs: report - overview,
      completeHistoryMs: report - table,
      queueMs: totals,
      queueAfterHomeMs: totals - home,
      queue: queueText,
      checkpointBytes: statSync(cache).size,
    }),
  )
}

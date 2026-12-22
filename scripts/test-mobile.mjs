import { createServer } from 'node:http'
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { chromium } from '@playwright/test'
import assert from 'node:assert/strict'
const assets = {
  '/': 'text/html',
  '/index.html': 'text/html',
  '/manifest.webmanifest': 'application/manifest+json',
  '/192.png': 'image/png',
  '/512.png': 'image/png',
  '/worker.js': 'text/javascript',
}
const server = createServer((req, res) => {
  if (!Object.hasOwn(assets, req.url)) return res.writeHead(404).end()
  res.setHeader('Content-Type', assets[req.url] + '; charset=utf-8')
  res.end(readFileSync('release/Nagi-Mobile' + (req.url === '/' ? '/index.html' : req.url)))
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
let browser
try {
  browser = await chromium.launch({
    channel: existsSync(chromium.executablePath()) ? undefined : 'msedge',
  })
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true })
  const p = await ctx.newPage()
  p.setDefaultTimeout(7000)
  p.on('pageerror', (err) => console.error(err.message))
  await p.goto('http://127.0.0.1:' + server.address().port + '/')
  await p.waitForFunction(() => navigator.serviceWorker.controller != null)
  await ctx.setOffline(true)
  await p.reload()
  assert.equal(await p.locator('#course').count(), 0)
  await p.getByRole('button', { name: 'Abrir sessão' }).waitFor()
  if (!process.argv[2]) {
    mkdirSync('.test-output/mobile', { recursive: true })
    const shot = async (name) => {
      assert(await p.evaluate(() => document.body.scrollWidth <= innerWidth))
      await p.screenshot({
        path: '.test-output/mobile/' + name + '.png',
        fullPage: true,
        animations: 'disabled',
      })
    }
    assert(await p.locator('#reveal').isHidden())
    await p.locator('#new').click()
    assert(await p.locator('#out').isHidden())
    await p.locator('[name=term]').fill('桜')
    await p.locator('[name=reading]').fill('さくら')
    await p.locator('[name=definition]').fill('バラ科の落葉高木。春に淡い紅色や白い花をつける。')
    await p.locator('[name=sentence]').fill('庭の花が咲いた。')
    await p.locator('#create').click()
    await p.getByText('Inclua o termo', { exact: false }).waitFor()
    await p.locator('[name=sentence]').fill('庭の桜が咲いた。')
    await p.locator('#preview-text mark').waitFor()
    await shot('celular')
    await p.setViewportSize({ width: 900, height: 720 })
    await shot('tablet')
    await p.locator('#create').click()
    await p.locator('#study').waitFor()
    await p.reload()
    await p.locator('#study').click()
    assert(await p.locator('#new').isHidden())
    await p.locator('#reveal').click()
    assert.equal(await p.locator('#term').innerText(), '桜')
    await p.emulateMedia({ colorScheme: 'dark' })
    await shot('tablet-revisao')
    await p.setViewportSize({ width: 360, height: 780 })
    await shot('celular-revisao')
    await p.locator('#hard').click()
    await p.locator('#end').waitFor()
    await p.reload()
    await p.locator('#send').waitFor()
    const [d] = await Promise.all([p.waitForEvent('download'), p.locator('#send').click()])
    const created = JSON.parse(readFileSync(await d.path(), 'utf8'))
    assert.equal(created.kind, 'nagi-mobile-cards')
    assert.equal(created.cards[0].term, '桜')
    assert.equal(created.votes[0].card, created.cards[0].id)
    assert.equal(created.votes[0].grade, 2)
    await p.emulateMedia({ colorScheme: 'light' })
    assert(await p.locator('#change').isHidden())
    await shot('inicio')
    await p.reload()
    console.log('Criação, retomada, revisão e exportação offline em celular e tablet.')
  }
  const data = {
    id: 'e17d2ba3-d1fb-4639-9b30-b4d70540f963',
    cards: [
      {
        id: '1',
        term: '音',
        synthetic: 1,
        word: 'data:audio/wav;base64,dGVzdA==',
        definition: 'som',
        examples: [{ id: 'sample', target: '音', sentence: '音がする。', offset16: 0 }],
      },
    ],
  }
  const html = readFileSync('src-tauri/src/mobile.html', 'utf8').replace(
    '__NAGI_DATA__',
    JSON.stringify(data),
  )
  await p.locator('#file').setInputFiles({
    name: 'invalid.html',
    mimeType: 'text/html',
    buffer: Buffer.from('<script>document.title="bad"</script>'),
  })
  await p.getByText('Abra o arquivo HTML', { exact: false }).waitFor()
  assert.notEqual(await p.title(), 'bad')
  await p
    .locator('#file')
    .setInputFiles(
      process.argv[2] || { name: 'export.html', mimeType: 'text/html', buffer: Buffer.from(html) },
    )
  await p.locator('#reveal').click()
  assert(await p.locator('#term').innerText())
  if (!process.argv[2]) assert(await p.locator('#word').isDisabled())
  await p.locator('#good').click()
  await ctx.setOffline(true)
  await p.reload()
  await p.locator('#resume').click()
  await p.locator('#end').waitFor()
  const [download] = await Promise.all([p.waitForEvent('download'), p.locator('#out').click()])
  const result = JSON.parse(readFileSync(await download.path(), 'utf8'))
  assert.equal(result.votes.length, 1)
  assert.equal(result.votes[0].grade, 3)
  if (!process.argv[2]) assert.equal(result.votes[0].example, 'sample')
  assert(await p.evaluate(() => document.body.scrollWidth <= innerWidth))
  console.log('Sessão importada, respondida, reaberta offline e exportada.')
} finally {
  await browser?.close()
  server.close()
}

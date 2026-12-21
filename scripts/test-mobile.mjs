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

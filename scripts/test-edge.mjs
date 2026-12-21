// Exercise the panel and the Windows host without changing Edge registration or the user's collection.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { pathToFileURL } from 'node:url'
import { chromium, expect } from '@playwright/test'

const manifest = JSON.parse(readFileSync('browser/manifest.json', 'utf8'))
const id = createHash('sha256')
  .update(Buffer.from(manifest.key, 'base64'))
  .digest('hex')
  .slice(0, 32)
  .replace(/./g, (c) => String.fromCharCode(97 + parseInt(c, 16)))
const profile = mkdtempSync(join(tmpdir(), 'nagi-panel-'))
const root = join(profile, 'local.nagi.immersao')
function request(message) {
  const body = Buffer.from(JSON.stringify(message))
  const length = Buffer.alloc(4)
  length.writeUInt32LE(body.length)
  const r = spawnSync(
    resolve(process.env.NAGI_TEST_EXE || 'Nagi.exe'),
    ['chrome-extension://' + id + '/', '--parent-window=0'],
    {
      env: { ...process.env, LOCALAPPDATA: profile },
      windowsHide: true,
      timeout: 15000,
      input: Buffer.concat([length, body]),
    },
  )
  if (r.error) throw r.error
  assert.equal(r.status, 0)
  assert.equal(r.stdout.readUInt32LE(), r.stdout.length - 4)
  return JSON.parse(r.stdout.subarray(4).toString())
}
let browser
try {
  assert.equal(request({ op: 'ping' }).data.version, manifest.version)
  assert.equal(request({ op: 'decks' }).data[0].deck, 'Imersão')
  assert.deepEqual(request({ op: 'lookup', query: '海' }).data, [])
  const lex = new DatabaseSync(join(root, 'lexicon.sqlite'))
  lex.exec("INSERT INTO terms VALUES('海','うみ','mar','Teste','x',1,'term')")
  lex.close()
  browser = await chromium.launch({ channel: 'msedge', headless: true })
  const page = await browser.newPage({ viewport: { width: 400, height: 850 } })
  page.on('pageerror', (e) => console.error(e))
  await page.exposeFunction('sendToNagi', request)
  await page.addInitScript(
    ({ id, url }) => {
      // Substitute tab access and the user-granted capture stream only.
      window.chrome.storage = { local: { get: async (defaults) => defaults } }
      window.chrome.runtime = { id, sendNativeMessage: (_, message) => window.sendToNagi(message) }
      window.chrome.tabs = { query: async () => [{ url: window.fixtureUrl, id: 1, title: 'Teste' }] }
      window.chrome.scripting = { executeScript: async ({ func }) => [{ result: func() }] }
      navigator.mediaDevices.getDisplayMedia = async () => {
        const v = document.createElement('video')
        v.src = url
        document.body.append(v)
        const ctx = new AudioContext()
        const sound = ctx.createMediaStreamDestination()
        ctx.createMediaElementSource(v).connect(sound)
        await ctx.resume()
        await v.play()
        const stream = new MediaStream([
          ...v.captureStream().getVideoTracks(),
          ...sound.stream.getAudioTracks(),
        ])
        stream.getVideoTracks()[0].getSettings = () => ({ displaySurface: 'browser' })
        return stream
      }
    },
    {
      id,
      url: 'data:video/mp4;base64,' + readFileSync('scripts/fixtures/Umibe.mp4').toString('base64'),
    },
  )
  await page.goto(pathToFileURL('browser/panel.html').href)
  await expect(page.locator('#connect')).toHaveText('Conectado')
  for (const [site, host, cls] of [
    ['Netflix', 'netflix.com', 'player-timedtext'],
    ['Prime Video', 'primevideo.com', 'atvwebplayersdk-captions-text'],
    ['YouTube', 'youtube.com', 'ytp-caption-segment'],
  ]) {
    await page.evaluate(
      ({ host, cls }) => {
        window.fixtureUrl = 'https://www.' + host + '/watch?v=abcdefghijk'
        document.querySelector('#test-caption')?.remove()
        const node = document.createElement('div')
        node.id = 'test-caption'
        node.className = cls
        node.textContent = '海に行く'
        document.body.append(node)
      },
      { host, cls },
    )
    await page.click('#use')
    await expect(page.locator('#site')).toHaveValue(site)
    await expect(page.locator('#entries button')).toContainText('mar')
    await expect(page.locator('#term')).toHaveValue('海')
  }
  await page.click('#record')
  await expect(page.locator('#status')).toContainText('Gravando')
  if (process.argv.includes('--stop')) {
    await page.waitForTimeout(3000)
    await page.click('#record')
  }
  await expect(page.locator('#status')).toContainText('Confira a prévia', { timeout: 10000 })
  await expect(page.locator('#sound')).toHaveAttribute('src', /^data:audio\/webm/)
  await expect(page.locator('#frame')).toHaveAttribute('src', /^data:image\/jpeg/)
  const bytes = Buffer.from((await page.locator('#sound').getAttribute('src')).split(',')[1], 'base64')
  assert.ok(bytes.indexOf('A_OPUS') > 0)
  await page.click('#save')
  await expect(page.locator('#saved')).toHaveText('Cartão salvo no Nagi.', { timeout: 15000 })
  // Shift on an inaccessible-to-pointer caption, with a repeated term across spans.
  const quick = await browser.newPage({ viewport: { width: 960, height: 740 } })
  const errors = []
  quick.on('pageerror', (e) => errors.push(e.message))
  await quick.exposeFunction('nativeRequest', request)
  await quick.route('https://www.youtube.com/**', (r) =>
    r.fulfill({
      contentType: 'text/html; charset=utf-8',
      body: '<title>Vídeo local</title><video width="720" autoplay muted loop></video><p style="position:absolute;top:260px;left:220px;font:30px sans-serif;color:white;background:black;pointer-events:none"><span class="ytp-caption-segment">海と</span><span class="ytp-caption-segment" id="second">海です。</span></p>',
    }),
  )
  await quick.goto('https://www.youtube.com/watch')
  await quick.evaluate(
    ({ id, url }) => {
      let handlers = []
      window.chrome.sidePanel = { setPanelBehavior: () => {} }
      window.chrome.runtime = {
        id,
        onMessage: { addListener: (f) => handlers.push(f) },
        sendNativeMessage: (_, msg) => window.nativeRequest(msg),
        sendMessage: (msg) =>
          new Promise((resolve) => {
            for (const f of handlers)
              f(msg, { id, tab: { id: 1 }, frameId: 0, url: location.href }, resolve)
          }),
      }
      document.querySelector('video').src = url
    },
    {
      id,
      url: 'data:video/mp4;base64,' + readFileSync('scripts/fixtures/Umibe.mp4').toString('base64'),
    },
  )
  await quick.addScriptTag({ path: 'browser/background.js' })
  await quick.addScriptTag({ path: 'browser/hover.js' })
  await quick.evaluate(async () => {
    await document.querySelector('video').play()
    await chrome.runtime.sendMessage({
      channel: 'nagi-panel',
      action: 'enable',
      deck: 'Imersão::Navegador',
      media: true,
    })
  })
  const rect = await quick.locator('#second').boundingBox()
  await quick.mouse.move(rect.x + 14, rect.y + 11)
  await quick.waitForTimeout(1700)
  await quick.keyboard.press('Shift')
  await quick.waitForFunction(
    () =>
      [...document.documentElement.children].some(
        (n) => n.style.zIndex === '2147483647' && n.offsetHeight > 180,
      ),
    null,
    { timeout: 10000 },
  )
  await quick.screenshot({ path: '.test-output/edge-quick.png' })
  await quick.keyboard.press('Enter')
  await quick.waitForTimeout(1500)
  assert.deepEqual(errors, [])
  const db = new DatabaseSync(join(root, 'study.sqlite'), { readOnly: true })
  const [example] = db.prepare('SELECT * FROM examples WHERE pos=0 AND sentence=?').all('海に行く')
  const [second] = db
    .prepare('SELECT e.*,c.deck FROM examples e JOIN cards c ON c.id=e.card WHERE c.deck=?')
    .all('Imersão::Navegador')
  assert.equal(second?.sentence, '海と海です。')
  assert.equal(second.offset16, 2)
  for (const media of [second.image, second.voice])
    assert.ok(media && statSync(resolve(root, media)).size > 500, 'Anexo rápido ausente')
  db.close()
  assert.equal(example.sentence, '海に行く')
  for (const media of [example.image, example.voice]) {
    assert.ok(media)
    assert.ok(statSync(resolve(root, media)).size > 1000)
  }
  console.log(
    'Edge OK · Legendagem simulada, consulta, captura de vídeo local, áudio e cartão salvos no perfil de teste.',
  )
} finally {
  await browser?.close()
  rmSync(profile, { recursive: true, force: true })
}

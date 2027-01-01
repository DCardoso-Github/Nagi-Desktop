import { chromium } from '@playwright/test'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'

const browser = await chromium.launch({ executablePath: process.env.NAGI_CHROMIUM_PATH, headless: true })
try {
  const page = await browser.newPage({ viewport: { width: 375, height: 780 }, isMobile: true })
  page.setDefaultTimeout(8000)
  const pack = {
    id: 'ptest',
    cards: [
      {
        id: 'c',
        kind: 'term',
        term: '海',
        reading: 'うみ',
        definition: 'mar',
        examples: [{ id: 'e', sentence: '海です', target: '海', offset16: 0 }],
      },
    ],
  }
  const html = readFileSync('src-tauri/src/mobile.html', 'utf8').replace(
    '__NAGI_DATA__',
    JSON.stringify(pack),
  )
  await page.route('https://nagi.invalid/**', (route) =>
    route.fulfill({ contentType: 'text/html', body: html }),
  )
  await page.goto('https://nagi.invalid/')
  const save = async () => {
    const download = page.waitForEvent('download')
    await page.locator('#out').click()
    return JSON.parse(readFileSync(await (await download).path(), 'utf8'))
  }
  await page.locator('#reveal').click()
  await page.locator('#again').click()
  const first = await save()
  assert.equal(first.version, 1)
  assert.equal(first.votes[0].grade, 1)
  await page.reload()
  await page.locator('#undo').click()
  const undo = await save()
  assert.equal(undo.version, 2)
  assert.equal(undo.votes.length, 0)
  assert.equal(undo.cancelled[0].original, first.votes[0].stamp)
  await page.reload()
  await page.locator('#reveal').click()
  await page.locator('#good').click()
  const result = await save()
  assert.deepEqual(result.cancelled, undo.cancelled)
  assert.equal(result.votes[0].grade, 3)
  assert.equal(result.votes[0].revision, 1)
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  console.log('OK · HTML offline, correção, recarga e arquivos v1/v2.')
} finally {
  await browser.close()
}

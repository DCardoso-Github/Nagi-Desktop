import { mkdir } from 'node:fs/promises'
import { expect } from 'vitest'

export async function exerciseDefinition(browser, base) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(5000)
  await page.route('**/src/main.tsx*', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: 'import "/scripts/definition.fixture.jsx"',
    }),
  )
  await page.addInitScript(() => {
    window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => {} }
    window.__TAURI_INTERNALS__ = {
      convertFileSrc: (s) => s,
      metadata: { currentWindow: { label: 'browser' }, currentWebview: { label: 'browser' } },
      transformCallback: () => 1,
      unregisterCallback: () => {},
      invoke: async (cmd, { action, payload } = {}) => {
        if (cmd === 'plugin:event|listen') return 1
        if (action === 'voiceVariant') return { mode: 'enhanced', file: window.testAudio }
        if (action === 'edit') {
          window.edited = payload
          return true
        }
        if (action === 'lookup') {
          if (payload.query === 'erro') throw Error('Dicionário indisponível')
          if (payload.query === 'lenta') await new Promise((r) => setTimeout(r, 500))
          return ['携帯', 'けいたい'].includes(payload.query) ? window.dict : []
        }
        if (action === 'frequencies') return []
        return null
      },
    }
  })
  const out = '.test-output/definitions/'
  await mkdir(out, { recursive: true })
  const shot = async (name) => {
    await page.evaluate(() => document.fonts.ready)
    await page.screenshot({ path: out + name + '.png', animations: 'disabled' })
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  }
  const button = (name) => page.getByRole('button', { name, exact: typeof name === 'string' })
  const chooser = () => button('Trocar definição').click()
  const dict = () => button(/学習国語辞典/).click()
  const sense = (n) => button(new RegExp('^Acepção ' + n + ' ·'))
  const apply = () => button('Aplicar definição').click()
  const editor = page.getByRole('textbox', { name: 'Definição', exact: true })
  const search = page.getByLabel('Buscar no dicionário')
  const play = page.locator('.clip-play')
  try {
    await page.goto(base + '?light')
    await page.locator('.browser-results').waitFor()
    await page.locator('.clip-wave').waitFor()
    expect(await page.getByText(/Nota pessoal|Expressões relacionadas/).count()).toBe(0)
    await shot('editor')
    await page.locator('.browser-side summary').filter({ hasText: 'Obras' }).click()
    await button(/フールナイト/).waitFor()
    expect(await button(/Obra sem cartões/).count()).toBe(0)
    await button(/フールナイト/).click()
    await page.locator('.work-chip').waitFor()
    await page.waitForFunction(() => document.querySelectorAll('.browser-results tbody tr').length === 1)
    await shot('obras')
    await page.locator('.work-chip').click()
    await page.waitForFunction(() => document.querySelectorAll('.browser-results tbody tr').length === 2)
    await page.locator('.browser-side summary').filter({ hasText: 'Obras' }).click()
    await page.locator('.clip-player audio').evaluate((el) => {
      el.muted = true
    })
    await play.click()
    await button('Pausar · Pronúncia').waitFor()
    await play.click()
    await button('Reproduzir · Pronúncia').waitFor()
    await button('Velocidade · 1×').click()
    expect(await page.locator('.clip-player audio').evaluate((el) => el.playbackRate)).toBe(1.25)
    const slider = page.getByLabel('Posição · Pronúncia')
    await slider.press('End')
    await slider.press('ArrowLeft')
    expect(await page.locator('.clip-player audio').evaluate((el) => el.currentTime)).toBeGreaterThan(2)
    await button('Exemplos · 1').click()
    await page.locator('.clip-wave').waitFor()
    expect(await page.getByText(/Tradução|Pergunta|Foco do estudo/).count()).toBe(0)
    await shot('exemplos')
    await button('Recorte original').click()
    await page.getByText('Recorte indisponível.').waitFor()
    await button('Recorte original').click()
    await button('Voz realçada').click()
    const enhanced = page.locator('.voice-switch [aria-pressed=true]').filter({hasText: 'Voz realçada'})
    await enhanced.waitFor()
    expect(await page.locator('.clip-player').count()).toBe(1)
    await button('Original').click()
    await button('Voz realçada').click()
    await button('Campos').click()
    await button('Exemplos · 1').click()
    await enhanced.waitFor()
    await page.locator('.example-edit').getByRole('button', { name: 'Editar', exact: true }).click()
    const sentence = page.locator('.example-edit textarea')
    await sentence.fill('あんた携帯持ってなかっ\nたもんね。')
    await button('Corrigir formatação').click()
    expect(await sentence.inputValue()).toBe('あんた携帯持ってなかったもんね。')
    await enhanced.waitFor()
    expect(await page.evaluate(() => window.edited)).toBeUndefined()
    await button('Campos').click()
    await page.getByLabel('Etiquetas', { exact: true }).fill('revisar')
    await editor.fill('rascunho anterior')
    await chooser()
    await dict()
    await sense(2).click()
    await shot('troca')
    await button('Cancelar').click()
    expect(await editor.innerText()).toBe('rascunho anterior')
    await chooser()
    await dict()
    await sense(2).click()
    await apply()
    expect(await editor.innerText()).toContain('小型の電話')
    expect(await editor.innerText()).not.toContain('水筒')
    await button('Desfazer troca').click()
    expect(await editor.innerText()).toBe('rascunho anterior')
    await chooser()
    await dict()
    await sense(3).click()
    await sense(1).click()
    await apply()
    const excerpt = await editor.innerText()
    expect(excerpt).not.toContain('小型の電話')
    expect(excerpt.indexOf('水筒')).toBeLessThan(excerpt.indexOf('手元'))
    expect(await page.evaluate(() => window.edited)).toBeUndefined()
    expect(await page.getByLabel('Etiquetas', { exact: true }).inputValue()).toBe('revisar')
    await chooser()
    await search.fill('erro')
    await button('Tentar novamente').waitFor()
    await search.fill('lenta')
    await page.waitForTimeout(260)
    await search.fill('けいたい')
    await dict()
    await page.waitForTimeout(400)
    await button('Verbete inteiro').click()
    await apply()
    await page.locator('.browser-editor button.primary').click()
    await page.waitForFunction(() => !!window.edited)
    const saved = await page.evaluate(() => window.edited)
    expect(saved.exampleEdits[0].voiceMode).toBe('enhanced')
    expect(saved.exampleEdits[0].variant).toBeUndefined()
    expect(saved).toMatchObject({
      card: 'ke',
      term: '携帯',
      reading: 'けいたい',
      definitionRich: '',
      source: '学習国語辞典',
      labels: 'revisar',
    })
    expect(saved.definition.match(/【携帯】/g)).toHaveLength(1)
    expect(saved.definition).toContain('小型の電話')
    expect(saved).not.toHaveProperty('memo')
    expect(saved).not.toHaveProperty('related')
    await page.goto(base + '?dark')
    await page.setViewportSize({ width: 690, height: 740 })
    await page.locator('.browser-editor').waitFor()
    await chooser()
    await dict()
    await sense(2).click()
    await shot('compacto')
    await page.keyboard.press('Escape')
    await page.getByRole('dialog').waitFor({ state: 'hidden' })
    expect(await page.evaluate(() => window.edited)).toBeUndefined()
    expect(errors).toEqual([])
  } catch (e) {
    await page.screenshot({ path: out + 'falha.png' })
    throw new Error(
      [
        e.message,
        ...errors,
        await page.evaluate(() => window.notice),
        (await page.locator('body').innerText()).slice(-500),
      ]
        .filter(Boolean)
        .join('\n'),
    )
  } finally {
    await page.close()
  }
}

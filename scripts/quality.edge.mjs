import { expect } from '@playwright/test'
import { mkdir } from 'node:fs/promises'

function setup() {
  localStorage.setItem('theme', 'light')
  const dictionary=location.search==='?dictionary'
  if(dictionary)window.__NAGI_TOOL__={label:'dictionary',title:'Dicionários',seed:''}
  const day = 86400000
  const titles = [
    'メダリスト 第1巻',
    'メダリスト 第2巻',
    '薬屋のひとりごと 第1巻',
    '響け！ユーフォニアム',
    'フルーツバスケット',
  ]
  const kinds = ['Mangá', 'Mangá', 'Mangá', 'Novel', 'Vídeo']
  const works = titles.map((title, i) => ({
    id: String(i),
    title,
    kind: kinds[i],
    path: 'D:/Nagi/' + title + (i < 3 ? '.cbz' : i === 3 ? '.epub' : '.mkv'),
    subtitle: '',
    position: i === 0 ? 12 : 0,
    status: 'Em andamento',
    progress: i === 0 ? 'Página 13' : '',
    changed: Date.now() - day * i,
  }))
  const settings = [
    { key: 'identifyOnline', value: 'no' },
  ]
  const sessions = Array.from({ length: 27 }, (_, i) => ({
    id: 's' + i,
    stamp: Date.now() - i * day,
    work: String(i % 5),
    manual: 0,
    note: '',
    seconds: [1370, 1980, 560, 2400, 480, 1170, 2300, 1260, 850, 0, 960][i % 11],
    pages: i % 5 < 3 ? i + 5 : 0,
    chars: i % 5 === 3 ? 1700 : 0,
  }))
  const reviews = Array.from({ length: 112 }, (_, i) => ({
    id: 'r' + i,
    card: 'c' + (i % 8),
    stamp: Date.now() - (i * day) / 6,
    grade: i % 9 === 0 ? 1 : 3,
  }))
  const db = {
    settings,
    works,
    sessions,
    reviews,
    cards: [],
    examples: [],
    packages: dictionary?Array.from({length:50},(_,i)=>({
      title:['デジタル大辞泉','JMnedict','Pixiv','旺文社国語辞典 第十一版','大辞林　第四版'][i]||'日本語辞典 '+i,
      revision:'2026-04-12',enabled:i<33?1:0,entries:75000+i*1524
    })):[],
    levels: [],
    sources: [],
  }
  const words = [
    '携帯',
    '一概に',
    '疲労',
    '遂げる',
    '対処',
    '打ち切る',
    '口実',
    '傾く',
    '演じる',
    '察する',
    '美術',
    '練習',
    '記録',
    '調整',
    '判定',
    '演技',
    '試合',
    '選手',
    '選択',
    '出場',
    '基礎',
    '競技',
    '挑戦',
    '反復',
    '意識',
    '表現',
    '技術',
    '予選',
    '結果',
    '得点',
  ].map((term, i) => ({ term, level: 'N' + (1 + Math.floor(i / 10)), reading: term }))
  const readings =
    'けいたい いちがいに ひろう とげる たいしょ うちきる こうじつ かたむく えんじる さっする びじゅつ れんしゅう きろく ちょうせい はんてい えんぎ しあい せんしゅ せんたく しゅつじょう きそ きょうぎ ちょうせん はんぷく いしき ひょうげん ぎじゅつ よせん けっか とくてん'.split(
      ' ',
    )
  for (const [i, word] of words.entries()) word.reading = readings[i]
  for (const [i, w] of words.entries())
    if (i % 4 !== 0)
      db.cards.push({
        ...w,
        id: 'c' + i,
        kind: 'term',
        tags: '',
        definition: '説明文',
        source: '学習国語辞典',
        word_audio: '',
        deck: ['Imersão', 'Leitura', 'Revisão do JLPT'][i % 3],
        reading: w.reading,
        created: Date.now() - day * i,
        last_review: Date.now() - day * i,
        labels: '',
        stability: i % 3 === 0 ? 0 : 35,
        reps: i % 3 === 0 ? 1 : 5,
        due: Date.now() + day * (i % 3 === 1 ? 4 : -1),
      })
  if (location.search.includes('capturas')) {
    const sentences = [
      '一概には言えません。',
      '疲労を感じている。',
      '目標を遂げる。',
      'トラブルに対処する。',
    ]
    db.examples = db.cards.slice(0, 4).map((card, i) => {
      const sentence = sentences[i]
      card.definition = [
        'いちがいに【一概に】\nすべてを同じように扱うさま。',
        '疲れること。',
        '最後までやり通す。',
        '状況に応じて行動する。',
      ][i]
      return {
        id: 'e' + i,
        card: card.id,
        sentence,
        work: String([4, 3, 0, 3][i]),
        target: card.term,
        offset16: sentence.indexOf(card.term),
        image: '',
        voice: '',
      }
    })
    db.captures = db.examples.map((e) => ({ example: e.id, session: 'a' }))
    if (location.search.includes('destacada'))
      window.__NAGI_TOOL__ = { label: 'captures', title: 'Capturas da imersão', seed: '' }
  }
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => {} }
  window.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } },
    convertFileSrc: (s) => s,
    transformCallback: () => 1,
    unregisterCallback: () => {},
    invoke: async (cmd, { action, payload: p } = {}) => {
      if (action === 'toolWindow') {
        window.requestedTool = p
        return 'captures'
      }
      if (action === 'snapshot') return structuredClone(db)
      if (action === 'anki' && p.op === 'bundled') return []
      if (action === 'frequencies') return []
      if (action === 'preview')
        return [
          { grade: 1, delay: 60 },
          { grade: 3, delay: 3000 },
        ]
      if (action === 'lookup' && p.query === 'かたわら')
        return [
          {
            ref: 'test-g',
            term: p.query,
            source: '文法ノート',
            kind: 'grammar',
            definition:
              '【【JLPT N１】文法・例文：かたわら 】\n[意味]\n主な仕事を続けながら、別の活動も行う。\n[接続]\nV（辞書形）＋かたわら\nN＋のかたわら\n[例文]\n父は会社に勤めるかたわら、週末はチェスを教えている。',
          },
        ]
      if (action === 'lookup' && p.query === '携')
        return [
          {
            term: '携',
            reading: 'ケイ',
            source: '漢字辞典',
            kind: 'kanji',
            ref: '2',
            definition: '携わる（たずさわる）\n携える（たずさえる）',
          },
        ]
      if (action === 'lookup')
        return p.query === '携帯'
          ? [
              {
                term: '携帯',
                reading: 'けいたい',
                source: '学習国語辞典',
                kind: 'term',
                ref: '1',
                definition:
                  'けいたい【携帯】\n① 外出するとき、身につけて持っていくこと。「水筒を携帯する」\n② 持ち運べる小型の電話。',
              },
            ]
          : []
      if (action === 'jlpt')
        return {
          words: [
            ...words,
            ...words.slice(0, 13).map((w, i) => ({
              ...w,
              term: [
                '演奏',
                '関心',
                '静寂',
                '舞台',
                '傾向',
                '観察',
                '反応',
                '構成',
                '冒険',
                '追跡',
                '提案',
                '責任',
                '経過',
              ][i],
              reading:
                'えんそう かんしん せいじゃく ぶたい けいこう かんさつ はんのう こうせい ぼうけん ついせき ていあん せきにん けいか'.split(
                  ' ',
                )[i],
              level: 'N1',
            })),
          ],
          grammar: [
            {
              term: 'かたわら',
              dict: '文法ノート',
              more: 'test-g',
              definition:
                '【【JLPT N１】文法・例文：かたわら 】\n[意味]\n主な仕事を続けながら、別の活動も行う。',
            },
          ],
        }
      if (action === 'setting') {
        settings.push(p)
        return true
      }
      if (action === 'accelerator') return { device: 'cpu', model: 'auto' }
      if (action === 'library' && p.op === 'status')
        return {
          folders: [],
          proposals: [],
          problems: [],
          paused: false,
          jobs: works.map((w, i) => ({
            work: w.id,
            revision: 1,
            title: w.title,
            kind: w.kind,
            online: 1,
            state: ['done', 'running', 'queued', 'done', 'queued'][i],
            done: [292, 48, 0, 170, 0][i],
            total: [292, 192, 0, 170, 0][i],
            detail: [
              '292 páginas · OCR CPU · 2.397 balões reconhecidos',
              'OCR em lote · CPU',
              'Aguardando processamento',
              '170 trechos',
              '',
            ][i],
            report: '',
          })),
        }
      return null
    },
  }
}
export async function exerciseQuality(browser, url) {
  const out = '.test-output/quality/'
  await mkdir(out, { recursive: true })
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })
  page.setDefaultTimeout(9000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.addInitScript(setup)
  const shot = async (name) => {
    await page.evaluate(() => document.fonts.ready)
    await page.screenshot({ path: out + name + '.png', animations: 'disabled' })
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true)
  }
  const btn = (name) => page.getByRole('button', { name, exact: true })
  await page.goto(url, {timeout:60000})
  const go=async key=>{
    await page.locator('.ng-brand').click()
    await page.locator('.ng-hub [data-dest="'+key+'"]').click()
  }
  await page.locator('.ng-home .ng-rail .ng-poster').first().waitFor()
  // Measure the real disconnected HTMLAudioElement used for pronunciation.
  // Only connect to a silent sink, independent of the system volume.
  await page.addScriptTag({
    type: 'module',
    content: "import {normalizePlayback} from '/src/leveling.ts';window.bindAudio=normalizePlayback",
  })
  await page.waitForFunction(() => typeof window.bindAudio === 'function')
  await page.evaluate(() => {
    const original = AudioNode.prototype.connect
    AudioNode.prototype.connect = function (node, ...rest) {
      if (node === this.context.destination) {
        window.levelProbe = this.context.createAnalyser()
        const silent = this.context.createGain()
        silent.gain.value = 0
        original.call(this, window.levelProbe)
        original.call(window.levelProbe, silent)
        original.call(silent, node)
        return node
      }
      return original.call(this, node, ...rest)
    }
    const samples = 24000,
      rate = 12000,
      data = new ArrayBuffer(44 + 2 * samples),
      v = new DataView(data)
    const word = (i, s) => [...s].forEach((c, n) => v.setUint8(i + n, c.charCodeAt(0)))
    word(0, 'RIFF')
    v.setUint32(4, data.byteLength - 8, true)
    word(8, 'WAVEfmt ')
    v.setUint32(16, 16, true)
    v.setUint16(20, 1, true)
    v.setUint16(22, 1, true)
    v.setUint32(24, rate, true)
    v.setUint32(28, rate * 2, true)
    v.setUint16(32, 2, true)
    v.setUint16(34, 16, true)
    word(36, 'data')
    v.setUint32(40, 2 * samples, true)
    for (let i = 0; i < samples; i++)
      v.setInt16(44 + i * 2, 600 * Math.sin((2 * Math.PI * i * 500) / rate), true)
    const el = (window.samplePlayer = new Audio())
    el.crossOrigin = 'anonymous'
    el.loop = true
    el.src = URL.createObjectURL(new Blob([data], { type: 'audio/wav' }))
    window.bindAudio(el)
    window.restoreAudio = () => {
      el.pause()
      URL.revokeObjectURL(el.src)
      AudioNode.prototype.connect = original
    }
  })
  await page.evaluate(() => window.samplePlayer.play())
  await page.waitForFunction(
    () => {
      if (!window.levelProbe) return false
      const samples = new Float32Array(1024)
      window.levelProbe.getFloatTimeDomainData(samples)
      return Math.max(...samples) > 0.07
    },
    undefined,
    { timeout: 6000 },
  )
  await page.evaluate(() => window.restoreAudio())
  expect(
    await page
      .locator('.ng-home .ng-rail')
      .evaluateAll((nodes) =>
        nodes.every(
          (n) => n.scrollHeight <= n.clientHeight + 6 && getComputedStyle(n).overflow === 'visible',
        ),
      ),
  ).toBe(true)
  await shot('inicio')
  await btn('Adicionar obra').click()
  await btn('Registro manual').waitFor()
  await shot('adicionar')
  await btn('Registro manual').click()
  await btn('Voltar às opções').click()
  await btn('Importar em lote').waitFor()
  await page.keyboard.press('Escape')
  await go('review')
  await btn('Opções de Imersão').waitFor()
  await shot('revisao')
  await btn('Tema escuro').click()
  await shot('revisao-escura')
  await btn('Tema claro').click()
  await btn('Opções de Imersão').click()
  await page.locator('.deck-preferences').waitFor()
  await shot('baralho')
  const limits = await page.locator('.deck-preferences .deck-limits').boundingBox()
  const nav = await page.locator('.deck-preferences nav').boundingBox()
  expect(Math.abs(limits.y - nav.y)).toBeLessThan(13)
  await page.getByRole('spinbutton', { name: 'Novos por dia' }).fill('12')
  await page.locator('.deck-preferences nav button').nth(1).click()
  await shot('ordem')
  await expect(page.locator('.deck-preferences nav button').nth(1)).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await page.locator('.deck-preferences nav button').nth(2).click()
  await page.locator('.deck-preferences nav button').nth(3).click()
  await expect(page.getByLabel('Após erro (min)')).toBeDisabled()
  await page.getByLabel('Personalizar agendamento deste baralho').check()
  await page.getByLabel('Após erro (min)').fill('7')
  await page.locator('.deck-preferences nav button').first().click()
  await expect(page.locator('.deck-week li')).toHaveCount(7)
  await expect(page.getByRole('spinbutton', { name: 'Novos por dia' })).toHaveValue('12')
  await btn('Salvar').click()
  await btn('Opções de Imersão').click()
  await expect(page.getByRole('spinbutton', { name: 'Novos por dia' })).toHaveValue('12')
  await page.locator('.deck-preferences nav button').nth(3).click()
  await expect(page.getByLabel('Após erro (min)')).toHaveValue('7')
  await page.keyboard.press('Escape')
  await btn('Gerenciar').click()
  await btn('Importar e exportar').click()
  await btn('Importar do Anki').waitFor()
  await shot('importacao')
  await btn('Importar do Anki').click()
  await btn('Abrir .apkg').waitFor()
  await shot('anki')
  await page.keyboard.press('Escape')
  await expect(btn('Começar revisão')).toHaveCount(0)
  await page.locator('[data-origin="deck:Imersão"]').click()
  await btn('Personalizar').click()
  await btn('Iniciar revisão').waitFor()
  await shot('sessao')
  await btn('Iniciar revisão').click()
  await page.locator('.front .question').waitFor()
  await page.locator('.front .primary').press('Space')
  await shot('resposta')
  expect(errors).toEqual([])
  await page.locator('.grades button').first().waitFor()
  await btn('Sair da revisão').click()
  await go('tasks')
  await page.locator('.workshop>.subtabs').getByText('Volumes e OCR', { exact: true }).click()
  await page.locator('.studio-row').first().waitFor()
  await shot('ferramentas')
  await page.locator('.wk-stats button').nth(1).click()
  await expect(page.locator('.studio-row')).toHaveCount(2)
  for (const [label, name] of [
    ['Livros e áudio', 'livros'],
    ['Legendas', 'legendas'],
    ['Fila', 'fila'],
    ['Fontes externas', 'fontes'],
  ]) {
    await page.locator('.workshop>.subtabs').getByText(label, { exact: true }).click()
    await page
      .locator(name === 'fontes' ? '.online-sources' : name === 'fila' ? '.queue-item' : '.studio-row')
      .first()
      .waitFor()
    await shot(name)
    if(name==='fila'){
      await btn('Ver processamento').click()
      await expect(page.locator('.queue-receipt')).toContainText('48 de 192 páginas')
      await btn('Pastas e pendências').click()
      await expect(page.locator('.ops-watch')).toContainText('Pastas monitoradas')
      await btn('Processamento').click()
      await expect(page.locator('.queue-receipt')).toContainText('48 de 192 páginas')
      await page.getByLabel('Buscar na fila').fill('OCR')
      await expect(page.locator('.queue-item')).toHaveCount(2)
    }
  }
  await go('progress')
  await page.locator('.jlpt-overview').waitFor()
  await shot('progresso')
  await btn('Analisar progresso').click()
  await expect(page.locator('.report-stat')).toHaveCount(4)
  await shot('etapas')
  await page.locator('.report-nav button').nth(1).click()
  await expect(page.locator('.report-content')).toContainText('leitura confirmada')
  await page.locator('.report-nav button').last().click()
  await expect(page.locator('.report-content')).toContainText('Definições')
  await page.keyboard.press('Escape')
  await btn('Jōyō Kanji').click()
  await expect(page.locator('.plan-target')).toContainText('2.136')
  await btn('Explorar lista').click()
  await page.locator('.catalog-level').getByText('4º ano').click()
  await btn('Voltar ao plano').click()
  await expect(page.locator('.plan-target')).toContainText('202')
  await btn('Explorar lista').click()
  await page.locator('.kanji-matrix button').first().click()
  await expect(page.locator('.topic-popup')).toContainText('音読み')
  await page.keyboard.press('Escape')
  await btn('JLPT').click()
  await expect(page.locator('.plan-target')).toContainText('3.070')
  await btn('Explorar lista').click()
  const catalog = page.locator('.study-explorer')
  const area = (name) => catalog.getByRole('button', { name, exact: true })
  const explore = () =>
    catalog.evaluate((node) => node.scrollIntoView({ block: 'start', behavior: 'instant' }))
  await explore()
  const article = page.locator('.topic-popup')
  const closeTopic = async () => {
    await page.keyboard.press('Escape')
    await expect(article).toHaveCount(0)
  }
  const firstTopic = () => catalog.locator('[data-topic]').first().click()
  await expect(article).toHaveCount(0)
  await shot('vocabulario')
  const searchTopic = catalog.locator('input[type=search], input[aria-label="Buscar no JLPT"]').first()
  await searchTopic.fill('携帯')
  await catalog.locator('[data-topic="v携帯|けいたい"]').click()
  await article.locator('.card-gloss').waitFor()
  await shot('verbete')
  await closeTopic()
  await expect(catalog.locator('[data-topic="v携帯|けいたい"]')).toBeFocused()
  await searchTopic.fill('')
  await expect(searchTopic).toHaveValue('')
  await expect(catalog.locator('.catalog-pages select')).toHaveValue('0')
  await area('Próxima página').click()
  await expect(article).toHaveCount(0)
  await firstTopic()
  await btn('Item anterior').click()
  await expect(page.locator('.catalog-pages select')).toHaveValue('0')
  await btn('Próximo item').click()
  await expect(page.locator('.catalog-pages select')).toHaveValue('1')
  await closeTopic()
  await area('Kanji').click()
  await explore()
  await shot('grade-kanji')
  await explore()
  await searchTopic.fill('携')
  await catalog.locator('[data-topic="k携"]').click()
  await article.locator('.card-gloss').waitFor()
  await shot('kanji')
  await article.locator('.related-words').getByText('携帯',{exact:true}).click()
  await expect(article.locator('.topic-word')).toContainText('携帯')
  await article.getByText('Voltar a 携').click()
  await closeTopic()
  await expect(area('Kanji')).toHaveAttribute('aria-pressed', 'true')
  await area('Gramática').click()
  await area('N1').click()
  await explore()
  await searchTopic.fill('かたわら')
  await catalog.locator('[data-topic="gかたわら"]').click()
  await expect(article).toContainText('チェス')
  await shot('gramatica')
  await expect(article.locator('.topic-article')).toContainText('Formação')
  await expect(article.locator('.topic-article')).not.toContainText('[意味]')
  for (const n of ['N5', 'N4', 'N3', 'N2', 'N1']) {
    await closeTopic()
    await area(n).click()
    await firstTopic()
    await expect(article.locator('.topic-article')).toContainText('Formação')
  }
  await page.setViewportSize({ width: 920, height: 720 })
  await shot('gramatica-compacta')
  await closeTopic()
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.evaluate(() => window.scrollTo(0, 0))
  await btn('Voltar ao plano').click()
  await btn('Definir data').click()
  await page.getByLabel('Data da prova').fill('2030-12-01')
  await btn('Salvar').click()
  await expect(page.locator('.study-pace')).toContainText('por dia')
  await btn('Atividade').click()
  const graph = page.locator('.study-trend')
  expect((await graph.locator('.trend-bars').boundingBox()).height).toBeGreaterThan(60)
  await graph.getByRole('button', { name: '30 dias' }).click()
  await expect(graph.locator('.trend-bars button')).toHaveCount(30)
  await graph.getByRole('button', { name: /Páginas/ }).first().click()
  await expect(graph.locator('.trend-kpis button[aria-pressed=true]')).toContainText('Páginas')
  await graph.getByRole('button', { name: '14 dias' }).click()
  await btn('Revisões').click()
  await btn('Abrir baralhos').waitFor()
  await btn('Histórico de imersão').click()
  await page.getByLabel('Período de imersão').selectOption('7')
  await expect(page.locator('.cv-summary')).toBeVisible()
  await page.locator('.im-tabs [data-lens="0"]').click()
  await expect(page.locator('.im-week span')).toHaveCount(7)
  await page.locator('[data-week]').click()
  await expect(page.locator('.im-goal b')).toContainText('revisões')
  await page.setViewportSize({ width: 920, height: 720 })
  await shot('progresso-compacto')
  await go('tasks')
  await page.locator('.workshop>.subtabs').getByText('Volumes e OCR', { exact: true }).click()
  await page.locator('.studio-row').first().waitFor()
  await shot('ferramentas-compacto')
  await page.setViewportSize({ width: 1360, height: 840 })
  await page.goto(url+'?dictionary')
  await page.getByRole('button',{name:/Dicionários locais/}).click()
  await expect(page.locator('.lex-row')).toHaveCount(6)
  await shot('dicionarios')
  await page.locator('.lex-filter button').filter({hasText:'Inativos'}).click()
  await expect(page.locator('.lex-row.inactive')).toHaveCount(6)
  await page.getByLabel('Filtrar dicionários').fill('42')
  await expect(page.locator('.lex-row')).toHaveCount(1)
  await page.goto(url + '?capturas')
  await btn('Capturas da imersão').click()
  await page.locator('.capture-list button').first().click()
  await page.getByRole('dialog').waitFor()
  await expect(page.locator('.dock-scrim')).toBeHidden()
  expect(
    await page.evaluate(
      () => !!document.elementFromPoint(innerWidth * 0.75, innerHeight / 2)?.closest('[role=dialog]'),
    ),
  ).toBe(true)
  await shot('captura-detalhes')
  await page.keyboard.press('Escape')
  await expect(page.locator('.dock-body')).toBeVisible()
  await shot('capturas')
  await btn('Abrir capturas em outra janela').click()
  await expect(page.locator('.dock-body')).toHaveCount(0)
  expect(await page.evaluate(() => window.requestedTool.page)).toBe('Capturas')
  await page.setViewportSize({ width: 660, height: 810 })
  await page.goto(url + '?capturas-destacada')
  await page.locator('.detached-shell .capture-list button').first().waitFor()
  await shot('destacada')
  await page.setViewportSize({ width: 420, height: 640 })
  await expect(page.locator('.capture-qualifier')).toBeHidden()
  expect(await page.locator('.detached-name').evaluate((el) => el.scrollHeight <= el.clientHeight)).toBe(
    true,
  )
  await shot('destacada-compacta')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.locator('.capture-list button').first().click()
  await page.getByRole('dialog').waitFor()
  await page.keyboard.press('Escape')
  await expect(page.locator('.capture-list button')).toHaveCount(4)
  if (process.env.NAGI_TEST_PAGE) {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.route('**/src/main.tsx*', (r) =>
      r.fulfill({ contentType: 'application/javascript', body: 'import "/scripts/reader.fixture.jsx"' }),
    )
    await page.route('**/page-test.webp*', (r) =>
      r.fulfill({ path: process.env.NAGI_TEST_PAGE, contentType: 'image/webp' }),
    )
    await page.goto(url + '?manga')
    await page.getByTitle('Ajustes do mangá').click()
    await page.locator('.manga-sheet img').evaluate((im) => im.decode())
    await shot('leitura')
    await btn('Imagem').click()
    await btn('Traços 2×').click()
    await page.waitForFunction(() => document.querySelector('.manga-sheet img')?.naturalWidth === 2560)
    await shot('imagem')
    await page.evaluate(() => (document.documentElement.dataset.theme = 'dark'))
    await shot('imagem-escuro')
    await page.goto(url + '?crop')
    await btn('Ajustar quadro').click()
    await page.locator('.panel-adjust canvas').first().waitFor()
    await shot('recorte')
    const [left, top, right, bottom] = await page
      .locator('.panel-adjust input[type=range]')
      .evaluateAll((nodes) => nodes.map((node) => Number(node.value)))
    expect(left).toBeGreaterThan(690)
    expect(left).toBeLessThan(777)
    expect(right).toBeGreaterThan(913)
    expect(right).toBeLessThan(1110)
    expect(top).toBeLessThan(446)
    expect(bottom).toBeGreaterThan(704)
  }
  expect(errors).toEqual([])
  await page.close()
}

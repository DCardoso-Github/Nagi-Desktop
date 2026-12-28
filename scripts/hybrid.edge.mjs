import { expect } from '@playwright/test'

// This setup runs in the isolated browser fixture only.
export function prepareLibrary(db, works, today, day) {
  db.libraryRevision = 3
  const family = { franchiseId: 'sakura', franchiseTitle: '桜の駅' }
  const adaptation = { adaptationId: 'sakura-manga', adaptationTitle: '桜の駅' }
  Object.assign(works[0], family, adaptation, {
    shelves: 'Favoritas',
    edition: 'Digital',
    editionId: 'digital',
    part: 3,
    metadata: JSON.stringify({ author: '藤井 澪', year: 2021 }),
  })
  Object.assign(works[1], family, {
    title: '桜の駅',
    part: 7,
    kind: 'Anime',
    metadata: JSON.stringify({ author: 'スタジオ青葉', year: 2025 }),
  })
  Object.assign(works[2], family, {
    title: '桜の駅',
    part: 2,
    metadata: JSON.stringify({ author: '松田 葵', year: 2019 }),
  })
  Object.assign(works[3], { narrated: 1 })
  Object.assign(works[4], {
    progress: 'Página 13',
    part: 2,
    originalPath: 'file.cbz',
    shelves: 'Favoritas',
    status: 'Em andamento',
  })
  for (const [index, title, kind, progress] of [
    [9, '雨の日の本屋', 'Novel', 'Capítulo 6'],
    [10, '星を探して', 'Anime', '08:43'],
    [11, '秋の約束', 'Mangá', 'Página 27'],
  ])
    works.push({
      ...works[3],
      id: 'sample-' + index,
      title,
      kind,
      changed: today - index * day,
      part: 1,
      progress,
      narrated: 0,
    })
  works.push({
    ...works[0],
    id: 'sakura-2',
    edition: 'Original',
    editionId: 'original',
    title: '桜の駅 第２巻',
    part: 2,
    progress: 'Página 6',
    changed: today - 20 * day,
  })
  works.push({
    ...works[0],
    id: 'sakura-1',
    edition: 'Original',
    editionId: 'original',
    title: '桜の駅 第１巻',
    part: 1,
    progress: 'Concluída',
    changed: today - 21 * day,
  })
}

export async function checkLibrary(page, visit, shoot) {
  const btn = (name) => page.getByRole('button', { name, exact: true })
  const search = page.getByRole('searchbox', { name: 'Buscar na biblioteca' })
  const picker = (label) => page.getByRole('combobox', { name: label })
  await visit('library')
  await btn('Biblioteca').click()
  await btn('Ver franquia 桜の駅').waitFor()
  expect(await page.evaluate(() => window.calls.filter((c) => c[1] === 'snapshot').length)).toBe(0)
  await shoot('biblioteca')
  await btn('Ver franquia 桜の駅').press('Enter')
  await expect(btn('Editar vínculos')).toBeVisible()
  await expect(page.locator('.hy-item')).toHaveCount(3)
  await shoot('franquia')
  await btn('Editar vínculos').click()
  await expect(page.getByRole('dialog')).toContainText('Conferir seleção (3)')
  await btn('Conferir seleção (3)').click()
  await shoot('vinculos')
  await btn('Confirmar alterações').click()
  await expect(page.getByRole('alert')).toContainText('Sua seleção foi preservada')
  await btn('Revisar com os dados atuais').click()
  await btn('Conferir seleção (3)').click()
  await btn('Confirmar alterações').click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.keyboard.press('Alt+ArrowLeft')
  await expect(btn('Ver franquia 桜の駅')).toBeFocused()
  await btn('Filtros e ordenação').click()
  await btn('Adaptações').click()
  await expect(page.locator('.hy-item')).toHaveCount(12)
  await btn('Lista').click()
  await picker('Tipo de obra').click()
  await page.getByRole('option', { name: 'Mangá', exact: true }).click()
  await picker('Pasta').click()
  await page.getByRole('option', { name: 'Favoritas', exact: true }).click()
  await expect(page.locator('.hy-item')).toHaveCount(2)
  await shoot('filtros')
  await btn('Remover filtro Pasta').click()
  await search.fill('桜の駅 ２')
  await expect(page.locator('.hy-item')).toHaveCount(1)
  await expect(page.locator('.hy-item')).toHaveAttribute('data-work-id', 'sakura-2')
  await btn('Selecionar obras').click()
  await page.locator('.hy-main').press('Enter')
  await expect(page.locator('.hy-selection')).toContainText('1 item selecionado')
  await btn('Adicionar à pasta').click()
  await expect(page.getByRole('dialog')).toContainText('Adicionar seleção · 1')
  await expect(page.getByRole('dialog')).toContainText('第２巻')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await btn('Cancelar').click()
  await page.locator('.hy-main').press('Enter')
  await btn('Gerenciar coleção').click()
  await btn('Organizar partes').waitFor()
  await expect(page.locator('.parts-grid article')).toHaveCount(3)
  await picker('Edição').click()
  await page.getByRole('option', { name: 'Original', exact: true }).click()
  await expect(page.locator('.parts-grid article')).toHaveCount(2)
  await expect(page.locator('.parts-grid .current')).toHaveAttribute('data-work-id', 'sakura-2')
  await picker('Edição').click()
  await page.getByRole('option', { name: 'Digital', exact: true }).click()
  await expect(page.locator('.parts-grid article')).toHaveCount(1)
  await expect(page.locator('.parts-grid .current')).toContainText('Página 42')
  if(await btn('Gerenciar coleção').getAttribute('aria-expanded')==='false')await btn('Gerenciar coleção').click()
  await picker('Edição').click()
  await page.getByRole('option', { name: 'Todas as edições', exact: true }).click()
  await expect(page.locator('.parts-grid article')).toHaveCount(3)
  await page.keyboard.press('Alt+ArrowLeft')
  await expect(page.locator('.hy-main')).toBeFocused()
  await expect(search).toHaveValue('桜の駅 ２')
  await search.fill('inexistente')
  await expect(page.getByText('Nenhuma obra encontrada')).toBeVisible()
  await btn('Limpar busca e filtros').click()
  await btn('Capas').click()
  await btn('Franquias').click()
  await page.getByRole('button', { name: /^Mangás/ }).click()
  await expect(btn('Franquias')).toHaveCount(0)
  await page.getByRole('button', { name: /^Todas/ }).click()
  await expect(btn('Franquias')).toHaveAttribute('aria-pressed', 'true')
  await btn('Filtros e ordenação').click()
  await page.setViewportSize({ width: 860, height: 665 })
  await shoot('biblioteca-estreita')
  await page.setViewportSize({ width: 1440, height: 900 })
  await visit('library-dark')
  await btn('Biblioteca').click()
  await btn('Ver franquia 桜の駅').waitFor()
  await shoot('biblioteca-escura')
}

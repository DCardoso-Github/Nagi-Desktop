// Compare the entire suffix. Keep other numbers (e.g. 86, 3月のライオン,
// and titles ending in a year) and preserve the original typography.
export function seriesTitle(title: string, season?: number | null) {
  if (!season || season < 2) return title
  const match = title.match(/^(.+?)([0-9０-９]+)\s*$/u)
  if (!match || Number(match[2].normalize('NFKC')) !== season) return title
  const stem = match[1].trimEnd()
  return /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー]$/u.test(stem) ? stem : title
}

export function displayTitle(title: string) {
  return title.replace(/^(.*?)(\s*第\s*([0-9０-９]+)\s*期)(?=\s*(?:第\s*[0-9０-９]+\s*話|$))/u,
    (_, name, counter, season) => seriesTitle(name.trimEnd(), Number(season.normalize('NFKC'))) + counter)
}

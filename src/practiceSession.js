import { forecast } from './studyPlan.js'

export function sessionEstimate(reviews, now, size) {
  if (!size) return ''
  const { median } = forecast([], reviews, now)
  return median ? 'Cerca de ' + Math.ceil((median * size) / 60000) + ' min' : ''
}

// Practice records are local clip references, never card grades or recordings.
export const activities = {
  listen: ['Escuta', 'Ouça sem ler, confira a frase e retome os trechos difíceis.'],
  shadow: ['Shadowing', 'Repita na pausa e compare sua voz com a original.'],
  write: ['Ditado', 'Escreva o que ouviu e confira as diferenças.'],
  reinforce: ['Reforço', 'Encontre novos exemplos para palavras que errou.'],
}
const key = 'nagi.practice.last.v1'
export function lastPractice() {
  try {
    const value = JSON.parse(localStorage.getItem(key))
    if (typeof value?.mode === 'string' && Object.hasOwnProperty.call(activities, value.mode))
      return { mode: value.mode, clip: typeof value.clip === 'string' ? value.clip : '',
        ...(value.retry === true ? {retry: true} : {}) }
  } catch {}
}
export function remember(mode, clip = '', retry = false) {
  try {
    localStorage.setItem(key, JSON.stringify({ mode, clip, ...(retry && clip ? {retry: true} : {}) }))
  } catch {}
}
const difficultKey = 'nagi.practice.difficult.v1'
export function difficultClips() {
  try {
    const ids = JSON.parse(localStorage.getItem(difficultKey))
    if (Array.isArray(ids)) return new Set(ids.filter(id => typeof id === 'string' && id))
  } catch {}
  return new Set()
}
export function rateClip(previous, id, again) {
  if (!id) return previous
  const next = new Set(previous)
  if (again) next.add(id)
  else next.delete(id)
  try {
    localStorage.setItem(difficultKey, JSON.stringify([...next]))
  } catch {}
  return next
}
export function sampleError(sentence, file) {
  if (!sentence?.trim() || Array.from(sentence.trim()).length > 400)
    return 'Escreva uma frase com até 400 caracteres.'
  if (
    !file ||
    !file.size ||
    (!file.type.startsWith('audio/') && !/\.(wav|ogg|opus|mp3|flac|aac|m4a)$/i.test(file.name))
  )
    return 'Escolha um arquivo de áudio para a frase.'
  if (file.size > 32 * 1024 * 1024) return 'Escolha um trecho de até 32 MB.'
  return ''
}

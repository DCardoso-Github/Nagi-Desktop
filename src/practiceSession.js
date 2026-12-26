import { forecast } from './studyPlan.js'

export function sessionEstimate(reviews, now, size) {
  if (!size) return ''
  const { median } = forecast([], reviews, now)
  return median ? 'Cerca de ' + Math.ceil((median * size) / 60000) + ' min' : ''
}

// Kept in sync on Android and Windows. Only mode and local clip IDs are remembered.
export const activities = {
  listen: ['Escuta', 'Ouça uma fala e depois confira o texto.'],
  shadow: ['Shadowing', 'Repita na pausa e compare sua voz com a original.'],
  write: ['Ditado', 'Escreva o que ouviu e confira as diferenças.'],
  reinforce: ['Reforço', 'Encontre novos exemplos para palavras que errou.'],
}
const key = 'nagi.practice.last.v1'
export function lastPractice() {
  try {
    const value = JSON.parse(localStorage.getItem(key))
    if (typeof value?.mode === 'string' && Object.hasOwnProperty.call(activities, value.mode))
      return { mode: value.mode, clip: typeof value.clip === 'string' ? value.clip : '' }
  } catch {}
}
export function remember(mode, clip = '') {
  try {
    localStorage.setItem(key, JSON.stringify({ mode, clip }))
  } catch {}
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

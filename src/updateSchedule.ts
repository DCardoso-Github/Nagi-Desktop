// Run only in the main desktop window. A new connection also gives offline startups a retry.
export function scheduleUpdates(check: () => void, target: EventTarget) {
  const first = setTimeout(check, 8000)
  const periodic = setInterval(check, 4 * 60 * 60 * 1000)
  target.addEventListener('online', check)
  return () => {
    clearTimeout(first)
    clearInterval(periodic)
    target.removeEventListener('online', check)
  }
}

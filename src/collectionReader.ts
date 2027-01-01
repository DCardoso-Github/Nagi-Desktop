// Focus often arrives while a new window is still loading. A mutation,
// unlike focus, must invalidate a read that started before the commit.
export function collectionReader<T>(load: () => Promise<T>, publish: (value: T) => void) {
  let pending: Promise<void> | undefined
  let dirty = false
  // Always cross an await boundary, even if the bridge throws synchronously,
  // so drain's finally cannot clear pending before assignment.
  const fetchValue = async () => load()
  async function drain() {
    try {
      do {
        dirty = false
        try {
          const next = await fetchValue()
          if (!dirty) publish(next)
        } catch (error) {
          if (!dirty) throw error
        }
      } while (dirty)
    } finally {
      pending = undefined
    }
  }
  return (changed = true) => {
    if (!pending) pending = drain()
    else if (changed) dirty = true
    return pending
  }
}

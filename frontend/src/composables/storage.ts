// Browser storage can be unavailable (private mode, blocked site data, no window in tests
// or tools): reads then return null and writes are dropped, never throwing into the game.

export function readStored(key: string): string | null {
  try {
    return window.localStorage.getItem(key)
  } catch {
    return null
  }
}

export function writeStored(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value)
  } catch {
    // Unavailable: the setting lives in memory for this page only.
  }
}

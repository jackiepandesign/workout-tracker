import { useSyncExternalStore } from 'react'

function subscribe(onChange: () => void) {
  window.addEventListener('hashchange', onChange)
  return () => window.removeEventListener('hashchange', onChange)
}

/** The hash split on "/": "#/history/abc" is ['history', 'abc']. */
export function useRoute(): string[] {
  const hash = useSyncExternalStore(subscribe, () => window.location.hash)
  const parts = hash.replace(/^#/, '').split('/').filter(Boolean)
  return parts.length ? parts : ['workout']
}

/** Takes a path such as "/history/abc". */
export function navigate(path: string): void {
  window.location.hash = path
}

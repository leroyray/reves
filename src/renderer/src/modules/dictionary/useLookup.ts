import { useEffect, useState } from 'react'
import { lookUp, type Entry, type Language } from './wiktionary'

export type Lookup = { state: 'loading' } | { state: 'found'; entry: Entry } | { state: 'missing' } | { state: 'failed' }

const LOADING: Lookup = { state: 'loading' }

/** Looks in the first language, then in any others given */
export function useLookup(word: string, langs: Language[], attempt = 0): Lookup {
  const [result, setResult] = useState<{ key: string; lookup: Lookup }>({ key: '', lookup: LOADING })
  const key = `${langs.join()}:${attempt}:${word}`
  useEffect(() => {
    let cancelled = false
    void (async (): Promise<Lookup> => {
      for (const lang of langs) {
        const entry = await lookUp(word, lang)
        if (entry) return { state: 'found', entry }
      }
      return { state: 'missing' }
    })()
      .catch((): Lookup => ({ state: 'failed' }))
      .then((lookup) => !cancelled && setResult({ key, lookup }))
    return () => {
      cancelled = true
    }
  }, [key])
  // Never the previous word's answer under the new one. The same object each time, as effects watch it.
  return result.key === key ? result.lookup : LOADING
}

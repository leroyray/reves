import type { SearchKind } from '@shared/types'
import { getFileCategory } from '@shared/utils'

/** Lower case without accents, so "etre" finds "être". */
export function foldText(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
}

/** Splits a search into words and "quoted phrases". */
export function parseTerms(query: string): string[] {
  const terms = Array.from(query.matchAll(/"([^"]+)"|(\S+)/g), (m) =>
    foldText((m[1] ?? m[2]).replace(/"/g, '')).trim()
  )
  return Array.from(new Set(terms.filter(Boolean)))
}

const isWordChar = (ch: string | undefined): boolean => ch !== undefined && /[\p{L}\p{N}]/u.test(ch)

/** Counts words that start with the term: "art" finds "artist" but not "start". */
export function countMentions(folded: string, term: string): number {
  // Scripts written without spaces have no word starts to look for
  const anyPosition = !/^[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}\p{N}]/u.test(term)
  let count = 0
  let at = folded.indexOf(term)
  while (at !== -1) {
    if (anyPosition || !isWordChar(folded[at - 1])) count++
    at = folded.indexOf(term, at + term.length)
  }
  return count
}

export function kindOf(ext: string): SearchKind {
  if (ext === '.base') return 'base'
  const category = getFileCategory(ext)
  if (category === 'markdown') return 'note'
  return category === 'image' || category === 'pdf' ? category : 'other'
}

/** The first line with a match, trimmed to surround it. */
export function makeSnippet(raw: string, terms: string[]): string {
  for (const line of raw.split(/\r?\n/)) {
    const folded = foldText(line)
    const term = terms.find((t) => countMentions(folded, t) > 0)
    if (!term) continue
    const start = Math.max(0, folded.indexOf(term) - 40)
    const cut = line.slice(start, start + 150).trim()
    return `${start > 0 ? '…' : ''}${cut}`
  }
  return ''
}

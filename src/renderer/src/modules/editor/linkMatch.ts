/** Finds the names that are closest to what someone typed after [[ */

/** Where a match is, for showing it in bold. [start, end, start, end, ...] */
export type Ranges = number[]

export interface Match {
  /** Lower is closer. Everything below PATH matches the file name itself. */
  tier: number
  name: Ranges
  path: Ranges
}

export const TIER = { EXACT: 0, START: 1, WORD: 2, INSIDE: 3, ALL_WORDS: 4, TYPO: 5, TYPO_LATER: 6, PATH: 7, SCATTERED: 8 } as const

const ACCENT = /\p{M}/u

/** Lower case without accents, one character for each in the original so that positions stay right */
export function fold(text: string): string {
  let out = ''
  for (const char of text) {
    const plain = [...char.normalize('NFD')].filter((c) => !ACCENT.test(c)).join('').toLowerCase()
    out += plain.length === char.length ? plain : plain.slice(0, char.length).padEnd(char.length, '\u0001')
  }
  return out
}

const isWordStart = (text: string, at: number): boolean => at === 0 || !/[\p{L}\p{N}]/u.test(text[at - 1])

/** The best place for a word: at the start of a word if there is one */
function placeOf(text: string, word: string): number {
  const first = text.indexOf(word)
  for (let at = first; at >= 0; at = text.indexOf(word, at + 1)) if (isWordStart(text, at)) return at
  return first
}

function places(text: string, words: string[]): Ranges | null {
  const spans: Array<[number, number]> = []
  for (const word of words) {
    const at = placeOf(text, word)
    if (at < 0) return null
    spans.push([at, at + word.length])
  }
  spans.sort((a, b) => a[0] - b[0])
  const merged: Array<[number, number]> = []
  for (const span of spans) {
    const last = merged[merged.length - 1]
    if (last && span[0] <= last[1]) last[1] = Math.max(last[1], span[1])
    else merged.push(span)
  }
  return merged.flat()
}

/** Changes needed to turn the query into the start of the text. Two swapped letters count as one. */
function typosAtStart(query: string, text: string, limit: number): number {
  let before: number[] = []
  let row = Array.from({ length: text.length + 1 }, (_, i) => i)
  for (let i = 1; i <= query.length; i++) {
    const next = [i]
    for (let j = 1; j <= text.length; j++) {
      const same = query[i - 1] === text[j - 1]
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (same ? 0 : 1))
      if (i > 1 && j > 1 && query[i - 1] === text[j - 2] && query[i - 2] === text[j - 1]) next[j] = Math.min(next[j], before[j - 2] + 1)
    }
    if (Math.min(...next) > limit) return limit + 1
    before = row
    row = next
  }
  return Math.min(...row)
}

/** Where the name says almost the same, or -1 */
function typoPlace(name: string, query: string): number {
  if (query.length < 4) return -1
  const limit = query.length < 8 ? 1 : 2
  for (let at = 0; at < name.length; at++) {
    if (isWordStart(name, at) && typosAtStart(query, name.slice(at, at + query.length + limit), limit) <= limit) return at
  }
  return -1
}

function scattered(name: string, query: string): Ranges | null {
  const ranges: Ranges = []
  let at = -1
  for (const char of query) {
    if (char === ' ') continue
    at = name.indexOf(char, at + 1)
    if (at < 0) return null
    if (ranges[ranges.length - 1] === at) ranges[ranges.length - 1] = at + 1
    else ranges.push(at, at + 1)
  }
  return ranges
}

/** `query` must be folded. Null when it has nothing to do with the file. */
export function matchFile(query: string, name: string, path: string): Match | null {
  const foldedName = fold(name)
  const words = query.split(/\s+/).filter(Boolean)
  const phrase = words.join(' ')
  const foldedPath = fold(path)
  const inPath = (): Ranges => places(foldedPath, [phrase]) ?? places(foldedPath, words) ?? []
  if (!phrase) return { tier: TIER.EXACT, name: [], path: [] }

  const at = placeOf(foldedName, phrase)
  if (at >= 0) {
    const tier = foldedName === phrase ? TIER.EXACT : at === 0 ? TIER.START : isWordStart(foldedName, at) ? TIER.WORD : TIER.INSIDE
    return { tier, name: [at, at + phrase.length], path: inPath() }
  }
  const all = places(foldedName, words)
  if (all) return { tier: TIER.ALL_WORDS, name: all, path: inPath() }
  const almost = typoPlace(foldedName, phrase)
  if (almost >= 0) return { tier: almost === 0 ? TIER.TYPO : TIER.TYPO_LATER, name: [], path: inPath() }

  // The folder, or some words in the name and the others in the folder. "Books/Dune" works too.
  const parts = words.flatMap((w) => w.split('/')).filter(Boolean)
  if (parts.length > 0 && parts.every((w) => foldedName.includes(w) || foldedPath.includes(w))) {
    return {
      tier: TIER.PATH,
      name: places(foldedName, parts.filter((w) => foldedName.includes(w))) ?? [],
      path: places(foldedPath, parts.filter((w) => foldedPath.includes(w))) ?? []
    }
  }
  const loose = phrase.length > 2 ? scattered(foldedName, phrase) : null
  return loose && { tier: TIER.SCATTERED, name: loose, path: [] }
}

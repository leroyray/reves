/** Definitions from Wiktionary: English words from the English one, French words from the French one */
export type Language = 'en' | 'fr'
export const LANGUAGES: Record<Language, string> = { en: 'English', fr: 'Français' }

export interface Sense {
  text: string
  example?: string
}
export interface Entry {
  word: string
  lang: Language
  sound: string
  parts: Array<{ name: string; senses: Sense[] }>
}

const MAX_SENSES = 8

/** Highlighted text often comes with punctuation, or in French with "l'" in front */
export function cleanWord(text: string, lang: Language): string {
  const word = text
    .replace(/\s+/g, ' ')
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')
  return lang === 'fr' ? word.replace(/^(qu|[ldjmtsnc])['’](?=\p{L})/iu, '') : word
}

const textOf = (node: Node | null | undefined): string => (node?.textContent ?? '').replace(/\s+/g, ' ').trim()
// DOMParser only reads the HTML: nothing in it runs or loads
const read = (html: string): Document => new DOMParser().parseFromString(html, 'text/html')

async function fetchJson(url: string): Promise<unknown> {
  const res = await fetch(url)
  if (res.status === 404) return null
  if (!res.ok) throw new Error(`Wiktionary answered with error ${res.status}.`)
  return res.json()
}

interface EnglishPart {
  partOfSpeech: string
  definitions: Array<{ definition: string; examples?: string[] }>
}

async function english(word: string): Promise<Entry | null> {
  const data = (await fetchJson(`https://en.wiktionary.org/api/rest_v1/page/definition/${encodeURIComponent(word.replace(/ /g, '_'))}`)) as { en?: EnglishPart[] } | null
  const plain = (html: string): string => {
    const doc = read(html)
    doc.querySelectorAll('style, sup, ol, ul').forEach((el) => el.remove())
    return textOf(doc.body)
  }
  const parts = (data?.en ?? []).map((part) => ({
    name: part.partOfSpeech,
    senses: part.definitions
      .map((d) => ({ text: plain(d.definition), example: d.examples?.[0] ? plain(d.examples[0]) : undefined }))
      .filter((s) => s.text)
      .slice(0, MAX_SENSES)
  }))
  const found = parts.filter((p) => p.senses.length > 0)
  return found.length > 0 ? { word, lang: 'en', sound: '', parts: found } : null
}

async function french(word: string): Promise<Entry | null> {
  const query = new URLSearchParams({ action: 'parse', page: word, prop: 'text', format: 'json', formatversion: '2', redirects: '1', origin: '*' })
  const data = (await fetchJson(`https://fr.wiktionary.org/w/api.php?${query}`)) as { parse?: { text: string } } | null
  if (!data?.parse) return null
  const parts: Entry['parts'] = []
  let sound = ''
  let name = ''
  // One page holds the word in many languages: only the French section counts
  let el = read(data.parse.text).getElementById('Français')?.closest('.mw-heading')?.nextElementSibling
  for (; el && !el.matches('.mw-heading2'); el = el.nextElementSibling) {
    if (el.matches('.mw-heading')) name = textOf(el.querySelector('.titredef'))
    else if (name && el.tagName === 'P') sound ||= textOf(el.querySelector('.API'))
    else if (name && el.tagName === 'OL') {
      const senses = [...el.children].slice(0, MAX_SENSES).map((li) => {
        const example = textOf(li.querySelector('.example q'))
        li.querySelectorAll('ul, ol, dl, sup, style').forEach((x) => x.remove())
        return { text: textOf(li), example: example || undefined }
      })
      parts.push({ name, senses: senses.filter((s) => s.text) })
      name = ''
    }
  }
  return parts.length > 0 ? { word, lang: 'fr', sound, parts } : null
}

const known = new Map<string, Promise<Entry | null>>()

/** Null when Wiktionary has no such word in that language. Throws without internet. */
export function lookUp(text: string, lang: Language): Promise<Entry | null> {
  const word = cleanWord(text, lang)
  const key = `${lang}:${word}`
  let answer = known.get(key)
  if (!answer) {
    answer = (async () => {
      if (!word) return null
      const find = lang === 'en' ? english : french
      // "Dream" at the start of a sentence is "dream", but "Paris" stays "Paris"
      const lower = word.toLowerCase()
      return (await find(lower)) ?? (lower === word ? null : await find(word))
    })()
    known.set(key, answer)
    // A failure is tried again next time
    answer.catch(() => known.delete(key))
  }
  return answer
}

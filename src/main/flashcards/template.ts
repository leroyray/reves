import type { CardSide } from '@shared/flashcards'

/** Reads the card templates that Anki decks are made of. */

export interface TemplateInput {
  question: string
  answer: string
  fields: Record<string, string>
  /** Number of the cloze deletion to hide, or null for ordinary cards */
  cloze: number | null
  tags: string
  deck: string
  type: string
  card: string
}

const TOKEN = /\{\{([^{}]+)\}\}/g
const SOUND = /\[sound:([^\]]+)\]/gi

export function decodeEntities(text: string): string {
  const named: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' }
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code: string) => {
    if (code[0] !== '#') return named[code.toLowerCase()] ?? whole
    const n = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : Number(code.slice(1))
    return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : whole
  })
}

export const escapeHtml = (text: string): string =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

export function stripHtml(html: string): string {
  return decodeEntities(
    html
      .replace(/<!--[\s\S]*?-->/g, '')
      .replace(/<(style|script)[\s\S]*?<\/\1>/gi, '')
      .replace(/<(br|\/div|\/p|\/li)[^>]*>/gi, ' ')
      .replace(/<[^>]*>/g, '')
  )
}

/** Pictures count as text: a field with only an image is not empty */
export const stripKeepingMedia = (html: string): string =>
  stripHtml(html.replace(/<(?:img|audio|video|source|object)\b[^>]*?(?:src|data)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))[^>]*>/gi, (_, a, b, c) => ` ${a ?? b ?? c} `))

/** Anki's rule: only line breaks and empty blocks count as nothing */
const isEmpty = (html: string | undefined): boolean => !html || /^(?:[\s]|<\/?(?:br|div)\s*\/?>)*$/i.test(html)

// ---------- Cloze deletions ----------

interface Cloze {
  numbers: number[]
  parts: Array<string | Cloze>
  hint: string | null
}

function parseClozes(text: string): Array<string | Cloze> {
  const top: Array<string | Cloze> = []
  const open: Cloze[] = []
  const push = (part: string | Cloze): void => {
    if (part !== '') (open.at(-1)?.parts ?? top).push(part)
  }
  const mark = /\{\{c([\d,]+)::|\}\}/g
  let from = 0
  for (let m = mark.exec(text); m; m = mark.exec(text)) {
    if (m[1] === undefined && !open.length) continue
    push(text.slice(from, m.index))
    from = mark.lastIndex
    if (m[1] !== undefined) {
      open.push({ numbers: m[1].split(',').map(Number).filter(Boolean), parts: [], hint: null })
      continue
    }
    const done = open.pop()!
    const last = done.parts.at(-1)
    const cut = typeof last === 'string' ? last.indexOf('::') : -1
    if (typeof last === 'string' && cut >= 0) {
      done.hint = last.slice(cut + 2)
      done.parts[done.parts.length - 1] = last.slice(0, cut)
    }
    push(done)
  }
  // Never closed: shown as it was typed
  const rest = text.slice(from)
  if (open.length) {
    const raw = (c: Cloze): string => `{{c${c.numbers.join(',')}::${c.parts.map((p) => (typeof p === 'string' ? p : raw(p))).join('')}`
    top.push(open.map(raw).join('') + rest)
  } else push(rest)
  return top
}

export function clozeNumbers(text: string): number[] {
  const found = new Set<number>()
  const walk = (parts: Array<string | Cloze>): void =>
    parts.forEach((p) => {
      if (typeof p === 'string') return
      p.numbers.forEach((n) => found.add(n))
      walk(p.parts)
    })
  walk(parseClozes(text))
  return [...found].sort((a, b) => a - b)
}

/** "image-occlusion:rect:left=.1:top=.2" as the attributes a mask is drawn from */
function occlusion(text: string, state: string, number: number): string | null {
  const m = text.match(/^image-occlusion:(\w+)(?::(.*))?$/s)
  if (!m) return null
  const attrs = (m[2] ?? '').split(/(?<!\\):/).flatMap((pair) => {
    const at = pair.indexOf('=')
    const name = pair.slice(0, at).toLowerCase()
    return at > 0 && /^[a-z]+$/.test(name) ? [`data-${name}="${escapeHtml(pair.slice(at + 1).replace(/\\:/g, ':'))}"`] : []
  })
  return `<div class="${state}" data-ordinal="${number}" data-shape="${m[1]}" ${attrs.join(' ')}></div>`
}

function revealClozes(text: string, active: number, isQuestion: boolean): string {
  const render = (part: string | Cloze): string => {
    if (typeof part === 'string') return part
    const own = part.numbers.includes(active)
    const number = part.numbers[0] ?? 0
    const inner = part.parts.map(render).join('')
    const mask = occlusion(inner, own ? (isQuestion ? 'cloze' : 'cloze-highlight') : 'cloze-inactive', number)
    if (mask) return mask
    if (!own) return `<span class="cloze-inactive" data-ordinal="${number}">${inner}</span>`
    return `<span class="cloze" data-ordinal="${number}">${isQuestion ? `[${part.hint ?? '...'}]` : inner}</span>`
  }
  return parseClozes(text).map(render).join('')
}

/** Only the hidden words, for cards where they are typed */
function clozeAnswers(text: string, active: number): string {
  const found: string[] = []
  const plain = (p: string | Cloze): string => (typeof p === 'string' ? p : p.parts.map(plain).join(''))
  const walk = (parts: Array<string | Cloze>): void =>
    parts.forEach((p) => {
      if (typeof p === 'string') return
      if (p.numbers.includes(active)) found.push(plain(p))
      else walk(p.parts)
    })
  walk(parseClozes(text))
  return new Set(found).size === 1 ? found[0] : found.join(', ')
}

// ---------- Filters ----------

const FURIGANA = / ?([^ >]+?)\[(.+?)\]/g
const furigana = (text: string, to: (kanji: string, kana: string) => string): string =>
  text.replace(/&nbsp;/g, ' ').replace(FURIGANA, (whole, kanji: string, kana: string) => (kana.startsWith('sound:') ? whole : to(kanji, kana)))

function applyFilter(name: string, text: string, field: string, input: TemplateInput, isQuestion: boolean): string {
  switch (name) {
    case 'text':
      return escapeHtml(stripHtml(text))
    case 'cloze':
      return input.cloze === null ? '' : revealClozes(text, input.cloze, isQuestion)
    case 'cloze-only':
      return input.cloze === null ? '' : clozeAnswers(text, input.cloze)
    case 'hint':
      return text.trim() ? `<a class="hint" href="#" data-hint>${escapeHtml(field)}</a><div class="hint" hidden>${text}</div>` : ''
    case 'furigana':
      return furigana(text, (kanji, kana) => `<ruby><rb>${kanji}</rb><rt>${kana}</rt></ruby>`)
    case 'kanji':
      return furigana(text, (kanji) => kanji)
    case 'kana':
      return furigana(text, (_, kana) => kana)
    default:
      return text // Add-on filters that are not known show the field as it is
  }
}

// ---------- Templates ----------

function visible(template: string, has: (name: string) => boolean): string {
  let out = ''
  let from = 0
  const stack: boolean[] = []
  const shown = (): boolean => stack.every(Boolean)
  for (const m of template.matchAll(TOKEN)) {
    if (shown()) out += template.slice(from, m.index)
    from = m.index + m[0].length
    const tag = m[1].trim()
    if (tag[0] === '#') stack.push(has(tag.slice(1).trim()))
    else if (tag[0] === '^') stack.push(!has(tag.slice(1).trim()))
    else if (tag[0] === '/') stack.pop()
    else if (shown()) out += m[0]
  }
  return shown() ? out + template.slice(from) : out
}

/** Old decks can swap the braces: {{=<% %>=}} */
function standardBraces(template: string): string {
  return /^\s*\{\{=<% %>=\}\}/.test(template) ? template.replace(/^\s*\{\{=<% %>=\}\}/, '').replace(/<%/g, '{{').replace(/%>/g, '}}') : template
}

const TYPE_BOX = '\u0001type\u0001'
const FRONT_SIDE = '\u0001front\u0001'

function fill(source: string, input: TemplateInput, isQuestion: boolean): { html: string; typed: string | null } {
  const special: Record<string, string> = {
    FrontSide: isQuestion ? '' : FRONT_SIDE,
    Tags: escapeHtml(input.tags),
    Deck: escapeHtml(input.deck),
    Subdeck: escapeHtml(input.deck.split('::').at(-1) ?? ''),
    Type: escapeHtml(input.type),
    Card: escapeHtml(input.card),
    CardFlag: ''
  }
  let typed: string | null = null
  const value = (name: string): string | undefined => input.fields[name] ?? special[name]
  const has = (name: string): boolean => {
    const cloze = name.match(/^c(\d+)$/)
    if (cloze && value(name) === undefined) return input.cloze === Number(cloze[1])
    return !isEmpty(value(name))
  }
  const html = visible(standardBraces(source), has).replace(TOKEN, (_, raw: string) => {
    const tag = raw.trim()
    if (tag.startsWith('!')) return ''
    // Speech has no voice here, so its text is shown
    const parts = tag.replace(/^tts(?:-voices)?\b[^:]*:?/, '').split(':')
    const field = parts.pop()!.trim()
    const text = value(field)
    if (text === undefined) return field ? `<span class="rv-missing">{unknown field ${escapeHtml(field)}}</span>` : ''
    const filters = parts.map((p) => p.trim())
    if (filters[0] === 'type') {
      const wanted = filters.includes('cloze') && input.cloze !== null ? clozeAnswers(text, input.cloze) : text
      typed = stripHtml(wanted.replace(SOUND, '')).replace(/\s+/g, ' ').trim()
      return typed ? TYPE_BOX : ''
    }
    return filters.reverse().reduce((t, f) => applyFilter(f, t, field, input, isQuestion), text)
  })
  return { html, typed }
}

const VIDEO = /\.(mp4|webm|mkv|mov|ogv|avi|mpe?g|m4v|flv)$/i

/** Sound tags become play buttons, numbered from `first` */
function withSounds(html: string, first: number): CardSide {
  const sounds: string[] = []
  const out = html.replace(SOUND, (_, raw: string) => {
    const name = decodeEntities(raw)
    const n = first + sounds.push(name) - 1
    return VIDEO.test(name)
      ? `<video class="rv-video" data-sound="${n}" controls preload="metadata" src="${encodeURIComponent(name)}"></video>`
      : `<a class="replay-button soundLink" href="#" role="button" aria-label="Play sound" title="${escapeHtml(name)}" data-sound="${n}"><svg class="playImage" viewBox="0 0 64 64"><circle cx="32" cy="32" r="29"/><path d="M56.5 32 24 13.5v37z" transform="translate(-3 0)"/></svg></a>`
  })
  return { html: out, sounds }
}

export function renderCard(input: TemplateInput): { question: CardSide; answer: CardSide; typed: string | null } {
  const front = fill(input.question, input, true)
  const question = withSounds(encodeSources(front.html), 0)
  // The front keeps its own play buttons on the back, but only the sounds of the back play by themselves
  const back = fill(input.answer, input, false)
  const answer = withSounds(encodeSources(back.html), question.sounds.length)
  answer.html = answer.html.split(FRONT_SIDE).join(question.html.split(TYPE_BOX).join(''))
  const box = '<input id="typeans" type="text" autocomplete="off" spellcheck="false" aria-label="Type the answer">'
  return {
    question: { ...question, html: question.html.split(TYPE_BOX).join(box) },
    answer: { ...answer, html: answer.html.split(TYPE_BOX).join('<div id="typeans" data-compare></div>') },
    typed: front.typed ?? back.typed
  }
}

/** Whether the front would show anything beyond the template's own text, which is when Anki makes the card */
export function frontHasContent(template: string, fields: Record<string, string>): boolean {
  const has = (name: string): boolean => !isEmpty(fields[name])
  for (const m of visible(standardBraces(template), has).matchAll(TOKEN)) {
    const name = m[1].trim().split(':').pop()!.trim()
    if (has(name)) return true
  }
  return false
}

// ---------- Media ----------

const SRC = /(<(?:img|audio|video|source|embed|object)\b[^>]*?\b(?:src|data)\s*=\s*)("([^"]*)"|'([^']*)'|([^\s>"']+))/gi

/** The file a source points at. Anki writes names as they are, not encoded for the web. */
function nameOf(src: string): string | null {
  const text = decodeEntities(src).trim()
  return /^(https?|data|blob|file|reves-file):/i.test(text) || !text ? null : text
}

export function decodedName(name: string): string {
  try {
    return decodeURIComponent(name)
  } catch {
    return name
  }
}

/** For showing: names with # or % in them would not load as they are */
const encodeSources = (html: string): string =>
  html.replace(SRC, (whole, start: string, _quoted: string, a?: string, b?: string, c?: string) => {
    const name = nameOf(a ?? b ?? c ?? '')
    return name ? `${start}"${encodeURIComponent(name)}"` : whole
  })

export function mediaIn(html: string): string[] {
  const found: string[] = []
  for (const m of html.matchAll(SOUND)) found.push(decodeEntities(m[1]))
  for (const m of html.matchAll(SRC)) {
    const name = nameOf(m[3] ?? m[4] ?? m[5])
    if (name) found.push(name)
  }
  return found
}

export function renameMedia(html: string, names: Map<string, string>): string {
  if (!names.size) return html
  return html
    .replace(SOUND, (whole, raw: string) => {
      const to = names.get(decodeEntities(raw).normalize('NFC'))
      return to ? `[sound:${escapeHtml(to)}]` : whole
    })
    .replace(SRC, (whole, start: string, _quoted: string, a?: string, b?: string, c?: string) => {
      const name = (nameOf(a ?? b ?? c ?? '') ?? '').normalize('NFC')
      const to = names.get(name) ?? names.get(decodedName(name))
      return to ? `${start}"${escapeHtml(to)}"` : whole
    })
}

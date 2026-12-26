import { isSeq, parseDocument } from 'yaml'
import { splitFrontmatter } from '@/modules/editor/embedUtils'

export const DEFAULT_DATE_FORMAT = 'YYYY-MM-DD'
export const DEFAULT_TIME_FORMAT = 'HH:mm'

const pad = (n: number): string => String(n).padStart(2, '0')

function ordinal(n: number): string {
  const teen = n % 100 >= 11 && n % 100 <= 13
  return `${n}${teen ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th')}`
}

/** The common Moment.js codes that Obsidian uses. Text in [brackets] is kept as it is. */
export function formatDate(date: Date, format: string): string {
  const hour12 = date.getHours() % 12 || 12
  const values: Record<string, string> = {
    YYYY: String(date.getFullYear()),
    YY: pad(date.getFullYear() % 100),
    MMMM: date.toLocaleDateString('en-US', { month: 'long' }),
    MMM: date.toLocaleDateString('en-US', { month: 'short' }),
    MM: pad(date.getMonth() + 1),
    M: String(date.getMonth() + 1),
    dddd: date.toLocaleDateString('en-US', { weekday: 'long' }),
    ddd: date.toLocaleDateString('en-US', { weekday: 'short' }),
    DD: pad(date.getDate()),
    Do: ordinal(date.getDate()),
    D: String(date.getDate()),
    HH: pad(date.getHours()),
    H: String(date.getHours()),
    hh: pad(hour12),
    h: String(hour12),
    mm: pad(date.getMinutes()),
    m: String(date.getMinutes()),
    ss: pad(date.getSeconds()),
    s: String(date.getSeconds()),
    A: date.getHours() < 12 ? 'AM' : 'PM',
    a: date.getHours() < 12 ? 'am' : 'pm'
  }
  return format.replace(
    /\[([^\]]*)\]|YYYY|YY|MMMM|MMM|MM|M|dddd|ddd|DD|Do|D|HH|H|hh|h|mm|m|ss|s|A|a/g,
    (token, literal: string | undefined) => literal ?? values[token]
  )
}

/** Fills {{title}}, {{date}}, {{time}}, {{date:FORMAT}} and {{time:FORMAT}}, as Obsidian does. */
export function fillTemplate(
  template: string,
  { title, date = new Date(), dateFormat, timeFormat }: {
    title: string
    date?: Date
    dateFormat?: string
    timeFormat?: string
  }
): string {
  return template.replace(/\{\{\s*(date|time|title)\s*(?::([^}]+))?\}\}/gi, (_m, name: string, format?: string) => {
    switch (name.toLowerCase()) {
      case 'title':
        return title
      case 'time':
        // A daily note for another day still gets the time of writing
        return formatDate(new Date(), format?.trim() || timeFormat || DEFAULT_TIME_FORMAT)
      default:
        return formatDate(date, format?.trim() || dateFormat || DEFAULT_DATE_FORMAT)
    }
  })
}

const isBlank = (v: unknown): boolean =>
  v === null || v === undefined || v === '' || (Array.isArray(v) && v.length === 0)

export interface TextInsert {
  changes: Array<{ from: number; to: number; insert: string }>
  cursor: number
}

/**
 * Works out how a filled template goes into a note. Its text replaces the selection, and its
 * properties join the note's own: values you already have are kept, and lists are combined.
 */
export function planTemplateInsert(note: string, template: string, from: number, to: number): TextInsert {
  const own = splitFrontmatter(note)
  const added = splitFrontmatter(template)
  const text = template.slice(added.bodyStart)
  const start = Math.max(from, own.bodyStart)
  const end = Math.max(to, own.bodyStart)

  let header: string | null = null
  const incoming = Object.entries(added.frontmatter ?? {})
  if (incoming.length > 0) {
    if (!own.frontmatter || Object.keys(own.frontmatter).length === 0) {
      header = template.slice(0, added.bodyStart).replace(/\n?$/, '\n')
    } else {
      const raw = note.slice(0, own.bodyStart).replace(/^---[ \t]*\n/, '').replace(/\n?---[ \t]*\n?$/, '\n')
      const doc = parseDocument(raw)
      let changed = false
      for (const [key, value] of incoming) {
        const current = own.frontmatter[key]
        if (!(key in own.frontmatter) || (isBlank(current) && !isBlank(value))) {
          doc.set(key, value)
          changed = true
        } else if (Array.isArray(current) && Array.isArray(value)) {
          const list = doc.get(key, true)
          const extra = value.filter((v) => !current.includes(v))
          // Added one by one, so that a list written as [a, b] stays that way
          if (isSeq(list)) extra.forEach((v) => list.add(doc.createNode(v)))
          changed ||= extra.length > 0
        }
      }
      if (changed) header = `---\n${doc.toString({ lineWidth: 0 }).replace(/\n?$/, '\n')}---\n`
    }
  }

  const changes = [{ from: start, to: end, insert: text }]
  if (header !== null) changes.unshift({ from: 0, to: own.bodyStart, insert: header })
  return { changes, cursor: (header?.length ?? own.bodyStart) + (start - own.bodyStart) + text.length }
}

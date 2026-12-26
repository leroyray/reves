import { LINK_TARGET } from '@shared/utils'
import type { TracklistRow } from '@shared/music'

export const AUDIO_RE = /\.(mp3|wav|flac|ogg|m4a|aac|opus)$/i
const LINK_RE = new RegExp(String.raw`!?\[\[(${LINK_TARGET})(?:#[^\]|]+)?(?:\|([^\]]+))?\]\]`, 'g')
const LINK_START_RE = new RegExp(String.raw`^!?\[\[(${LINK_TARGET})`)
const IMAGE_RE = /\.(png|jpe?g|gif|webp|svg|bmp|avif)$/i

/** Text of a property: "[[Fakemink]]", a list, or plain text */
function toText(value: unknown): string {
  if (Array.isArray(value)) return value.map(toText).filter(Boolean).join(', ')
  if (value === null || value === undefined || typeof value === 'object') return ''
  return cleanCell(String(value))
}

function cleanCell(cell: string): string {
  return cell
    .replace(/\\\|/g, '|')
    .replace(LINK_RE, (_, target: string, label?: string) => label ?? target)
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, '')
    .trim()
    .replace(/^(\*{1,3}|`)(.*)\1$/, '$2')
}

/** Property names are matched without regard to case, spaces or dashes */
export function readProperty(properties: Record<string, unknown>, names: string[]): unknown {
  const flat = (s: string): string => s.toLowerCase().replace(/[\s_-]/g, '')
  for (const name of names) {
    const key = Object.keys(properties).find((k) => flat(k) === name)
    if (key && properties[key]) return properties[key]
  }
  return undefined
}

export function readDetails(properties: Record<string, unknown>): {
  artist: string
  genre: string
  language: string
} {
  return {
    artist: toText(readProperty(properties, ['artist', 'artists', 'artiste'])),
    genre: toText(readProperty(properties, ['genre', 'genres'])),
    language: toText(readProperty(properties, ['language', 'languages', 'langue']))
  }
}

/** The link in the cover property, or else the first picture embedded in the note */
export function findCover(properties: Record<string, unknown>, embeds: string[]): string | null {
  let value = readProperty(properties, ['coverimage', 'cover', 'artwork', 'albumart', 'image'])
  while (Array.isArray(value)) value = value[0]
  if (typeof value === 'string' && value.trim()) {
    const text = value.trim()
    const link = text.match(LINK_START_RE) ?? text.match(/^!\[[^\]]*\]\(([^)]+)\)$/)
    return (link?.[1] ?? text).trim()
  }
  return embeds.find((e) => IMAGE_RE.test(e)) ?? null
}

function parseTime(text: string): number | null {
  const m = text.match(/^(?:(\d{1,2}):)?(\d{1,3}):(\d{2})$/)
  return m ? Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3]) : null
}

/** Reads the first table that has a title or song column */
export function parseTracklist(lines: string[]): TracklistRow[] {
  const cellsOf = (line: string): string[] =>
    line
      .trim()
      .replace(/^\||(?<!\\)\|$/g, '')
      .split(/(?<!\\)\|/)
      .map(cleanCell)
  for (let i = 0; i + 1 < lines.length; i++) {
    if (!lines[i].includes('|') || !/^\s*\|?\s*:?-{2,}/.test(lines[i + 1])) continue
    const head = cellsOf(lines[i])
    const title = head.findIndex((h) => /^(title|song|track|titre|morceau|chanson)s?$/i.test(h))
    if (title < 0) continue
    const artist = head.findIndex((h) => /^artist(e)?s?$/i.test(h))
    const time = head.findIndex((h) => /^(time ?stamp|time|start|temps)$/i.test(h))
    const rows: TracklistRow[] = []
    const times: (number | null)[] = []
    for (let j = i + 2; j < lines.length && lines[j].includes('|'); j++) {
      const cells = cellsOf(lines[j])
      if (!cells[title]) continue
      rows.push({ title: cells[title], artist: cells[artist] ?? '' })
      times.push(parseTime(cells[time] ?? ''))
    }
    // A column of song lengths does not rise steadily, so it is not mistaken for start times
    if (rows.length > 1 && times.every((t, k) => t !== null && (k === 0 || t > times[k - 1]!))) {
      rows.forEach((row, k) => (row.start = times[k]!))
    }
    return rows
  }
  return []
}

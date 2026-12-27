import { isMap, isScalar, parse, parseDocument, stringify, type Pair } from 'yaml'
import type { VaultFile } from '@shared/types'
import { LINK_INNER } from '@shared/utils'
import { getEmbedKind, splitFrontmatter } from './embedUtils'

export type PropertyKind = 'text' | 'list' | 'number' | 'checkbox' | 'date' | 'datetime' | 'other'

export type PropertyEdit =
  | { type: 'set'; key: string; value: unknown }
  | { type: 'rename'; key: string; to: string }
  | { type: 'remove'; key: string }

const FENCED = /^---[ \t]*\n(?:([\s\S]*?)\n)?---[ \t]*(?:\n|$)/

/** True when there is something between the --- lines that is not valid */
export function hasBrokenProperties(note: string): boolean {
  if (!note.startsWith('---') || splitFrontmatter(note).frontmatter) return false
  const inner = note.replace(/\r\n/g, '\n').match(FENCED)?.[1]
  if (!inner) return false
  try {
    parse(inner)
    return false
  } catch {
    return true
  }
}

const write = (value: unknown, flow = false): string =>
  stringify(value, { lineWidth: 0, nullStr: '', flowCollectionPadding: false, collectionStyle: flow ? 'flow' : 'any' }).trimEnd()

const parsed = (yaml: string): Record<string, unknown> | null => {
  try {
    return (parse(yaml) ?? {}) as Record<string, unknown>
  } catch {
    return null
  }
}

const same = (a: Record<string, unknown> | null, b: Record<string, unknown>): boolean =>
  a !== null && JSON.stringify(Object.entries(a)) === JSON.stringify(Object.entries(b))

/**
 * Changes one property and leaves every other line exactly as it was written, comments included.
 * `note` must use \n. Gives the new text for the start of the note, up to `to`, or null when the
 * properties cannot be read.
 */
export function editProperties(note: string, edit: PropertyEdit): { to: number; insert: string } | null {
  if (hasBrokenProperties(note)) return null
  const { frontmatter, bodyStart } = splitFrontmatter(note)
  const inner = frontmatter ? (note.slice(0, bodyStart).match(FENCED)?.[1] ?? '') : ''
  const before = frontmatter ?? {}
  if (edit.type !== 'set' && !(edit.key in before)) return { to: 0, insert: '' }

  const wanted: Record<string, unknown> = Object.fromEntries(
    Object.entries(before).flatMap(([k, v]): Array<[string, unknown]> => {
      if (k !== edit.key) return [[k, v]]
      if (edit.type === 'remove') return []
      return edit.type === 'rename' ? [[edit.to, v]] : [[k, edit.value]]
    })
  )
  if (edit.type === 'set' && !(edit.key in before)) wanted[edit.key] = edit.value

  const doc = parseDocument(inner)
  const pair = isMap(doc.contents)
    ? (doc.contents.items as Pair[]).find((p) => isScalar(p.key) && String(p.key.value) === edit.key)
    : undefined
  let next: string | null = null
  if (!pair) {
    const text = inner.trimEnd()
    const line = write({ [edit.key]: edit.type === 'set' ? edit.value : null })
    next = (text ? `${text}\n${line}` : line) + (text ? inner.slice(text.length) : '')
  }
  else {
    const key = pair.key as { range?: [number, number, number] | null }
    const value = pair.value as { range?: [number, number, number] | null; flow?: boolean; items?: unknown[] } | null
    if (key.range) {
      const start = key.range[0]
      let end = Math.max(value?.range?.[1] ?? 0, inner.indexOf(':', key.range[1]) + 1)
      while (end > start && /\s/.test(inner[end - 1])) end--
      if (edit.type === 'rename') next = inner.slice(0, start) + write(edit.to) + inner.slice(key.range[1])
      else if (edit.type === 'set') {
        next = inner.slice(0, start) + write({ [edit.key]: edit.value }, Array.isArray(edit.value) && value?.flow === true && Boolean(value.items?.length)).replace(/^\{(.*)\}$/s, '$1') + inner.slice(end)
      } else {
        const line = inner.indexOf('\n', end)
        next = line < 0 ? inner.slice(0, start).trimEnd() : inner.slice(0, start) + inner.slice(line + 1)
      }
    }
  }
  if (next === null || !same(parsed(next), wanted)) {
    // Written in an unusual way: let the YAML writer do the whole block
    if (edit.type === 'set') doc.set(edit.key, edit.value)
    else if (edit.type === 'remove') doc.delete(edit.key)
    else if (pair) pair.key = doc.createNode(edit.to)
    next = doc.toString({ lineWidth: 0, nullStr: '', flowCollectionPadding: false }).trimEnd()
    if (!same(parsed(next), wanted)) return null
  }
  if (Object.keys(wanted).length === 0 && !next.trim()) return { to: bodyStart, insert: '' }
  return { to: bodyStart, insert: `---\n${next}\n---\n` }
}

/** [[link]] without quotes, which YAML reads as a list in a list */
function rawLink(value: unknown): string | null {
  if (!Array.isArray(value) || value.length !== 1 || !Array.isArray(value[0]) || value[0].length === 0) return null
  return value[0].every((v) => v === null || typeof v !== 'object') ? `[[${value[0].join(', ')}]]` : null
}

export function toText(value: unknown): string {
  if (value === null || value === undefined) return ''
  return rawLink(value) ?? (typeof value === 'object' ? JSON.stringify(value) : String(value))
}

const ALWAYS_LISTS = /^(tags|aliases|cssclasses)$/i

export function toList(key: string, value: unknown): string[] {
  if (value === null || value === undefined || value === '') return []
  if (Array.isArray(value) && rawLink(value) === null) return value.map(toText).filter(Boolean)
  const text = toText(value)
  return /^tags$/i.test(key) ? text.split(/[,\s]+/).filter(Boolean) : [text]
}

/** Null when the value is empty and says nothing about its kind */
export function kindOf(key: string, value: unknown): PropertyKind | null {
  if (ALWAYS_LISTS.test(key)) return 'list'
  if (value === null || value === undefined || value === '') return null
  if (typeof value === 'boolean') return 'checkbox'
  if (typeof value === 'number') return 'number'
  if (rawLink(value) !== null) return 'text'
  if (Array.isArray(value)) return 'list'
  if (typeof value === 'object') return 'other'
  if (/^\d{4}-\d\d-\d\d$/.test(String(value))) return 'date'
  if (/^\d{4}-\d\d-\d\d[T ]\d\d:\d\d(:\d\d)?$/.test(String(value))) return 'datetime'
  return 'text'
}

/** The value in another kind, keeping what can be kept */
export function convert(key: string, value: unknown, kind: PropertyKind): unknown {
  const text = toText(Array.isArray(value) && rawLink(value) === null ? value[0] : value)
  switch (kind) {
    case 'list':
      return toList(key, value)
    case 'checkbox':
      return /^(true|yes|1)$/i.test(text)
    case 'number':
      return text.trim() !== '' && Number.isFinite(Number(text)) ? Number(text) : null
    case 'date':
      return text.match(/^\d{4}-\d\d-\d\d/)?.[0] ?? null
    case 'datetime':
      return /^\d{4}-\d\d-\d\d/.test(text) ? `${text.slice(0, 10)}T${text.slice(11, 16) || '00:00'}` : null
    default:
      return Array.isArray(value) && rawLink(value) === null ? toList(key, value).join(', ') || null : text || null
  }
}

export const LINK_IN_TEXT = new RegExp(String.raw`!?\[\[(${LINK_INNER})\]\]|(https?:\/\/[^\s<>"]+)`, 'g')
export const isLink = (text: string): boolean => /^!?\[\[[^\n]+\]\]$/.test(text.trim())

export interface PropertyUse {
  name: string
  count: number
  kind: PropertyKind
  /** Most used first */
  values: Array<{ value: string; count: number }>
  /** What its links lead to, for offering the right files */
  links: 'media' | 'notes' | null
}

/** How the workspace uses each property, by its name in small letters */
export function propertyUses(files: VaultFile[]): Map<string, PropertyUse> {
  const found = new Map<string, { names: Map<string, number>; kinds: Map<PropertyKind, number>; values: Map<string, number>; count: number }>()
  const add = <K>(map: Map<K, number>, key: K): void => void map.set(key, (map.get(key) ?? 0) + 1)
  for (const file of files) {
    for (const [name, value] of Object.entries(file.properties)) {
      const id = name.toLowerCase()
      let use = found.get(id)
      if (!use) found.set(id, (use = { names: new Map(), kinds: new Map(), values: new Map(), count: 0 }))
      use.count++
      add(use.names, name)
      const kind = kindOf(name, value)
      if (kind) add(use.kinds, kind)
      if (kind === 'text' || kind === 'list') for (const v of toList(name, value)) add(use.values, v)
    }
  }
  const top = <K>(map: Map<K, number>): K | undefined => [...map].sort((a, b) => b[1] - a[1])[0]?.[0]
  return new Map(
    [...found].map(([id, use]) => {
      const values = [...use.values]
        .map(([value, count]) => ({ value, count }))
        .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value, undefined, { numeric: true }))
      const links = values.filter((v) => isLink(v.value))
      const media = links.filter((v) => getEmbedKind(v.value.replace(/^!?\[\[|\]\]$/g, '').split('|')[0]) !== 'note')
      return [
        id,
        {
          name: top(use.names) ?? id,
          count: use.count,
          kind: top(use.kinds) ?? 'text',
          values,
          links: links.length * 2 <= values.length ? null : media.length * 2 >= links.length ? 'media' : 'notes'
        }
      ]
    })
  )
}

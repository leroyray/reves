import { parse as parseYaml, stringify } from 'yaml'
import type { VaultFile } from '@shared/types'
import { compareValues, evaluate, expressionError, getProperty, isEmptyValue } from './baseExpression'

export type Conjunction = 'and' | 'or' | 'not'
export type FilterNode = string | { and?: FilterNode[]; or?: FilterNode[]; not?: FilterNode[] }

export interface SortRule {
  property: string
  direction: 'ASC' | 'DESC'
}

/** Unknown keys written by Obsidian are kept as they are when the file is saved. */
export interface BaseViewDef {
  type: string
  name: string
  filters?: FilterNode
  order?: string[]
  sort?: SortRule[]
  limit?: number
  image?: string
  imageFit?: string
  imageAspectRatio?: number
  cardSize?: number
  [key: string]: unknown
}

export interface BaseFile {
  filters?: FilterNode
  formulas?: Record<string, string>
  properties?: Record<string, { displayName?: string }>
  views: BaseViewDef[]
  [key: string]: unknown
}

export const FILE_PROPERTIES: Record<string, string> = {
  'file.name': 'Name',
  'file.folder': 'Folder',
  'file.ext': 'File type',
  'file.tags': 'Tags',
  'file.size': 'Size',
  'file.ctime': 'Created',
  'file.mtime': 'Modified',
  'file.path': 'Path',
  'file.links': 'Links'
}

export function parseBase(text: string): BaseFile {
  const raw: unknown = parseYaml(text)
  if (raw !== null && raw !== undefined && (typeof raw !== 'object' || Array.isArray(raw))) {
    throw new Error('This is not a valid .base file.')
  }
  const base = (raw ?? {}) as Partial<BaseFile>
  const views = Array.isArray(base.views) ? base.views.filter((v) => v && typeof v === 'object') : []
  return {
    ...base,
    views: views.length
      ? views.map((v, i) => ({ ...v, type: v.type ?? 'table', name: v.name ?? `View ${i + 1}` }))
      : [{ type: 'table', name: 'Table' }]
  }
}

export function serializeBase(base: BaseFile): string {
  return stringify(base, { lineWidth: 0 })
}

/** Obsidian writes note properties as "author" or "note.author". Use one form for comparing. */
export function normalizeId(id: string): string {
  return /^(file|note|formula)\./.test(id) ? id : `note.${id}`
}

export function propertyLabel(id: string, base: BaseFile): string {
  const norm = normalizeId(id)
  const custom = base.properties?.[id]?.displayName ?? base.properties?.[norm]?.displayName
  return custom || FILE_PROPERTIES[norm] || norm.replace(/^(note|formula|file)\./, '')
}

export function filterErrors(node: FilterNode | undefined): string[] {
  if (!node) return []
  if (typeof node === 'string') {
    const err = expressionError(node)
    return err ? [`${node}: ${err}`] : []
  }
  return [...(node.and ?? []), ...(node.or ?? []), ...(node.not ?? [])].flatMap(filterErrors)
}

function matches(node: FilterNode | undefined, file: VaultFile, base: BaseFile): boolean {
  if (!node) return true
  if (typeof node === 'string') {
    if (!node.trim()) return true
    try {
      const v = evaluate(node, { file, formulas: base.formulas ?? {} })
      return !isEmptyValue(v) && Boolean(v)
    } catch {
      return false
    }
  }
  const test = (n: FilterNode): boolean => matches(n, file, base)
  return (
    (node.and ?? []).every(test) &&
    (!node.or?.length || node.or.some(test)) &&
    !(node.not ?? []).some(test)
  )
}

export function queryBase(base: BaseFile, view: BaseViewDef, files: VaultFile[]): VaultFile[] {
  const formulas = base.formulas ?? {}
  const rows = files.filter((f) => matches(base.filters, f, base) && matches(view.filters, f, base))
  const rules = view.sort?.length ? view.sort : [{ property: 'file.name', direction: 'ASC' }]
  rows.sort((a, b) => {
    for (const rule of rules) {
      const x = getProperty(rule.property, { file: a, formulas })
      const y = getProperty(rule.property, { file: b, formulas })
      // Blank values stay last in both directions
      if (isEmptyValue(x) !== isEmptyValue(y)) return isEmptyValue(x) ? 1 : -1
      const c = compareValues(x, y)
      if (c) return String(rule.direction).toUpperCase() === 'DESC' ? -c : c
    }
    return 0
  })
  return view.limit && view.limit > 0 ? rows.slice(0, view.limit) : rows
}

/* ---- Filter rows: a friendly form of the most common expressions ---- */

export interface FilterRow {
  property: string
  op: string
  value: string
}

export const FILTER_OPS: { id: string; label: string; noValue?: boolean; only?: string }[] = [
  { id: '==', label: 'is' },
  { id: '!=', label: 'is not' },
  { id: 'contains', label: 'contains' },
  { id: '!contains', label: 'does not contain' },
  { id: 'startsWith', label: 'starts with' },
  { id: 'endsWith', label: 'ends with' },
  { id: '>', label: 'is more than' },
  { id: '>=', label: 'is at least' },
  { id: '<', label: 'is less than' },
  { id: '<=', label: 'is at most' },
  { id: 'isEmpty', label: 'is empty', noValue: true },
  { id: '!isEmpty', label: 'is not empty', noValue: true },
  { id: 'inFolder', label: 'is in or under', only: 'file.folder' },
  { id: '!inFolder', label: 'is not in or under', only: 'file.folder' },
  { id: 'hasTag', label: 'has tag', only: 'file.tags' },
  { id: '!hasTag', label: 'does not have tag', only: 'file.tags' }
]

const SIMPLE_NAME = /^[\p{L}_$][\p{L}\p{N}_$]*$/u

function idToExpression(id: string): string {
  const norm = normalizeId(id)
  const dot = norm.indexOf('.')
  const [scope, key] = [norm.slice(0, dot), norm.slice(dot + 1)]
  if (!SIMPLE_NAME.test(key)) return `${scope}[${JSON.stringify(key)}]`
  const reserved = ['file', 'note', 'formula', 'true', 'false', 'null', 'this']
  return scope === 'note' && !reserved.includes(key) ? key : `${scope}.${key}`
}

export function rowToExpression({ property, op, value }: FilterRow): string {
  const target = idToExpression(property)
  const literal = /^(-?\d+(\.\d+)?|true|false)$/.test(value) ? value : JSON.stringify(value)
  const not = op.startsWith('!') && op !== '!=' ? '!' : ''
  const name = not ? op.slice(1) : op
  if (name === 'inFolder' || name === 'hasTag') return `${not}file.${name}(${JSON.stringify(value)})`
  if (name === 'isEmpty') return `${not}${target}.isEmpty()`
  if (SIMPLE_NAME.test(name)) return `${not}${target}.${name}(${JSON.stringify(value)})`
  return `${target} ${op} ${literal}`
}

/** Returns null for expressions the row editor cannot show; those are edited as text. */
export function expressionToRow(src: string): FilterRow | null {
  const text = src.trim()
  const unquote = (s: string): string | null => {
    if (/^(-?\d+(\.\d+)?|true|false)$/.test(s)) return s
    const m = s.match(/^"((?:\\.|[^"\\])*)"$/) ?? s.match(/^'((?:\\.|[^'\\])*)'$/)
    return m ? m[1].replace(/\\(.)/g, '$1') : null
  }
  const special = text.match(/^(!?)\s*file\.(inFolder|hasTag)\((.*)\)$/)
  if (special) {
    const value = unquote(special[3].trim())
    if (value === null) return null
    const property = special[2] === 'inFolder' ? 'file.folder' : 'file.tags'
    return { property, op: special[1] + special[2], value }
  }
  const target =
    '((?:file|note|formula)\\["(?:\\\\.|[^"\\\\])*"\\]|(?:(?:file|note|formula)\\.)?[\\p{L}_$][\\p{L}\\p{N}_$]*)'
  const toId = (t: string): string => {
    const m = t.match(/^(\w+)\["(.*)"\]$/)
    return m ? `${m[1]}.${m[2].replace(/\\(.)/g, '$1')}` : normalizeId(t)
  }
  const method = text.match(
    new RegExp(`^(!?)\\s*${target}\\.(contains|startsWith|endsWith|isEmpty)\\((.*)\\)$`, 'u')
  )
  if (method) {
    const op = method[1] + method[3]
    const value = method[3] === 'isEmpty' ? '' : unquote(method[4].trim())
    if (value === null || !FILTER_OPS.some((o) => o.id === op)) return null
    return { property: toId(method[2]), op, value }
  }
  const compare = text.match(new RegExp(`^${target}\\s*(==|!=|>=|<=|>|<)\\s*(.+)$`, 'u'))
  const value = compare && unquote(compare[3].trim())
  if (!compare || value === null) return null
  return { property: toId(compare[1]), op: compare[2], value }
}

/** Views a filter as one flat group. Nested groups stay inside it untouched. */
export function toGroup(node: FilterNode | undefined): { conj: Conjunction; items: FilterNode[] } {
  if (!node) return { conj: 'and', items: [] }
  if (typeof node === 'string') return { conj: 'and', items: [node] }
  const used = (['and', 'or', 'not'] as const).filter((k) => node[k])
  if (used.length > 1) return { conj: 'and', items: used.map((k) => ({ [k]: node[k] })) }
  const conj = used[0] ?? 'and'
  return { conj, items: node[conj] ?? [] }
}

export function fromGroup(conj: Conjunction, items: FilterNode[]): FilterNode | undefined {
  return items.length ? { [conj]: items } : undefined
}

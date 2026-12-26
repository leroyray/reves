import { LINK_INNER } from '@shared/utils'
import type { VaultFile } from '@shared/types'

/*
 * Evaluates the expressions Obsidian stores in .base files, such as
 *   file.inFolder("Books") && rating >= 4
 * The source is parsed to a tree and interpreted, so a file can never run code.
 */

type Node =
  | { t: 'lit'; v: unknown }
  | { t: 'list'; items: Node[] }
  | { t: 'id'; name: string }
  | { t: 'get'; obj: Node; key: Node }
  | { t: 'call'; fn: Node; args: Node[] }
  | { t: 'un'; op: string; a: Node }
  | { t: 'bin'; op: string; a: Node; b: Node }

interface Token {
  kind: 'num' | 'str' | 'id' | 'op' | 'end'
  v: string
}

const TOKEN_RE =
  /\s*(?:(\d+(?:\.\d+)?)|"((?:\\.|[^"\\])*)"|'((?:\\.|[^'\\])*)'|([\p{L}_$][\p{L}\p{N}_$]*)|(&&|\|\||[=!<>]=|[-+*/%!<>().,[\]]))/uy

function tokenize(src: string): Token[] {
  const tokens: Token[] = []
  const end = src.trimEnd().length
  TOKEN_RE.lastIndex = 0
  while (TOKEN_RE.lastIndex < end) {
    const at = TOKEN_RE.lastIndex
    const m = TOKEN_RE.exec(src)
    if (!m) throw new Error(`Unexpected "${src.slice(at).trim().slice(0, 12)}"`)
    const str = m[2] ?? m[3]
    if (m[1] !== undefined) tokens.push({ kind: 'num', v: m[1] })
    else if (str !== undefined) tokens.push({ kind: 'str', v: str.replace(/\\(.)/g, '$1') })
    else if (m[4] !== undefined) tokens.push({ kind: 'id', v: m[4] })
    else tokens.push({ kind: 'op', v: m[5] })
  }
  tokens.push({ kind: 'end', v: 'end of expression' })
  return tokens
}

const LEVELS = [['||'], ['&&'], ['==', '!='], ['<', '>', '<=', '>='], ['+', '-'], ['*', '/', '%']]

function parse(src: string): Node {
  const tokens = tokenize(src)
  let i = 0
  const isOp = (v: string): boolean => tokens[i].kind === 'op' && tokens[i].v === v
  const expect = (v: string): void => {
    if (!isOp(v)) throw new Error(`Expected "${v}" but found "${tokens[i].v}"`)
    i++
  }
  const listUntil = (close: string): Node[] => {
    const items: Node[] = []
    while (!isOp(close)) {
      items.push(binary(0))
      if (!isOp(close)) expect(',')
    }
    i++
    return items
  }
  const binary = (level: number): Node => {
    if (level === LEVELS.length) return unary()
    let a = binary(level + 1)
    while (tokens[i].kind === 'op' && LEVELS[level].includes(tokens[i].v)) {
      const op = tokens[i++].v
      a = { t: 'bin', op, a, b: binary(level + 1) }
    }
    return a
  }
  const unary = (): Node => {
    if (isOp('!') || isOp('-')) return { t: 'un', op: tokens[i++].v, a: unary() }
    return postfix()
  }
  const postfix = (): Node => {
    let node = primary()
    for (;;) {
      if (isOp('.')) {
        i++
        const name = tokens[i++]
        if (name.kind !== 'id') throw new Error(`Expected a name after "."`)
        node = { t: 'get', obj: node, key: { t: 'lit', v: name.v } }
      } else if (isOp('[')) {
        i++
        const key = binary(0)
        expect(']')
        node = { t: 'get', obj: node, key }
      } else if (isOp('(')) {
        i++
        node = { t: 'call', fn: node, args: listUntil(')') }
      } else return node
    }
  }
  const primary = (): Node => {
    const tok = tokens[i++]
    if (tok.kind === 'num') return { t: 'lit', v: Number(tok.v) }
    if (tok.kind === 'str') return { t: 'lit', v: tok.v }
    if (tok.kind === 'id') {
      if (tok.v === 'true' || tok.v === 'false') return { t: 'lit', v: tok.v === 'true' }
      if (tok.v === 'null') return { t: 'lit', v: null }
      return { t: 'id', name: tok.v }
    }
    if (tok.kind === 'op' && tok.v === '(') {
      const inner = binary(0)
      expect(')')
      return inner
    }
    if (tok.kind === 'op' && tok.v === '[') return { t: 'list', items: listUntil(']') }
    throw new Error(`Unexpected "${tok.v}"`)
  }
  const tree = binary(0)
  if (tokens[i].kind !== 'end') throw new Error(`Unexpected "${tokens[i].v}"`)
  return tree
}

const parsed = new Map<string, Node | Error>()
function parseCached(src: string): Node {
  let hit = parsed.get(src)
  if (!hit) {
    try {
      hit = parse(src)
    } catch (err) {
      hit = err instanceof Error ? err : new Error(String(err))
    }
    parsed.set(src, hit)
  }
  if (hit instanceof Error) throw hit
  return hit
}

export function expressionError(src: string): string | null {
  try {
    parseCached(src)
    return null
  } catch (err) {
    return (err as Error).message
  }
}

export interface EvalContext {
  file: VaultFile
  formulas: Record<string, string>
  depth?: number
}

/** "[[Folder/Note|Alias]]" compares equal to "Folder/Note". */
const LINK_RE = new RegExp(String.raw`^\[\[(${LINK_INNER})\]\]$`)
const unlink = (s: string): string => s.match(LINK_RE)?.[1].split('|')[0] ?? s

export function isEmptyValue(v: unknown): boolean {
  return v === null || v === undefined || v === '' || (Array.isArray(v) && v.length === 0)
}

export function toDate(v: unknown): Date | null {
  if (v instanceof Date) return v
  if (typeof v === 'number') return new Date(v)
  if (typeof v !== 'string' || !/^\d{4}-\d{2}/.test(v)) return null
  // Date-only strings mean local midnight, not UTC
  const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(v) ? `${v}T00:00:00` : v)
  return Number.isNaN(d.getTime()) ? null : d
}

function equal(a: unknown, b: unknown): boolean {
  if (isEmptyValue(a) || isEmptyValue(b)) return isEmptyValue(a) && isEmptyValue(b)
  if (a instanceof Date || b instanceof Date) return toDate(a)?.getTime() === toDate(b)?.getTime()
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((x, i) => equal(x, b[i]))
  }
  return unlink(String(a)) === unlink(String(b))
}

export function compareValues(a: unknown, b: unknown): number {
  if (a instanceof Date || b instanceof Date) {
    return (toDate(a)?.getTime() ?? 0) - (toDate(b)?.getTime() ?? 0)
  }
  if (typeof a === 'number' && typeof b === 'number') return a - b
  const text = (v: unknown): string => (Array.isArray(v) ? v.join(', ') : unlink(String(v ?? '')))
  return text(a).localeCompare(text(b), undefined, { numeric: true, sensitivity: 'base' })
}

const UNIT_MS: Record<string, number> = {
  s: 1e3, m: 6e4, h: 36e5, d: 864e5, w: 6048e5, M: 2592e6, y: 31536e6
}
function durationMs(v: unknown): number | null {
  if (typeof v === 'number') return v
  const m = typeof v === 'string' ? v.trim().match(/^(-?\d+(?:\.\d+)?)\s*([a-zA-Z]+)$/) : null
  if (!m) return null
  const unit = m[2] === 'M' || /^mo/i.test(m[2]) ? 'M' : m[2][0].toLowerCase()
  return unit in UNIT_MS ? Number(m[1]) * UNIT_MS[unit] : null
}

function arithmetic(op: string, a: unknown, b: unknown): unknown {
  if (a instanceof Date && (op === '+' || op === '-')) {
    if (b instanceof Date) return a.getTime() - b.getTime()
    const ms = durationMs(b)
    return ms === null ? null : new Date(a.getTime() + (op === '+' ? ms : -ms))
  }
  if (op === '+' && (typeof a === 'string' || typeof b === 'string')) {
    return `${a ?? ''}${b ?? ''}`
  }
  if (isEmptyValue(a) || isEmptyValue(b)) return null
  const [x, y] = [Number(a), Number(b)]
  return op === '+' ? x + y : op === '-' ? x - y : op === '*' ? x * y : op === '/' ? x / y : x % y
}

const lower = (v: unknown): string => String(v ?? '').toLowerCase()
const cleanFolder = (v: unknown): string => String(v ?? '').replace(/^\/+|\/+$/g, '')

function contains(target: unknown, needle: unknown): boolean {
  if (Array.isArray(target)) return target.some((x) => equal(x, needle))
  return !isEmptyValue(target) && lower(target).includes(lower(needle))
}

function fileField(file: VaultFile, key: string): unknown {
  switch (key) {
    case 'name': return file.name
    case 'basename': return file.stem
    case 'path': return file.relativePath
    case 'folder': return file.folder
    case 'ext': return file.ext
    case 'size': return file.size
    case 'ctime': return new Date(file.createdAt)
    case 'mtime': return new Date(file.modifiedAt)
    case 'tags': return file.tags
    case 'links': return file.links
    case 'properties': return file.properties
    default: return null
  }
}

/** Reads a property by its .base id: "file.name", "formula.x", "note.cover image" or "author". */
export function getProperty(id: string, ctx: EvalContext): unknown {
  if (id.startsWith('file.')) return fileField(ctx.file, id.slice(5))
  if (id.startsWith('formula.')) {
    const src = ctx.formulas[id.slice(8)]
    const depth = (ctx.depth ?? 0) + 1
    if (!src || depth > 10) return null // Unknown, or formulas that refer to each other
    try {
      return run(parseCached(src), { ...ctx, depth })
    } catch {
      return null
    }
  }
  const { properties } = ctx.file
  const key = id.startsWith('note.') ? id.slice(5) : id
  return Object.hasOwn(properties, key) ? properties[key] : null
}

function callMethod(target: unknown, name: string, args: unknown[], ctx: EvalContext): unknown {
  if (target === ctx.file) {
    switch (name) {
      case 'hasTag':
        return args.some((a) => {
          const tag = lower(a).replace(/^#/, '')
          return ctx.file.tags.some((t) => lower(t) === tag || lower(t).startsWith(`${tag}/`))
        })
      case 'inFolder': {
        const folder = cleanFolder(args[0])
        const own = ctx.file.folder
        return !folder || own === folder || own.startsWith(`${folder}/`)
      }
      case 'hasProperty': return Object.hasOwn(ctx.file.properties, String(args[0]))
      case 'hasLink': {
        const wanted = lower(unlink(String(args[0]))).replace(/\.md$/, '')
        return ctx.file.links.some((l) => lower(l) === wanted || lower(l).endsWith(`/${wanted}`))
      }
    }
  }
  switch (name) {
    case 'isEmpty': return isEmptyValue(target)
    case 'isTruthy': return !isEmptyValue(target) && Boolean(target)
    case 'contains': return contains(target, args[0])
    case 'containsAny': return args.some((a) => contains(target, a))
    case 'containsAll': return args.every((a) => contains(target, a))
    case 'toString': return isEmptyValue(target) ? '' : String(target)
  }
  if (isEmptyValue(target)) return null
  if (target instanceof Date) {
    if (name === 'date') return new Date(target.getFullYear(), target.getMonth(), target.getDate())
    if (name === 'format') return formatDate(target, String(args[0]))
  }
  if (typeof target === 'number') {
    if (name === 'round') {
      const p = 10 ** Number(args[0] ?? 0)
      return Math.round(target * p) / p
    }
    if (name === 'toFixed') return target.toFixed(Math.min(20, Math.max(0, Number(args[0] ?? 0))))
    if (name === 'floor') return Math.floor(target)
    if (name === 'ceil') return Math.ceil(target)
    if (name === 'abs') return Math.abs(target)
  }
  if (Array.isArray(target)) {
    if (name === 'join') return target.join(String(args[0] ?? ', '))
    if (name === 'sort') return [...target].sort(compareValues)
    if (name === 'reverse') return [...target].reverse()
    if (name === 'unique') return Array.from(new Set(target))
    if (name === 'slice') return target.slice(Number(args[0] ?? 0), args[1] as number | undefined)
  }
  const s = String(target)
  switch (name) {
    case 'startsWith': return lower(s).startsWith(lower(args[0]))
    case 'endsWith': return lower(s).endsWith(lower(args[0]))
    case 'lower': return s.toLowerCase()
    case 'upper': return s.toUpperCase()
    case 'title': return s.replace(/(^|\s)\p{L}/gu, (c) => c.toUpperCase())
    case 'trim': return s.trim()
    case 'replace': return s.split(String(args[0])).join(String(args[1] ?? ''))
    case 'split': return s.split(String(args[0]))
    case 'slice': return s.slice(Number(args[0] ?? 0), args[1] as number | undefined)
  }
  throw new Error(`"${name}()" is not supported`)
}

function formatDate(d: Date, pattern: string): string {
  const pad = (n: number, size = 2): string => String(n).padStart(size, '0')
  const parts: Record<string, string> = {
    YYYY: String(d.getFullYear()),
    MMMM: d.toLocaleString(undefined, { month: 'long' }),
    MMM: d.toLocaleString(undefined, { month: 'short' }),
    MM: pad(d.getMonth() + 1),
    DD: pad(d.getDate()),
    HH: pad(d.getHours()),
    mm: pad(d.getMinutes()),
    ss: pad(d.getSeconds())
  }
  return pattern.replace(/YYYY|MMMM|MMM|MM|DD|HH|mm|ss/g, (k) => parts[k])
}

function callGlobal(name: string, args: Node[], ctx: EvalContext): unknown {
  if (name === 'if') {
    const cond = run(args[0], ctx)
    const branch = !isEmptyValue(cond) && cond ? args[1] : args[2]
    return branch ? run(branch, ctx) : null
  }
  const v = args.map((a) => run(a, ctx))
  switch (name) {
    case 'now': return new Date()
    case 'today': return new Date(new Date().setHours(0, 0, 0, 0))
    case 'date': return toDate(v[0])
    case 'number': return Number(v[0])
    case 'list': return Array.isArray(v[0]) ? v[0] : isEmptyValue(v[0]) ? [] : [v[0]]
    case 'link': return `[[${v[0]}${v[1] ? `|${v[1]}` : ''}]]`
    case 'min': return Math.min(...v.map(Number))
    case 'max': return Math.max(...v.map(Number))
  }
  throw new Error(`"${name}()" is not supported`)
}

function run(node: Node, ctx: EvalContext): unknown {
  switch (node.t) {
    case 'lit': return node.v
    case 'list': return node.items.map((n) => run(n, ctx))
    case 'id':
      if (node.name === 'file') return ctx.file
      if (node.name === 'note') return ctx.file.properties
      return getProperty(`note.${node.name}`, ctx)
    case 'get': {
      const key = String(run(node.key, ctx))
      if (node.obj.t === 'id' && ['file', 'note', 'formula'].includes(node.obj.name)) {
        return getProperty(`${node.obj.name}.${key}`, ctx)
      }
      const obj = run(node.obj, ctx)
      if (isEmptyValue(obj)) return key === 'length' ? 0 : null
      if (obj instanceof Date) {
        const fields: Record<string, number> = {
          year: obj.getFullYear(), month: obj.getMonth() + 1, day: obj.getDate(),
          hour: obj.getHours(), minute: obj.getMinutes(), second: obj.getSeconds()
        }
        return fields[key] ?? null
      }
      if (key === 'length') return Array.isArray(obj) ? obj.length : String(obj).length
      return typeof obj === 'object' && Object.hasOwn(obj as object, key)
        ? (obj as Record<string, unknown>)[key]
        : null
    }
    case 'call': {
      if (node.fn.t === 'id') return callGlobal(node.fn.name, node.args, ctx)
      if (node.fn.t !== 'get') throw new Error('That cannot be called')
      const target = run(node.fn.obj, ctx)
      const args = node.args.map((a) => run(a, ctx))
      return callMethod(target, String(run(node.fn.key, ctx)), args, ctx)
    }
    case 'un': {
      const a = run(node.a, ctx)
      return node.op === '!' ? isEmptyValue(a) || !a : -Number(a)
    }
    case 'bin': {
      const truthy = (v: unknown): boolean => !isEmptyValue(v) && Boolean(v)
      if (node.op === '&&') return truthy(run(node.a, ctx)) && truthy(run(node.b, ctx))
      if (node.op === '||') return truthy(run(node.a, ctx)) || truthy(run(node.b, ctx))
      const a = run(node.a, ctx)
      const b = run(node.b, ctx)
      if (node.op === '==') return equal(a, b)
      if (node.op === '!=') return !equal(a, b)
      if (/[<>]/.test(node.op)) {
        if (isEmptyValue(a) || isEmptyValue(b)) return false
        const c = compareValues(a, b)
        return node.op === '<' ? c < 0 : node.op === '>' ? c > 0 : node.op === '<=' ? c <= 0 : c >= 0
      }
      return arithmetic(node.op, a, b)
    }
  }
}

export function evaluate(src: string, ctx: EvalContext): unknown {
  return run(parseCached(src), ctx)
}

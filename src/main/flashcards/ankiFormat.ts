import { DatabaseSync } from 'node:sqlite'
import type { Preset } from '@shared/flashcards'

/**
 * The layout of an Anki collection. Rêves keeps the plain variant that every Anki version reads,
 * where note types, decks and options are JSON; newer packages are turned into it when they are read.
 */

export interface Model {
  id: number
  name: string
  /** 0 ordinary, 1 cloze */
  type: number
  mod: number
  usn: number
  sortf: number
  did: number | null
  css: string
  latexPre: string
  latexPost: string
  latexsvg?: boolean
  req?: unknown[]
  tags?: string[]
  vers?: unknown[]
  originalId?: number | null
  originalStockKind?: number
  flds: Array<{ name: string; ord: number; sticky: boolean; rtl: boolean; font: string; size: number; [key: string]: unknown }>
  tmpls: Array<{ name: string; ord: number; qfmt: string; afmt: string; bqfmt: string; bafmt: string; did: number | null; [key: string]: unknown }>
}

export interface Deck {
  id: number
  name: string
  mod: number
  usn: number
  desc: string
  dyn: number
  conf: number
  collapsed: boolean
  browserCollapsed?: boolean
  extendNew: number
  extendRev: number
  newToday: [number, number]
  revToday: [number, number]
  lrnToday: [number, number]
  timeToday: [number, number]
  newLimit?: number | null
  reviewLimit?: number | null
  newLimitToday?: { limit: number; today: number } | null
  reviewLimitToday?: { limit: number; today: number } | null
  [key: string]: unknown
}

export interface DeckConf {
  id: number
  name: string
  mod: number
  usn: number
  maxTaken: number
  autoplay: boolean
  timer: number
  replayq: boolean
  dyn: boolean
  newMix?: number
  new: { delays: number[]; ints: number[]; initialFactor: number; order: number; perDay: number; bury: boolean; [key: string]: unknown }
  rev: { perDay: number; ease4: number; hardFactor: number; ivlFct: number; maxIvl: number; bury: boolean; [key: string]: unknown }
  lapse: { delays: number[]; mult: number; minInt: number; leechFails: number; leechAction: number; [key: string]: unknown }
  [key: string]: unknown
}

export interface Book {
  crt: number
  conf: Record<string, unknown>
  models: Record<string, Model>
  decks: Record<string, Deck>
  dconf: Record<string, DeckConf>
}

export const TABLES = `
CREATE TABLE col (id integer PRIMARY KEY, crt integer NOT NULL, mod integer NOT NULL, scm integer NOT NULL, ver integer NOT NULL, dty integer NOT NULL, usn integer NOT NULL, ls integer NOT NULL, conf text NOT NULL, models text NOT NULL, decks text NOT NULL, dconf text NOT NULL, tags text NOT NULL);
CREATE TABLE notes (id integer PRIMARY KEY, guid text NOT NULL, mid integer NOT NULL, mod integer NOT NULL, usn integer NOT NULL, tags text NOT NULL, flds text NOT NULL, sfld integer NOT NULL, csum integer NOT NULL, flags integer NOT NULL, data text NOT NULL);
CREATE TABLE cards (id integer PRIMARY KEY, nid integer NOT NULL, did integer NOT NULL, ord integer NOT NULL, mod integer NOT NULL, usn integer NOT NULL, type integer NOT NULL, queue integer NOT NULL, due integer NOT NULL, ivl integer NOT NULL, factor integer NOT NULL, reps integer NOT NULL, lapses integer NOT NULL, left integer NOT NULL, odue integer NOT NULL, odid integer NOT NULL, flags integer NOT NULL, data text NOT NULL);
CREATE TABLE revlog (id integer PRIMARY KEY, cid integer NOT NULL, usn integer NOT NULL, ease integer NOT NULL, ivl integer NOT NULL, lastIvl integer NOT NULL, factor integer NOT NULL, time integer NOT NULL, type integer NOT NULL);
CREATE TABLE graves (usn integer NOT NULL, oid integer NOT NULL, type integer NOT NULL);
CREATE INDEX ix_notes_usn ON notes (usn);
CREATE INDEX ix_cards_usn ON cards (usn);
CREATE INDEX ix_revlog_usn ON revlog (usn);
CREATE INDEX ix_cards_nid ON cards (nid);
CREATE INDEX ix_cards_sched ON cards (did, queue, due);
CREATE INDEX ix_revlog_cid ON revlog (cid);
CREATE INDEX ix_notes_csum ON notes (csum);`

const CARD_CSS = `.card {
    font-family: arial;
    font-size: 20px;
    line-height: 1.5;
    text-align: center;
    color: black;
    background-color: white;
}
`
const CLOZE_CSS = `.cloze {
    font-weight: bold;
    color: blue;
}
.nightMode .cloze {
    color: lightblue;
}
`
const LATEX_PRE = '\\documentclass[12pt]{article}\n\\special{papersize=3in,5in}\n\\usepackage[utf8]{inputenc}\n\\usepackage{amssymb,amsmath}\n\\pagestyle{empty}\n\\setlength{\\parindent}{0in}\n\\begin{document}\n'

type Side = [name: string, front: string, back: string]

function newModel(id: number, name: string, type: number, fields: string[], sides: Side[]): Model {
  return {
    id, name, type, mod: 0, usn: -1, sortf: 0, did: null, tags: [], vers: [],
    css: type === 1 ? CARD_CSS + CLOZE_CSS : CARD_CSS,
    latexPre: LATEX_PRE, latexPost: '\\end{document}', latexsvg: false,
    req: type === 1 ? undefined : sides.map(([, front], ord) => [ord, 'any', [fields.findIndex((f) => front.includes(`{{${f}}}`))]]),
    flds: fields.map((f, ord) => ({ name: f, ord, sticky: false, rtl: false, font: 'Arial', size: 20, media: [] })),
    tmpls: sides.map(([side, qfmt, afmt], ord) => ({ name: side, ord, qfmt, afmt, bqfmt: '', bafmt: '', did: null }))
  }
}

export function newBook(nowMs: number): Book {
  const day = new Date(nowMs)
  if (day.getHours() < 4) day.setDate(day.getDate() - 1)
  day.setHours(4, 0, 0, 0)
  const back = (field: string): string => `{{FrontSide}}\n\n<hr id=answer>\n\n{{${field}}}`
  const models = [
    newModel(nowMs, 'Basic', 0, ['Front', 'Back'], [['Card 1', '{{Front}}', back('Back')]]),
    newModel(nowMs + 1, 'Basic (and reversed card)', 0, ['Front', 'Back'], [['Card 1', '{{Front}}', back('Back')], ['Card 2', '{{Back}}', back('Front')]]),
    newModel(nowMs + 2, 'Basic (type in the answer)', 0, ['Front', 'Back'], [['Card 1', '{{Front}}\n\n{{type:Back}}', '{{Front}}\n\n<hr id=answer>\n\n{{type:Back}}']]),
    newModel(nowMs + 3, 'Cloze', 1, ['Text', 'Back Extra'], [['Cloze', '{{cloze:Text}}', '{{cloze:Text}}<br>\n{{Back Extra}}']])
  ]
  return {
    crt: Math.floor(day.getTime() / 1000),
    conf: { nextPos: 1, schedVer: 2, sched2021: true, curDeck: 1, activeDecks: [1], curModel: nowMs, newSpread: 0, collapseTime: 1200, timeLim: 0, estTimes: true, dueCounts: true, sortType: 'noteFld', sortBackwards: false, addToCur: true, dayLearnFirst: false, creationOffset: new Date(nowMs).getTimezoneOffset(), rollover: 4 },
    models: Object.fromEntries(models.map((m) => [m.id, m])),
    decks: { 1: newDeck(1, 'Default', 1) },
    dconf: { 1: newConf(1, 'Default') }
  }
}

export const newDeck = (id: number, name: string, conf: number): Deck => ({
  id, name, conf, mod: Math.floor(Date.now() / 1000), usn: -1, desc: '', dyn: 0, collapsed: false, browserCollapsed: false, extendNew: 0, extendRev: 0,
  newToday: [0, 0], revToday: [0, 0], lrnToday: [0, 0], timeToday: [0, 0]
})

export const newConf = (id: number, name: string): DeckConf => ({
  id, name, mod: Math.floor(Date.now() / 1000), usn: -1, maxTaken: 60, autoplay: true, timer: 0, replayq: true, dyn: false, newMix: 0,
  new: { bury: false, delays: [1, 10], initialFactor: 2500, ints: [1, 4, 0], order: 1, perDay: 20 },
  rev: { bury: false, ease4: 1.3, ivlFct: 1, maxIvl: 36500, perDay: 200, hardFactor: 1.2 },
  lapse: { delays: [10], leechAction: 1, leechFails: 8, minInt: 1, mult: 0 }
})

const num = (value: unknown, or: number, min = 0, max = 9999): number => Math.min(max, Math.max(min, typeof value === 'number' && Number.isFinite(value) ? value : or))
/** Intervals in whole days */
const wholeDays = (value: unknown, or: number): number => Math.round(num(value, or, 1, 36500))

export function toPreset(c: DeckConf): Preset {
  const steps = (list: unknown): number[] => (Array.isArray(list) ? list.filter((n) => typeof n === 'number' && n > 0) : [])
  return {
    id: c.id,
    name: c.name,
    newPerDay: num(c.new?.perDay, 20),
    reviewsPerDay: num(c.rev?.perDay, 200),
    learningSteps: steps(c.new?.delays),
    relearningSteps: steps(c.lapse?.delays),
    graduatingInterval: wholeDays(c.new?.ints?.[0], 1),
    easyInterval: wholeDays(c.new?.ints?.[1], 4),
    maximumInterval: wholeDays(c.rev?.maxIvl, 36500),
    minimumInterval: wholeDays(c.lapse?.minInt, 1),
    startingEase: num(c.new?.initialFactor, 2500, 1300, 10000) / 1000,
    easyBonus: num(c.rev?.ease4, 1.3, 1, 10),
    hardInterval: num(c.rev?.hardFactor, 1.2, 0.1, 5),
    intervalModifier: num(c.rev?.ivlFct, 1, 0.01, 100),
    lapseInterval: num(c.lapse?.mult, 0, 0, 1),
    leechThreshold: num(c.lapse?.leechFails, 8),
    leechSuspend: c.lapse?.leechAction === 0,
    randomNewOrder: c.new?.order === 0,
    newCards: c.newMix === 1 ? 'after' : c.newMix === 2 ? 'before' : 'mixed',
    burySiblings: Boolean(c.new?.bury || c.rev?.bury),
    autoplay: c.autoplay !== false,
    replayQuestion: c.replayq !== false
  }
}

/** Keeps whatever else Anki stores with the options */
export function applyPreset(c: DeckConf, p: Preset): DeckConf {
  return {
    ...c,
    name: p.name,
    mod: Math.floor(Date.now() / 1000),
    usn: -1,
    autoplay: p.autoplay,
    replayq: p.replayQuestion,
    newMix: { mixed: 0, after: 1, before: 2 }[p.newCards],
    new: { ...c.new, perDay: p.newPerDay, delays: p.learningSteps, ints: [p.graduatingInterval, p.easyInterval, 0], initialFactor: Math.round(p.startingEase * 1000), order: p.randomNewOrder ? 0 : 1, bury: p.burySiblings },
    rev: { ...c.rev, perDay: p.reviewsPerDay, ease4: p.easyBonus, hardFactor: p.hardInterval, ivlFct: p.intervalModifier, maxIvl: p.maximumInterval, bury: p.burySiblings },
    lapse: { ...c.lapse, delays: p.relearningSteps, mult: p.lapseInterval, minInt: p.minimumInterval, leechFails: p.leechThreshold, leechAction: p.leechSuspend ? 0 : 1 }
  }
}

// ---------- Newer collections ----------

/** The parts of a protocol buffer message, by field number */
export class Message {
  private readonly parts = new Map<number, Array<number | Uint8Array>>()

  constructor(bytes: Uint8Array) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    let at = 0
    const varint = (): number => {
      let value = 0n
      for (let shift = 0n; ; shift += 7n) {
        if (at >= bytes.length || shift > 63n) throw new Error('This package is damaged.')
        const b = bytes[at++]
        value |= BigInt(b & 127) << shift
        if (b < 128) return Number(BigInt.asIntN(64, value))
      }
    }
    while (at < bytes.length) {
      const key = varint()
      let value: number | Uint8Array
      switch (key & 7) {
        case 0:
          value = varint()
          break
        case 1:
          value = view.getFloat64(at, true)
          at += 8
          break
        case 2: {
          const size = varint()
          if (size < 0 || at + size > bytes.length) throw new Error('This package is damaged.')
          value = bytes.subarray(at, at + size)
          at += size
          break
        }
        case 5:
          value = view.getFloat32(at, true)
          at += 4
          break
        default:
          throw new Error('This package is damaged.')
      }
      const field = key >>> 3
      this.parts.set(field, [...(this.parts.get(field) ?? []), value])
    }
  }

  private last(field: number): number | Uint8Array | undefined {
    return this.parts.get(field)?.at(-1)
  }
  has(field: number): boolean {
    return this.parts.has(field)
  }
  number(field: number, or = 0): number {
    const v = this.last(field)
    return typeof v === 'number' ? v : or
  }
  /** Floats are stored with less precision: 1.2 would read as 1.2000000476837158 */
  decimal(field: number, or = 0): number {
    return Math.round(this.number(field, or) * 10000) / 10000
  }
  flag(field: number): boolean {
    return this.number(field) !== 0
  }
  bytes(field: number): Uint8Array {
    const v = this.last(field)
    return v instanceof Uint8Array ? v : new Uint8Array()
  }
  text(field: number): string {
    return Buffer.from(this.bytes(field)).toString('utf8')
  }
  message(field: number): Message {
    return new Message(this.bytes(field))
  }
  messages(field: number): Message[] {
    return (this.parts.get(field) ?? []).flatMap((v) => (v instanceof Uint8Array ? [new Message(v)] : []))
  }
  floats(field: number): number[] {
    return (this.parts.get(field) ?? []).flatMap((v) => {
      if (typeof v === 'number') return [v]
      const view = new DataView(v.buffer, v.byteOffset, v.byteLength)
      return Array.from({ length: Math.floor(v.length / 4) }, (_, i) => view.getFloat32(i * 4, true))
    }).map((n) => Math.round(n * 10000) / 10000)
  }
}

type Row = Record<string, never>
const all = (db: DatabaseSync, sql: string): Row[] => db.prepare(sql).all() as Row[]

function readTables(db: DatabaseSync, crt: number): Book {
  const conf: Record<string, unknown> = {}
  for (const row of all(db, 'SELECT KEY AS key, val FROM config')) {
    try {
      conf[row.key] = JSON.parse(Buffer.from(row.val as Uint8Array).toString('utf8'))
    } catch {
      // Only settings of Anki itself
    }
  }

  const models: Record<string, Model> = {}
  for (const row of all(db, 'SELECT id, name, mtime_secs, config FROM notetypes')) {
    const c = new Message(row.config)
    models[row.id] = {
      ...newModel(row.id, row.name, c.number(1), [], []),
      mod: row.mtime_secs, sortf: c.number(2), css: c.text(3), latexPre: c.text(5), latexPost: c.text(6), latexsvg: c.flag(7),
      originalStockKind: c.number(9), originalId: c.has(10) ? c.number(10) : null
    }
  }
  const byOrd = (a: Row, b: Row): number => (a.ord as number) - (b.ord as number)
  for (const row of all(db, 'SELECT ntid, ord, name, config FROM fields').sort(byOrd)) {
    const c = new Message(row.config)
    models[row.ntid]?.flds.push({ name: row.name, ord: row.ord, sticky: c.flag(1), rtl: c.flag(2), font: c.text(3) || 'Arial', size: c.number(4) || 20, description: c.text(5), plainText: c.flag(6), collapsed: c.flag(7), excludeFromSearch: c.flag(8), media: [] })
  }
  for (const row of all(db, 'SELECT ntid, ord, name, config FROM templates').sort(byOrd)) {
    const c = new Message(row.config)
    models[row.ntid]?.tmpls.push({ name: row.name, ord: row.ord, qfmt: c.text(1), afmt: c.text(2), bqfmt: c.text(3), bafmt: c.text(4), did: c.number(5) || null })
  }

  const decks: Record<string, Deck> = {}
  for (const row of all(db, 'SELECT id, name, mtime_secs, common, kind FROM decks')) {
    const kind = new Message(row.kind)
    const normal = kind.has(1) ? kind.message(1) : null
    const limit = (field: number): number | null => (normal?.has(field) ? normal.number(field) : null)
    decks[row.id] = {
      ...newDeck(row.id, (row.name as string).split('\x1f').join('::'), normal?.number(1) || 1),
      mod: row.mtime_secs, collapsed: new Message(row.common).flag(1), dyn: kind.has(2) ? 1 : 0,
      desc: normal?.text(4) ?? '', reviewLimit: limit(6), newLimit: limit(7)
    }
  }

  const dconf: Record<string, DeckConf> = {}
  for (const row of all(db, 'SELECT id, name, mtime_secs, config FROM deck_config')) {
    const c = new Message(row.config)
    const blank = newConf(row.id, row.name)
    dconf[row.id] = {
      ...blank, mod: row.mtime_secs, autoplay: !c.flag(23), maxTaken: c.number(24) || 60, timer: c.flag(25) ? 1 : 0, replayq: !c.flag(26), newMix: c.number(30),
      new: { ...blank.new, delays: c.floats(1), perDay: c.number(9), initialFactor: Math.round((c.decimal(11) || 2.5) * 1000), ints: [c.number(18) || 1, c.number(19) || 4, 0], order: c.number(20) === 1 ? 0 : 1, bury: c.flag(27) },
      rev: { ...blank.rev, perDay: c.number(10), ease4: c.decimal(12) || 1.3, hardFactor: c.decimal(13) || 1.2, ivlFct: c.decimal(15) || 1, maxIvl: c.number(16) || 36500, bury: c.flag(28) },
      lapse: { ...blank.lapse, delays: c.floats(2), mult: c.decimal(14), minInt: c.number(17) || 1, leechAction: c.number(21), leechFails: c.number(22) }
    }
  }
  return { crt, conf, models, decks, dconf }
}

export function readBook(db: DatabaseSync): Book {
  const col = db.prepare('SELECT * FROM col').get() as Record<string, never> | undefined
  if (!col) throw new Error('This package has no collection in it.')
  const newer = db.prepare("SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = 'notetypes'").get()
  if (newer) return readTables(db, col.crt)
  const book = { crt: col.crt, conf: JSON.parse(col.conf), models: JSON.parse(col.models), decks: JSON.parse(col.decks), dconf: JSON.parse(col.dconf) } as Book
  for (const deck of Object.values(book.decks)) deck.name = String(deck.name)
  return book
}

export function writeBook(db: DatabaseSync, book: Book): void {
  db.prepare('UPDATE col SET crt = ?, mod = ?, conf = ?, models = ?, decks = ?, dconf = ?').run(
    book.crt, Date.now(), JSON.stringify(book.conf), JSON.stringify(book.models), JSON.stringify(book.decks), JSON.stringify(book.dconf)
  )
}

export function createCollection(file: string, book: Book): DatabaseSync {
  const db = new DatabaseSync(file)
  db.exec(`BEGIN; ${TABLES}`)
  db.prepare("INSERT INTO col VALUES (1, ?, ?, ?, 11, 0, 0, 0, '{}', '{}', '{}', '{}', '{}')").run(book.crt, Date.now(), Date.now())
  writeBook(db, book)
  db.exec('COMMIT')
  return db
}

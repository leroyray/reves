import crypto from 'crypto'
import fs from 'fs'
import path from 'path'
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import type {
  CardRow, Counts, DeckLimits, DeckOptions, DeckOverview, DeckRow, Ease, FlashcardCalls, NoteDraft, NotePreview, NoteType, Preset, StudyCard, StudyState
} from '@shared/flashcards'
import { applyPreset, createCollection, newBook, newConf, newDeck, readBook, toPreset, writeBook, type Book, type Deck, type Model } from './ankiFormat'
import { answerCard, clockFor, describeWait, QUEUE, TYPE, type Clock, type Scheduling } from './schedule'
import { clozeNumbers, escapeHtml, frontHasContent, renderCard, stripHtml, stripKeepingMedia } from './template'

export interface CardRecord extends Scheduling {
  id: number
  nid: number
  did: number
  ord: number
  mod: number
  usn: number
  odue: number
  odid: number
  flags: number
  data: string
}

export interface NoteRecord {
  id: number
  guid: string
  mid: number
  mod: number
  usn: number
  tags: string
  flds: string
  sfld: string | number
  csum: number
  flags: number
  data: string
}

interface UndoStep {
  cards: CardRecord[]
  review: number | null
  decks: string
  note: { id: number; tags: string } | null
}

const FIELD_BREAK = '\x1f'
/** Learning cards may come this much early when nothing else is left, as in Anki */
const LEARN_AHEAD = 1200
const PAGE = 100

const seconds = (): number => Math.floor(Date.now() / 1000)

export const splitFields = (flds: string): string[] => flds.split(FIELD_BREAK)

export function noteText(fields: string[], sortField = 0): { flds: string; sfld: string; csum: number } {
  const first = stripKeepingMedia(fields[0] ?? '')
  return {
    flds: fields.join(FIELD_BREAK),
    sfld: stripKeepingMedia(fields[sortField] ?? '').trim(),
    csum: parseInt(crypto.createHash('sha1').update(first).digest('hex').slice(0, 8), 16)
  }
}

export const packTags = (tags: string[]): string => {
  const unique = [...new Map(tags.flatMap((t) => t.split(/\s+/)).filter(Boolean).map((t) => [t.toLowerCase(), t])).values()]
  return unique.length ? ` ${unique.join(' ')} ` : ''
}

export const cleanDeckName = (name: string): string =>
  name.replace(/[\x00-\x1f"]/g, '').split('::').map((p) => p.trim()).filter(Boolean).join('::').normalize('NFC')

function newGuid(): string {
  const letters = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!#$%&()*+,-./:;<=>?@[]^_`{|}~'
  return Array.from({ length: 10 }, () => letters[crypto.randomInt(letters.length)]).join('')
}

/** The queue a card belongs to when nothing holds it back */
const restQueue = (c: Pick<Scheduling, 'type' | 'due'>): number =>
  c.type === TYPE.fresh ? QUEUE.fresh : c.type === TYPE.review ? QUEUE.review : c.due > 1e9 ? QUEUE.learning : QUEUE.dayLearning

const REST_QUEUE_SQL = `CASE WHEN type = 0 THEN 0 WHEN type = 2 THEN 2 WHEN due > 1000000000 THEN 1 ELSE 3 END`

/** One workspace's cards: an Anki collection and its media folder */
export class Collection implements FlashcardCalls {
  readonly mediaDir: string
  readonly file: string
  private open: DatabaseSync | null = null
  private pages!: Book
  private lastId = 0
  private undoSteps: UndoStep[] = []

  constructor(readonly dir: string) {
    this.file = path.join(dir, 'collection.anki2')
    this.mediaDir = path.join(dir, 'media')
  }

  // ---------- Storage ----------

  get db(): DatabaseSync {
    if (this.open) return this.open
    fs.mkdirSync(this.mediaDir, { recursive: true })
    if (!fs.existsSync(this.file)) {
      // Under its final name only once it is complete
      const fresh = `${this.file}.new`
      fs.rmSync(fresh, { force: true })
      createCollection(fresh, newBook(Date.now())).close()
      fs.renameSync(fresh, this.file)
    }
    const db = new DatabaseSync(this.file)
    try {
      db.exec('PRAGMA busy_timeout = 4000')
      this.pages = readBook(db)
    } catch (err) {
      db.close()
      throw new Error(`Your flashcards could not be opened (${err instanceof Error ? err.message : String(err)}). They are in ${this.file}.`)
    }
    return (this.open = db)
  }

  get book(): Book {
    void this.db
    return this.pages
  }

  /** Lets go of the file, so that the workspace can be moved or synced. Opens again when needed. */
  close(): void {
    this.open?.close()
    this.open = null
  }

  transact<T>(work: () => T): T {
    const { db } = this
    const steps = [...this.undoSteps]
    db.exec('BEGIN IMMEDIATE')
    try {
      const result = work()
      db.exec('COMMIT')
      return result
    } catch (err) {
      if (db.isTransaction) db.exec('ROLLBACK')
      this.pages = readBook(db)
      this.undoSteps = steps
      throw err
    }
  }

  /** A change that studying cannot be undone past */
  private change<T>(work: () => T): T {
    this.undoSteps = []
    return this.transact(work)
  }

  saveBook(): void {
    writeBook(this.db, this.book)
  }

  /** A copy from before the last import or deleted deck, next to the collection */
  backUp(): void {
    void this.db
    fs.copyFileSync(this.file, path.join(this.dir, 'collection.backup.anki2'))
  }

  forgetUndo(): void {
    this.undoSteps = []
  }

  rows<T>(sql: string, ...values: SQLInputValue[]): T[] {
    return this.db.prepare(sql).all(...values) as T[]
  }

  row<T>(sql: string, ...values: SQLInputValue[]): T | undefined {
    return this.db.prepare(sql).get(...values) as T | undefined
  }

  run(sql: string, ...values: SQLInputValue[]): void {
    this.db.prepare(sql).run(...values)
  }

  /** Ids are the time in milliseconds, one apart when they are made together */
  freshId(table: 'notes' | 'cards' | 'revlog' | 'book'): number {
    let id = Math.max(Date.now(), this.lastId + 1)
    if (table === 'book') while (this.book.models[id] || this.book.decks[id] || this.book.dconf[id]) id++
    else while (this.row(`SELECT 1 FROM ${table} WHERE id = ?`, id)) id++
    return (this.lastId = id)
  }

  insertNote(n: NoteRecord): void {
    this.run('INSERT INTO notes VALUES (?,?,?,?,?,?,?,?,?,?,?)', n.id, n.guid, n.mid, n.mod, n.usn, n.tags, n.flds, n.sfld, n.csum, n.flags, n.data)
  }

  insertCard(c: CardRecord): void {
    this.run('INSERT OR REPLACE INTO cards VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)', c.id, c.nid, c.did, c.ord, c.mod, c.usn, c.type, c.queue, c.due, c.ivl, c.factor, c.reps, c.lapses, c.left, c.odue, c.odid, c.flags, c.data)
  }

  freshCard(nid: number, did: number, ord: number, due: number): CardRecord {
    return { id: this.freshId('cards'), nid, did, ord, mod: seconds(), usn: -1, type: 0, queue: 0, due, ivl: 0, factor: 0, reps: 0, lapses: 0, left: 0, odue: 0, odid: 0, flags: 0, data: '' }
  }

  takePosition(): number {
    const at = Number(this.book.conf.nextPos) || 1
    this.book.conf.nextPos = at + 1
    return at
  }

  clock(): Clock {
    const clock = clockFor(this.book.crt)
    // Cards set aside for a day come back
    if (this.book.conf.lastUnburied !== clock.today) {
      this.transact(() => {
        this.run(`UPDATE cards SET queue = ${REST_QUEUE_SQL}, mod = ?, usn = -1 WHERE queue IN (-2, -3)`, clock.now)
        this.book.conf.lastUnburied = clock.today
        this.saveBook()
      })
      this.undoSteps = []
    }
    return clock
  }

  // ---------- Decks ----------

  private deck(id: number): Deck {
    const deck = this.book.decks[id]
    if (!deck) throw new Error('This deck no longer exists.')
    return deck
  }

  /** By name, which puts every subdeck right after its deck */
  private sortedDecks(): Deck[] {
    const parts = (d: Deck): string[] => d.name.split('::')
    return Object.values(this.book.decks).sort((a, b) => {
      const [x, y] = [parts(a), parts(b)]
      for (let i = 0; i < Math.min(x.length, y.length); i++) {
        const order = x[i].localeCompare(y[i], undefined, { numeric: true, sensitivity: 'accent' })
        if (order) return order
      }
      return x.length - y.length
    })
  }

  private inside(deck: Deck): Deck[] {
    const start = `${deck.name}::`.toLowerCase()
    return this.sortedDecks().filter((d) => d.id === deck.id || d.name.toLowerCase().startsWith(start))
  }

  private ancestors(deck: Deck): Deck[] {
    const parts = deck.name.split('::')
    return parts.slice(1).flatMap((_, i) => this.findDeck(parts.slice(0, i + 1).join('::')) ?? [])
  }

  findDeck(name: string): Deck | undefined {
    const wanted = name.toLowerCase()
    return Object.values(this.book.decks).find((d) => d.name.toLowerCase() === wanted)
  }

  /** The deck with this name, made if needed together with the decks above it */
  ensureDeck(name: string, conf?: number): Deck {
    const found = this.findDeck(name)
    if (found) return found
    const above = name.split('::').slice(0, -1).join('::')
    const parent = above ? this.ensureDeck(above, conf) : null
    const last = name.split('::').at(-1)!
    const deck = newDeck(this.freshId('book'), parent ? `${parent.name}::${last}` : last, conf ?? parent?.conf ?? 1)
    return (this.book.decks[deck.id] = deck)
  }

  createDeck(raw: string): number {
    const name = cleanDeckName(raw)
    if (!name) throw new Error('Give the deck a name.')
    return this.change(() => {
      const found = this.findDeck(name)
      const hidden = found?.id === 1 && !this.isShown(found)
      if (found && !hidden) throw new Error(`There is already a deck called "${found.name}".`)
      const deck = found ?? this.ensureDeck(name)
      if (hidden) deck.revesShown = true
      this.saveBook()
      return deck.id
    })
  }

  renameDeck(id: number, raw: string): void {
    const name = cleanDeckName(raw)
    if (!name) throw new Error('Give the deck a name.')
    this.change(() => {
      const deck = this.deck(id)
      const before = deck.name
      const taken = this.findDeck(name)
      if (taken && taken.id !== id) throw new Error(`There is already a deck called "${taken.name}".`)
      if (name.toLowerCase().startsWith(`${before.toLowerCase()}::`)) throw new Error('A deck cannot be moved into itself.')
      const moved = this.inside(deck)
      for (const d of moved) {
        d.name = name + d.name.slice(before.length)
        d.mod = seconds()
        d.usn = -1
      }
      const above = name.split('::').slice(0, -1).join('::')
      if (above) this.ensureDeck(above)
      this.saveBook()
    })
  }

  deleteDeck(id: number): number {
    this.backUp()
    return this.change(() => {
      const ids = this.inside(this.deck(id)).map((d) => d.id)
      const list = ids.join(',')
      const { n } = this.row<{ n: number }>(`SELECT count() n FROM cards WHERE did IN (${list})`)!
      this.run(`DELETE FROM revlog WHERE cid IN (SELECT id FROM cards WHERE did IN (${list}))`)
      this.run(`DELETE FROM cards WHERE did IN (${list})`)
      this.run('DELETE FROM notes WHERE id NOT IN (SELECT nid FROM cards)')
      for (const d of ids) {
        if (d === 1) delete this.book.decks[1].revesShown
        else delete this.book.decks[d]
      }
      this.saveBook()
      return n
    })
  }

  collapseDeck(id: number, collapsed: boolean): void {
    this.deck(id).collapsed = collapsed
    this.saveBook()
  }

  /** Every collection has a Default deck, which only matters once something is in it */
  private isShown(deck: Deck): boolean {
    return deck.id !== 1 || deck.name !== 'Default' || Boolean(deck.revesShown) || Boolean(this.row('SELECT 1 FROM cards WHERE did = 1 LIMIT 1')) || this.inside(deck).length > 1
  }

  // ---------- Limits and counts ----------

  presetOf(deck: Deck): Preset {
    const { dconf } = this.book
    return toPreset(dconf[deck.conf] ?? dconf[1] ?? newConf(1, 'Default'))
  }

  /** How many more new cards and reviews a deck allows today */
  private left(deck: Deck, preset: Preset, today: number): { fresh: number; due: number } {
    const done = ([day, count]: [number, number]): number => (day === today ? Math.max(0, count) : 0)
    const limit = (now: Deck['newLimitToday'], own: number | null | undefined, shared: number): number => (now && now.today === today ? now.limit : own ?? shared)
    return {
      fresh: Math.max(0, limit(deck.newLimitToday, deck.newLimit, preset.newPerDay) - done(deck.newToday)),
      due: Math.max(0, limit(deck.reviewLimitToday, deck.reviewLimit, preset.reviewsPerDay) - done(deck.revToday))
    }
  }

  private count(clock: Clock): { own: Map<number, Counts>; capped: Map<number, Counts>; top: Counts; topDecks: Deck[] } {
    const own = new Map<number, Counts>()
    const rows = this.rows<{ did: number; fresh: number; learning: number; due: number }>(
      `SELECT did, sum(queue = 0) fresh, sum((queue = 1 AND due < ?) OR (queue = 3 AND due <= ?)) learning, sum(queue = 2 AND due <= ?) due FROM cards GROUP BY did`,
      clock.cutoff, clock.today, clock.today
    )
    rows.forEach((r) => own.set(r.did, { fresh: r.fresh, learning: r.learning, due: r.due }))
    const capped = new Map<number, Counts>()
    const decks = this.sortedDecks()
    const above = new Map(decks.map((d) => [d.id, d.name.includes('::') ? this.findDeck(d.name.split('::').slice(0, -1).join('::')) : undefined]))
    const sum = new Map<number, Counts>(decks.map((d) => [d.id, { ...(own.get(d.id) ?? { fresh: 0, learning: 0, due: 0 }) }]))
    const top: Counts = { fresh: 0, learning: 0, due: 0 }
    // Subdecks come after their deck, so going backwards adds them up first
    for (const deck of [...decks].reverse()) {
      const total = sum.get(deck.id)!
      const left = this.left(deck, this.presetOf(deck), clock.today)
      const mine = { fresh: Math.min(total.fresh, left.fresh), learning: total.learning, due: Math.min(total.due, left.due) }
      capped.set(deck.id, mine)
      const to = above.get(deck.id) ? sum.get(above.get(deck.id)!.id)! : top
      to.fresh += mine.fresh
      to.learning += mine.learning
      to.due += mine.due
    }
    return { own, capped, top, topDecks: decks.filter((d) => !above.get(d.id)) }
  }

  overview(): DeckOverview {
    const clock = this.clock()
    const { capped, top } = this.count(clock)
    const sizes = new Map(this.rows<{ did: number; n: number }>('SELECT did, count() n FROM cards GROUP BY did').map((r) => [r.did, r.n]))
    const decks = this.sortedDecks().filter((d) => this.isShown(d)).map((d): DeckRow => {
      const inside = this.inside(d)
      return { id: d.id, name: d.name, collapsed: d.collapsed, hasChildren: inside.length > 1, total: inside.reduce((n, x) => n + (sizes.get(x.id) ?? 0), 0), ...capped.get(d.id)! }
    })
    const today = this.row<{ cards: number; ms: number }>('SELECT count() cards, coalesce(sum(time), 0) ms FROM revlog WHERE id > ? AND ease > 0', (clock.cutoff - 86400) * 1000)!
    return { decks, all: top, today: { cards: today.cards, ms: today.ms } }
  }

  options(deckId: number): DeckOptions {
    const deck = this.deck(deckId)
    const { today } = this.clock()
    const users = (id: number): number => Object.values(this.book.decks).filter((d) => d.conf === id && this.isShown(d)).length
    const now = (l: Deck['newLimitToday']): number | null => (l && l.today === today ? l.limit : null)
    return {
      deck: { id: deck.id, name: deck.name, presetId: this.presetOf(deck).id },
      limits: { newPerDay: deck.newLimit ?? null, reviewsPerDay: deck.reviewLimit ?? null, newToday: now(deck.newLimitToday), reviewsToday: now(deck.reviewLimitToday) },
      presets: Object.values(this.book.dconf).filter((c) => !c.dyn).map((c) => ({ ...toPreset(c), decks: users(c.id) })).sort((a, b) => a.name.localeCompare(b.name))
    }
  }

  /** Presets with a negative id are new; those left out are removed */
  saveOptions(deckId: number, presetId: number, presets: Preset[], limits: DeckLimits): void {
    const { today } = this.clock()
    this.change(() => {
      const { book } = this
      const ids = new Map<number, number>()
      const kept: Book['dconf'] = {}
      for (const p of presets) {
        const id = p.id > 0 && book.dconf[p.id] ? p.id : this.freshId('book')
        ids.set(p.id, id)
        kept[id] = { ...applyPreset(book.dconf[id] ?? newConf(id, p.name), p), id }
      }
      for (const c of Object.values(book.dconf)) if (c.dyn || c.id === 1) kept[c.id] ??= c
      book.dconf = kept
      for (const d of Object.values(book.decks)) if (!kept[d.conf]) d.conf = 1
      const deck = this.deck(deckId)
      deck.conf = ids.get(presetId) ?? 1
      deck.newLimit = limits.newPerDay
      deck.reviewLimit = limits.reviewsPerDay
      deck.newLimitToday = limits.newToday === null ? null : { limit: limits.newToday, today }
      deck.reviewLimitToday = limits.reviewsToday === null ? null : { limit: limits.reviewsToday, today }
      deck.mod = seconds()
      deck.usn = -1
      this.saveBook()
    })
  }

  // ---------- Studying ----------

  private studied(deckId: number | null): Deck[] {
    return deckId === null ? this.sortedDecks() : this.inside(this.deck(deckId))
  }

  /** What Undo would take back, unless that was in a deck that is not being studied */
  private lastStep(decks: Deck[]): UndoStep | undefined {
    const step = this.undoSteps.at(-1)
    return step && decks.some((d) => d.id === step.cards[0].did) ? step : undefined
  }

  study(deckId: number | null): StudyState {
    const clock = this.clock()
    const { own, capped, top } = this.count(clock)
    const decks = this.studied(deckId)
    const counts = deckId === null ? top : capped.get(deckId)!
    const sumOf = (key: 'fresh' | 'due'): number => decks.reduce((n, d) => n + (own.get(d.id)?.[key] ?? 0), 0)
    const state = { counts, canUndo: this.lastStep(decks) !== undefined, held: { fresh: sumOf('fresh') - counts.fresh, due: sumOf('due') - counts.due } }

    const ids = decks.map((d) => d.id)
    const learning = this.row<CardRecord>(`SELECT * FROM cards WHERE queue = 1 AND did IN (${ids}) ORDER BY due, id LIMIT 1`)
    const pick = (): CardRecord | undefined => {
      if (learning && learning.due <= clock.now) return learning
      const main = this.pickMain(decks, clock, counts)
      if (main) return main
      return learning && learning.due <= Math.min(clock.now + LEARN_AHEAD, clock.cutoff) ? learning : undefined
    }
    const card = pick()
    return {
      ...state,
      card: card ? this.studyCard(card, clock) : null,
      waiting: !card && learning && learning.due < clock.cutoff ? learning.due - clock.now : null
    }
  }

  private pickMain(decks: Deck[], clock: Clock, counts: Counts): CardRecord | undefined {
    // A card may come if its deck and every deck above it, up to the one being studied, still allow it
    const studied = new Set(decks.map((d) => d.id))
    const left = new Map(decks.map((d) => [d.id, this.left(d, this.presetOf(d), clock.today)]))
    const allowed = (key: 'fresh' | 'due'): Deck[] =>
      decks.filter((d) => [d, ...this.ancestors(d)].every((a) => !studied.has(a.id) || left.get(a.id)![key] > 0))
    const mix = '(id % 1000003) * 7919 % 1000003'
    const review = (): CardRecord | undefined => {
      const waiting = this.row<CardRecord>(`SELECT * FROM cards WHERE queue = 3 AND due <= ? AND did IN (${decks.map((d) => d.id)}) ORDER BY due, id LIMIT 1`, clock.today)
      return waiting ?? this.row<CardRecord>(`SELECT * FROM cards WHERE queue = 2 AND due <= ? AND did IN (${allowed('due').map((d) => d.id)}) ORDER BY due, ${mix} LIMIT 1`, clock.today)
    }
    const fresh = (): CardRecord | undefined => {
      for (const deck of allowed('fresh')) {
        const order = this.presetOf(deck).randomNewOrder ? mix : 'due, ord, id'
        const card = this.row<CardRecord>(`SELECT * FROM cards WHERE queue = 0 AND did = ? ORDER BY ${order} LIMIT 1`, deck.id)
        if (card) return card
      }
      return undefined
    }
    const order = this.presetOf(decks[0] ?? this.book.decks[1]).newCards
    let freshFirst = order === 'before'
    if (order === 'mixed' && counts.fresh > 0) {
      const { n } = this.row<{ n: number }>('SELECT count() n FROM revlog WHERE id > ?', (clock.cutoff - 86400) * 1000)!
      const every = Math.max(1, Math.round((counts.fresh + counts.due) / counts.fresh))
      freshFirst = n % every === every - 1
    }
    return freshFirst ? fresh() ?? review() : review() ?? fresh()
  }

  private studyCard(card: CardRecord, clock: Clock): StudyCard {
    const note = this.row<NoteRecord>('SELECT * FROM notes WHERE id = ?', card.nid)!
    const deck = this.deck(card.did)
    const preset = this.presetOf(deck)
    const wait = (ease: Ease): string => describeWait(answerCard(card, ease, preset, clock, card.id + card.reps).wait)
    return {
      id: card.id,
      noteId: card.nid,
      deck: deck.name,
      autoplay: preset.autoplay,
      replayQuestion: preset.replayQuestion,
      kind: card.queue === QUEUE.fresh ? 'fresh' : card.queue === QUEUE.review ? 'due' : 'learning',
      intervals: [wait(1), wait(2), wait(3), wait(4)],
      ...this.render(this.model(note.mid), splitFields(note.flds), card.ord, note.tags.trim(), deck.name)
    }
  }

  private remember(cards: CardRecord[], review: number | null, note: UndoStep['note'] = null): void {
    this.undoSteps.push({ cards, review, note, decks: JSON.stringify(this.book.decks) })
    if (this.undoSteps.length > 100) this.undoSteps.shift()
  }

  private cardById(id: number): CardRecord {
    const card = this.row<CardRecord>('SELECT * FROM cards WHERE id = ?', id)
    if (!card) throw new Error('This card no longer exists.')
    return card
  }

  answer(deckId: number | null, cardId: number, ease: Ease, ms: number): StudyState {
    const clock = this.clock()
    this.transact(() => {
      const card = this.cardById(cardId)
      if (card.queue < 0) throw new Error('This card is set aside, so it cannot be answered.')
      const deck = this.deck(card.did)
      const preset = this.presetOf(deck)
      const result = answerCard(card, ease, preset, clock, card.id + card.reps)
      const siblings = preset.burySiblings ? this.rows<CardRecord>('SELECT * FROM cards WHERE nid = ? AND id <> ? AND queue IN (0, 2)', card.nid, card.id) : []
      const review = this.freshId('revlog')
      const note = this.row<{ id: number; tags: string }>('SELECT id, tags FROM notes WHERE id = ?', card.nid)!
      this.remember([card, ...siblings], review, note)

      const last = this.row<{ ivl: number }>('SELECT ivl FROM revlog WHERE cid = ? ORDER BY id DESC LIMIT 1', card.id)?.ivl ?? 0
      const ivl = 'days' in result.wait ? result.wait.days : -result.wait.seconds
      const longest = (this.book.dconf[deck.conf]?.maxTaken || 60) * 1000
      const kind = card.type === TYPE.review ? 1 : card.type === TYPE.relearning ? 2 : 0
      this.run('INSERT INTO revlog VALUES (?,?,?,?,?,?,?,?,?)', review, card.id, -1, ease, ivl, card.type === TYPE.review ? card.ivl : last, result.card.factor, Math.max(0, Math.min(ms, longest)), kind)

      const next = { ...card, ...result.card, mod: clock.now, usn: -1, data: withoutMemory(card.data) }
      if (result.isLeech) {
        this.run('UPDATE notes SET tags = ?, mod = ?, usn = -1 WHERE id = ?', packTags([...note.tags.split(' '), 'leech']), clock.now, note.id)
        if (preset.leechSuspend) next.queue = QUEUE.suspended
      }
      this.insertCard(next)
      if (siblings.length) this.run('UPDATE cards SET queue = -2, mod = ?, usn = -1 WHERE nid = ? AND id <> ? AND queue IN (0, 2)', clock.now, card.nid, card.id)

      const counter = card.queue === QUEUE.fresh ? 'newToday' : card.queue === QUEUE.review ? 'revToday' : 'lrnToday'
      for (const d of [deck, ...this.ancestors(deck)]) {
        const add = (key: 'newToday' | 'revToday' | 'lrnToday' | 'timeToday', n: number): void => {
          d[key] = [clock.today, (d[key]?.[0] === clock.today ? d[key][1] : 0) + n]
        }
        add(counter, 1)
        add('timeToday', Math.min(ms, longest))
      }
      this.run('UPDATE col SET mod = ?, decks = ?', Date.now(), JSON.stringify(this.book.decks))
    })
    return this.study(deckId)
  }

  undo(deckId: number | null): StudyState {
    this.clock()
    const step = this.lastStep(this.studied(deckId))
    if (step) {
      this.transact(() => {
        step.cards.forEach((c) => this.insertCard(c))
        if (step.review !== null) this.run('DELETE FROM revlog WHERE id = ?', step.review)
        if (step.note) this.run('UPDATE notes SET tags = ? WHERE id = ?', step.note.tags, step.note.id)
        this.book.decks = JSON.parse(step.decks) as Book['decks']
        this.saveBook()
      })
      this.undoSteps.pop()
      // The card that was taken back comes first, whatever else is waiting
      const state = this.study(deckId)
      return { ...state, card: this.studyCard(this.cardById(step.cards[0].id), this.clock()) }
    }
    return this.study(deckId)
  }

  bury(deckId: number | null, cardId: number): StudyState {
    this.transact(() => {
      this.remember([this.cardById(cardId)], null)
      this.run('UPDATE cards SET queue = -3, mod = ?, usn = -1 WHERE id = ?', seconds(), cardId)
    })
    return this.study(deckId)
  }

  suspend(cardIds: number[], suspended: boolean, studying: boolean): void {
    const work = (): void => {
      if (studying) this.remember(cardIds.map((id) => this.cardById(id)), null)
      for (const id of cardIds) {
        const card = this.cardById(id)
        const queue = suspended ? QUEUE.suspended : card.queue < 0 ? restQueue(card) : card.queue
        this.run('UPDATE cards SET queue = ?, mod = ?, usn = -1 WHERE id = ?', queue, seconds(), id)
      }
    }
    if (studying) this.transact(work)
    else this.change(work)
  }

  // ---------- Notes ----------

  private model(id: number): Model {
    const model = this.book.models[id]
    if (!model) throw new Error('The type of this card is missing.')
    return model
  }

  private render(model: Model, fields: string[], ord: number, tags: string, deck: string): Pick<StudyCard, 'question' | 'answer' | 'typed' | 'css' | 'ord'> {
    const cloze = model.type === 1
    const side = cloze ? model.tmpls[0] : model.tmpls.find((t) => t.ord === ord)
    if (!side) throw new Error('This card has no template.')
    const values = Object.fromEntries(model.flds.map((f, i) => [f.name, fields[i] ?? '']))
    const card = renderCard({
      question: side.qfmt, answer: side.afmt, fields: values, cloze: cloze ? ord + 1 : null, tags, deck, type: model.name,
      card: cloze ? `${side.name} ${ord + 1}` : side.name
    })
    return { ...card, css: model.css, ord: ord + 1 }
  }

  /** Which cards the fields make */
  private cardsOf(model: Model, fields: string[]): number[] {
    if (model.type === 1) {
      const names = [...(model.tmpls[0]?.qfmt ?? '').matchAll(/\{\{[^{}]*?cloze:(?:[^{}:]+:)*([^{}:]+)\}\}/g)].map((m) => m[1].trim())
      const numbers = model.flds.flatMap((f, i) => (names.includes(f.name) ? clozeNumbers(fields[i] ?? '') : []))
      return [...new Set(numbers)].filter((n) => n <= 500).map((n) => n - 1).sort((a, b) => a - b)
    }
    const values = Object.fromEntries(model.flds.map((f, i) => [f.name, fields[i] ?? '']))
    return model.tmpls.filter((t) => frontHasContent(t.qfmt, values)).map((t) => t.ord)
  }

  noteTypes(): NoteType[] {
    return Object.values(this.book.models)
      .map((m) => ({ id: m.id, name: m.name, cloze: m.type === 1, fields: m.flds.map((f) => f.name), cards: m.tmpls.map((t) => t.name) }))
      .sort((a, b) => a.name.localeCompare(b.name))
  }

  note(id: number): NoteDraft {
    const note = this.row<NoteRecord>('SELECT * FROM notes WHERE id = ?', id)
    if (!note) throw new Error('This card no longer exists.')
    const card = this.row<{ did: number }>('SELECT did FROM cards WHERE nid = ? ORDER BY ord LIMIT 1', id)
    return { id, typeId: note.mid, deckId: card?.did ?? 1, fields: splitFields(note.flds), tags: note.tags.split(' ').filter(Boolean) }
  }

  isDuplicate(draft: NoteDraft): boolean {
    const first = stripKeepingMedia(draft.fields[0] ?? '')
    if (!first.trim()) return false
    const { csum } = noteText(draft.fields)
    return this.rows<{ flds: string }>('SELECT flds FROM notes WHERE csum = ? AND mid = ? AND id <> ?', csum, draft.typeId, draft.id ?? 0).some((n) => stripKeepingMedia(splitFields(n.flds)[0]) === first)
  }

  saveNote(draft: NoteDraft): { id: number; cards: number } {
    const model = this.model(draft.typeId)
    this.deck(draft.deckId)
    const fields = model.flds.map((_, i) => (draft.fields[i] ?? '').replaceAll(FIELD_BREAK, '').normalize('NFC'))
    const wanted = this.cardsOf(model, fields)
    if (!wanted.length) {
      throw new Error(model.type === 1 ? 'Hide at least one word: select it and press the [...] button.' : `Fill in "${model.flds[0].name}" first: the front of the card would be empty.`)
    }
    return this.change(() => {
      const text = noteText(fields, model.sortf)
      const tags = packTags(draft.tags)
      const id = draft.id ?? this.freshId('notes')
      const now = seconds()
      if (draft.id === null) {
        this.insertNote({ id, guid: newGuid(), mid: model.id, mod: now, usn: -1, tags, ...text, flags: 0, data: '' })
      } else {
        const before = this.note(id)
        if (before.typeId !== model.id) throw new Error('The type of an existing card cannot be changed.')
        this.run('UPDATE notes SET mod = ?, usn = -1, tags = ?, flds = ?, sfld = ?, csum = ? WHERE id = ?', now, tags, text.flds, text.sfld, text.csum, id)
        if (before.deckId !== draft.deckId) this.run('UPDATE cards SET did = ?, mod = ?, usn = -1 WHERE nid = ?', draft.deckId, now, id)
        // Cards that no longer have a front go, unless they were studied
        this.run(`DELETE FROM cards WHERE nid = ? AND reps = 0 AND ord NOT IN (${wanted})`, id)
      }
      const have = new Set(this.rows<{ ord: number }>('SELECT ord FROM cards WHERE nid = ?', id).map((c) => c.ord))
      const missing = wanted.filter((ord) => !have.has(ord))
      const position = missing.length ? this.takePosition() : 0
      missing.forEach((ord) => this.insertCard(this.freshCard(id, draft.deckId, ord, position)))
      this.saveBook()
      return { id, cards: missing.length }
    })
  }

  preview(draft: NoteDraft): NotePreview {
    const model = this.model(draft.typeId)
    const deck = this.deck(draft.deckId).name
    return {
      css: model.css,
      cards: this.cardsOf(model, draft.fields).map((ord) => {
        const { question, answer, typed } = this.render(model, draft.fields, ord, draft.tags.join(' '), deck)
        return { name: model.type === 1 ? `Cloze ${ord + 1}` : model.tmpls.find((t) => t.ord === ord)!.name, ord: ord + 1, question, answer, typed }
      })
    }
  }

  deleteNotes(ids: number[]): void {
    this.change(() => {
      for (const id of ids) {
        this.run('DELETE FROM revlog WHERE cid IN (SELECT id FROM cards WHERE nid = ?)', id)
        this.run('DELETE FROM cards WHERE nid = ?', id)
        this.run('DELETE FROM notes WHERE id = ?', id)
      }
    })
  }

  moveCards(cardIds: number[], deckId: number): void {
    this.deck(deckId)
    this.change(() => cardIds.forEach((id) => this.run('UPDATE cards SET did = ?, mod = ?, usn = -1 WHERE id = ?', deckId, seconds(), id)))
  }

  browse(deckId: number | null, query: string, offset: number): { rows: CardRow[]; total: number } {
    const { today } = this.clock()
    const where = ['1']
    const values: SQLInputValue[] = []
    if (deckId !== null) where.push(`c.did IN (${this.inside(this.deck(deckId)).map((d) => d.id)})`)
    for (const word of query.trim().split(/\s+/).filter(Boolean)) {
      where.push("(n.flds LIKE ? ESCAPE '\\' OR n.tags LIKE ? ESCAPE '\\')")
      // Text is stored as HTML
      const like = (t: string): string => `%${t.replace(/[\\%_]/g, '\\$&')}%`
      values.push(like(escapeHtml(word).replace(/&quot;/g, '"')), like(word))
    }
    const from = `FROM cards c JOIN notes n ON n.id = c.nid WHERE ${where.join(' AND ')}`
    const { total } = this.row<{ total: number }>(`SELECT count() total ${from}`, ...values)!
    const rows = this.rows<CardRecord & { mid: number; flds: string }>(`SELECT c.*, n.mid, n.flds ${from} ORDER BY n.id DESC, c.ord LIMIT ${PAGE} OFFSET ?`, ...values, offset)
    return {
      total,
      rows: rows.map((r) => {
        const model = this.book.models[r.mid]
        const days = r.due - today
        const due =
          r.queue === QUEUE.suspended ? 'Suspended'
          : r.queue < QUEUE.suspended ? 'Back tomorrow'
          : r.type === TYPE.fresh ? 'New'
          : r.queue !== QUEUE.review ? 'Learning'
          : days <= 0 ? 'Due today'
          : describeWait({ days }).replace(/^/, 'In ')
        const fields = splitFields(r.flds)
        const text = fields.map((f) => stripHtml(f.replace(/\{\{c[\d,]+::(.*?)(?:::.*?)?\}\}/g, '$1').replace(/\[sound:[^\]]+\]/gi, '[sound]').replace(/<img\b[^>]*>/gi, '[image]').replace(/image-occlusion:\S*/g, '[mask]'))).map((f) => f.replace(/\s+/g, ' ').trim())
        const side = model?.type === 1 ? `Cloze ${r.ord + 1}` : model && model.tmpls.length > 1 ? model.tmpls[r.ord]?.name : ''
        return {
          id: r.id, noteId: r.nid, deck: this.book.decks[r.did]?.name ?? '', type: [model?.name, side].filter(Boolean).join(', '), due,
          text: text.filter(Boolean).join(' · ').slice(0, 300) || '(empty)', suspended: r.queue === QUEUE.suspended
        }
      })
    }
  }
}

/** Leaves out what Anki's other scheduler (FSRS) remembered, which this review made out of date */
function withoutMemory(data: string): string {
  if (!data || data === '{}') return data
  try {
    const { s: _s, d: _d, dr: _dr, decay: _decay, lrt: _lrt, ...rest } = JSON.parse(data) as Record<string, unknown>
    return Object.keys(rest).length ? JSON.stringify(rest) : ''
  } catch {
    return data
  }
}

import crypto from 'crypto'
import fs from 'fs'
import path from 'path'
import { Transform, type Readable } from 'stream'
import { pipeline } from 'stream/promises'
import { createZstdDecompress } from 'zlib'
import { DatabaseSync } from 'node:sqlite'
import yauzl from 'yauzl'
import yazl from 'yazl'
import type { ExportChoice, ImportResult } from '@shared/flashcards'
import { createCollection, Message, newBook, newConf, newDeck, readBook, type Book, type Deck, type DeckConf, type Model } from './ankiFormat'
import { cleanDeckName, noteText, packTags, splitFields, type CardRecord, type Collection, type NoteRecord } from './collection'
import { clockFor, QUEUE, TYPE } from './schedule'
import { decodedName, mediaIn, renameMedia } from './template'

// ---------- Reading the package ----------

class Package {
  private constructor(
    private readonly zip: yauzl.ZipFile,
    private readonly entries: Map<string, yauzl.Entry>
  ) {}

  static open(file: string): Promise<Package> {
    return new Promise((resolve, reject) => {
      yauzl.open(file, { lazyEntries: true, autoClose: false }, (err, zip) => {
        if (err) return reject(new Error('This is not an Anki package, or it is damaged.'))
        const entries = new Map<string, yauzl.Entry>()
        zip.on('entry', (entry: yauzl.Entry) => {
          entries.set(entry.fileName, entry)
          zip.readEntry()
        })
        zip.on('end', () => resolve(new Package(zip, entries)))
        zip.on('error', () => {
          zip.close()
          reject(new Error('This Anki package is damaged.'))
        })
        zip.readEntry()
      })
    })
  }

  has(name: string): boolean {
    return this.entries.has(name)
  }

  private stream(name: string): Promise<Readable> {
    return new Promise((resolve, reject) => {
      const entry = this.entries.get(name)
      if (!entry) return reject(new Error('This Anki package is incomplete.'))
      this.zip.openReadStream(entry, (err, stream) => (err ? reject(err) : resolve(stream)))
    })
  }

  /** Writes one entry to a file and gives back its SHA-1 */
  async extract(name: string, to: string, compressed: boolean): Promise<string> {
    const hash = crypto.createHash('sha1')
    const watch = new Transform({
      transform(chunk: Buffer, _encoding, done) {
        hash.update(chunk)
        done(null, chunk)
      }
    })
    const from = await this.stream(name)
    const out = fs.createWriteStream(to)
    await (compressed ? pipeline(from, createZstdDecompress(), watch, out) : pipeline(from, watch, out))
    return hash.digest('hex')
  }

  async read(name: string, compressed: boolean): Promise<Buffer> {
    const chunks: Buffer[] = []
    const from = await this.stream(name)
    const source = compressed ? from.pipe(createZstdDecompress()) : from
    if (compressed) from.on('error', (err) => source.destroy(err))
    for await (const chunk of source) chunks.push(chunk as Buffer)
    return Buffer.concat(chunks)
  }

  close(): void {
    this.zip.close()
  }
}

// ---------- Media ----------

/** A name that Windows accepts, and Anki too */
export function safeMediaName(raw: string): string {
  const name = raw.normalize('NFC').replace(/[<>:"/\\|?*\x00-\x1f\x7f[\]^]/g, '').replace(/[. ]+$/, '').trimStart()
  const ext = path.extname(name).slice(0, 20)
  let stem = name.slice(0, name.length - path.extname(name).length)
  if (/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(stem)) stem += '-file'
  while (Buffer.byteLength(stem) > 110) stem = [...stem].slice(0, -1).join('')
  return stem || ext ? `${stem || 'file'}${ext}` : ''
}

const hashOf = (file: string): string => crypto.createHash('sha1').update(fs.readFileSync(file)).digest('hex')

/** Moves a finished file into the media folder. A different file that has the name already is kept. */
function settle(temp: string, dir: string, wanted: string, hash: string): string {
  const { name, ext } = path.parse(wanted)
  for (const candidate of [wanted, `${name}-${hash}${ext}`]) {
    const target = path.join(dir, candidate)
    if (!fs.existsSync(target)) {
      fs.renameSync(temp, target)
      return candidate
    }
    if (hashOf(target) === hash) {
      fs.rmSync(temp, { force: true })
      // Spelled as it is on the disk: other computers tell capitals apart
      return candidate
    }
  }
  fs.rmSync(temp, { force: true })
  throw new Error(`"${wanted}" could not be saved.`)
}

const scratch = (dir: string): string => path.join(dir, `.${crypto.randomUUID()}.part`)

/** A picture or sound for a card, from a file or as bytes. Gives back its name in the media folder. */
export function addMedia(collection: Collection, name: string, source: string | Uint8Array): string {
  void collection.db // Makes the folder
  const wanted = safeMediaName(name)
  if (!wanted) throw new Error('This file has no usable name.')
  const temp = scratch(collection.mediaDir)
  if (typeof source === 'string') fs.copyFileSync(source, temp)
  else fs.writeFileSync(temp, source)
  return settle(temp, collection.mediaDir, wanted, hashOf(temp))
}

async function importMedia(pack: Package, list: Array<{ entry: string; name: string }>, compressed: boolean, dir: string): Promise<{ renamed: Map<string, string>; count: number; missing: string[] }> {
  const renamed = new Map<string, string>()
  const missing: string[] = []
  let count = 0
  const queue = [...list]
  const work = async (): Promise<void> => {
    for (let item = queue.shift(); item; item = queue.shift()) {
      const wanted = safeMediaName(item.name)
      if (!wanted || !pack.has(item.entry)) {
        missing.push(item.name)
        continue
      }
      const temp = scratch(dir)
      try {
        const hash = await pack.extract(item.entry, temp, compressed)
        const name = settle(temp, dir, wanted, hash)
        if (name !== item.name.normalize('NFC')) renamed.set(item.name.normalize('NFC'), name)
        count++
      } catch (err) {
        fs.rmSync(temp, { force: true })
        if ((err as NodeJS.ErrnoException).code === 'ENOSPC') throw new Error('The disk is full, so the media of this package could not be saved.')
        missing.push(item.name)
      }
    }
  }
  await Promise.all(Array.from({ length: 6 }, work))
  return { renamed, count, missing }
}

function mediaList(raw: Buffer, latest: boolean): Array<{ entry: string; name: string }> {
  if (latest) {
    return new Message(raw).messages(1).map((m, i) => ({ entry: String(m.has(255) ? m.number(255) : i), name: m.text(1) }))
  }
  return Object.entries(JSON.parse(raw.toString('utf8') || '{}') as Record<string, string>).map(([entry, name]) => ({ entry, name: String(name) }))
}

// ---------- Import ----------

export async function importPackage(collection: Collection, file: string, progress: boolean): Promise<ImportResult> {
  void collection.db
  const pack = await Package.open(file)
  const temp = scratch(collection.dir)
  let source: DatabaseSync | null = null
  try {
    const version = pack.has('meta') ? new Message(await pack.read('meta', false)).number(1) : pack.has('collection.anki21') ? 2 : 1
    if (version > 3 || version < 1) throw new Error('This package was made by a newer version of Anki than Rêves can read.')
    const latest = version === 3
    const name = latest ? 'collection.anki21b' : version === 2 ? 'collection.anki21' : 'collection.anki2'
    if (!pack.has(name)) throw new Error('This file has no Anki cards in it.')
    await pack.extract(name, temp, latest)
    if (latest) useCommonSorting(temp)
    source = new DatabaseSync(temp)
    const theirs = readBook(source)

    const list = pack.has('media') ? mediaList(await pack.read('media', latest), latest) : []
    const media = await importMedia(pack, list, latest, collection.mediaDir)

    collection.clock() // Starts the day, which cannot happen halfway through
    collection.backUp()
    collection.forgetUndo()
    const db = source
    const result = collection.transact(() => merge(collection, db, theirs, media.renamed, progress))
    return { ...result, media: media.count, missing: media.missing }
  } finally {
    source?.close()
    pack.close()
    for (const end of ['', '-journal', '-wal', '-shm']) fs.rmSync(temp + end, { force: true })
  }
}

/** Newer collections sort names by a rule that only Anki has, without which SQLite refuses to read them */
function useCommonSorting(file: string): void {
  const db = new DatabaseSync(file)
  try {
    ;(db as { enableDefensive?: (on: boolean) => void }).enableDefensive?.(false)
    db.exec("PRAGMA writable_schema = ON; UPDATE sqlite_schema SET sql = replace(sql, 'COLLATE unicase', 'COLLATE nocase') WHERE sql LIKE '%unicase%'; PRAGMA writable_schema = OFF")
  } finally {
    db.close()
  }
}

const sameShape = (a: Model, b: Model): boolean =>
  a.type === b.type && a.flds.length === b.flds.length && a.tmpls.length === b.tmpls.length && a.flds.every((f, i) => f.name === b.flds[i].name)

const sameText = (a: Model, b: Model): boolean => {
  const flat = (t: string): string => t.replace(/\s+/g, ' ').trim()
  return sameShape(a, b) && a.name === b.name && flat(a.css) === flat(b.css) && a.tmpls.every((t, i) => flat(t.qfmt) === flat(b.tmpls[i].qfmt) && flat(t.afmt) === flat(b.tmpls[i].afmt))
}

function mergeModels(collection: Collection, theirs: Book, renamed: Map<string, string>, used: Set<number>): Map<number, number> {
  const { models } = collection.book
  const ids = new Map<number, number>()
  for (const raw of Object.values(theirs.models)) {
    if (!used.has(Number(raw.id))) continue
    const model: Model = {
      ...raw,
      id: Number(raw.id),
      css: [...renamed].filter(([from]) => from.startsWith('_')).reduce((css, [from, to]) => css.replaceAll(from, to), raw.css),
      tmpls: raw.tmpls.map((t) => ({ ...t, did: null, qfmt: renameMedia(t.qfmt, renamed), afmt: renameMedia(t.afmt, renamed) }))
    }
    const mine = Object.values(models)
    const own = [models[model.id], ...mine.filter((m) => m.originalId === model.id)].find((m) => m && sameShape(m, model)) ?? mine.find((m) => sameText(m, model))
    if (own) {
      if (model.mod > own.mod) models[own.id] = { ...own, css: model.css, tmpls: model.tmpls, flds: model.flds, mod: model.mod, usn: -1 }
      ids.set(model.id, own.id)
      continue
    }
    const id = models[model.id] ? collection.freshId('book') : model.id
    let { name } = model
    while (mine.some((m) => m.name.toLowerCase() === name.toLowerCase())) name += '+'
    models[id] = { ...model, id, name, usn: -1, originalId: id === model.id ? model.originalId ?? null : model.id }
    ids.set(model.id, id)
  }
  return ids
}

function merge(collection: Collection, source: DatabaseSync, theirs: Book, renamed: Map<string, string>, progress: boolean): Omit<ImportResult, 'media' | 'missing'> {
  const { book } = collection
  const notes = source.prepare('SELECT * FROM notes ORDER BY id').all() as unknown as NoteRecord[]
  const cards = source.prepare('SELECT * FROM cards ORDER BY nid, ord').all() as unknown as CardRecord[]
  const modelIds = mergeModels(collection, theirs, renamed, new Set(notes.map((n) => n.mid)))

  // Notes
  const known = new Map(collection.rows<{ id: number; guid: string; mod: number; mid: number }>('SELECT id, guid, mod, mid FROM notes').map((n) => [n.guid, n]))
  const noteIds = new Map<number, number>()
  const existing = new Set<number>()
  const count = { added: 0, updated: 0, unchanged: 0, cards: 0 }
  for (const note of notes) {
    const mid = modelIds.get(note.mid)
    if (mid === undefined) continue
    const fields = splitFields(String(note.flds)).map((f) => renameMedia(f, renamed))
    const text = noteText(fields, book.models[mid].sortf)
    const mine = known.get(note.guid)
    if (mine) {
      noteIds.set(note.id, mine.id)
      existing.add(mine.id)
      if (note.mod > mine.mod && mid === mine.mid) {
        collection.run('UPDATE notes SET mod = ?, usn = -1, tags = ?, flds = ?, sfld = ?, csum = ? WHERE id = ?', note.mod, packTags(note.tags.split(' ')), text.flds, text.sfld, text.csum, mine.id)
        count.updated++
      } else count.unchanged++
      continue
    }
    const id = collection.row('SELECT 1 FROM notes WHERE id = ?', note.id) ? collection.freshId('notes') : note.id
    const tags = note.tags.split(' ').filter((t) => progress || !/^(leech|marked)$/i.test(t))
    collection.insertNote({ id, guid: String(note.guid), mid, mod: note.mod, usn: -1, tags: packTags(tags), ...text, flags: 0, data: '' })
    known.set(String(note.guid), { id, guid: String(note.guid), mod: note.mod, mid })
    noteIds.set(note.id, id)
    count.added++
  }

  // Decks, made as they are needed
  const deckIds = new Map<number, number>()
  const touched = new Set<string>()
  const confOf = (deck: Deck): number => {
    const conf = theirs.dconf[deck.conf]
    if (!progress || !conf || conf.dyn || conf.id === 1) return 1
    book.dconf[conf.id] ??= { ...newConf(conf.id, conf.name), ...conf, usn: -1 } as DeckConf
    return conf.id
  }
  const deckFor = (theirId: number): number => {
    const done = deckIds.get(theirId)
    if (done !== undefined) return done
    const theirDeck = theirs.decks[theirId]
    const usable = theirDeck && !theirDeck.dyn ? theirDeck : null
    const name = cleanDeckName(usable?.name ?? '') || 'Imported'
    const before = collection.findDeck(name)
    const deck = before ?? collection.ensureDeck(name, usable ? confOf(usable) : 1)
    if (!before && usable) {
      deck.desc = usable.desc ?? ''
      if (progress) Object.assign(deck, { newLimit: usable.newLimit ?? null, reviewLimit: usable.reviewLimit ?? null })
    }
    touched.add(name.split('::')[0])
    deckIds.set(theirId, deck.id)
    return deck.id
  }

  // New cards keep their order, after the ones that are here
  const isFresh = (c: CardRecord): boolean => !progress || c.type === TYPE.fresh
  const order = new Map<number, number>()
  for (const c of cards) if (isFresh(c)) order.set(c.nid, Math.min(order.get(c.nid) ?? Infinity, c.type === TYPE.fresh ? c.due : 1e9))
  const places = new Map([...order].sort((a, b) => a[1] - b[1] || a[0] - b[0]).map(([nid], i) => [nid, i]))
  const first = Number(book.conf.nextPos) || 1
  if (places.size) book.conf.nextPos = first + places.size

  const ours = collection.clock().today
  const shift = ours - clockFor(theirs.crt).today
  const cardIds = new Map<number, number>()
  const have = new Map<number, Set<number>>()
  for (const c of cards) {
    const nid = noteIds.get(c.nid)
    if (nid === undefined) continue
    const model = book.models[modelIds.get(notesById(notes).get(c.nid)!.mid)!]
    if (model.type !== 1 && !model.tmpls.some((t) => t.ord === c.ord)) continue
    if (existing.has(nid)) {
      if (!have.has(nid)) have.set(nid, new Set(collection.rows<{ ord: number }>('SELECT ord FROM cards WHERE nid = ?', nid).map((r) => r.ord)))
      if (have.get(nid)!.has(c.ord)) continue
      have.get(nid)!.add(c.ord)
    }
    const did = deckFor(c.odid || c.did)
    const id = collection.row('SELECT 1 FROM cards WHERE id = ?', c.id) ? collection.freshId('cards') : c.id
    const blank = collection.freshCard(nid, did, c.ord, first + (places.get(c.nid) ?? 0))
    if (isFresh(c)) {
      collection.insertCard({ ...blank, id, flags: progress ? c.flags : 0, queue: progress && c.queue === QUEUE.suspended ? QUEUE.suspended : QUEUE.fresh })
    } else {
      const type = c.type === TYPE.review && (c.queue === QUEUE.learning || c.queue === QUEUE.dayLearning) ? TYPE.relearning : c.type
      let due = c.odid && c.odue ? c.odue : c.due
      if (due < 1e9) due += shift
      const rest = type === TYPE.review ? QUEUE.review : due > 1e9 ? QUEUE.learning : QUEUE.dayLearning
      collection.insertCard({ ...c, id, nid, did, type, due, usn: -1, odue: 0, odid: 0, ivl: Math.max(0, c.ivl), queue: c.queue === QUEUE.suspended ? QUEUE.suspended : rest, data: String(c.data ?? '') })
      cardIds.set(c.id, id)
    }
    count.cards++
  }

  if (progress && cardIds.size) {
    for (const r of source.prepare('SELECT * FROM revlog').iterate() as Iterable<Record<string, number>>) {
      const cid = cardIds.get(r.cid)
      if (cid !== undefined) collection.run('INSERT OR IGNORE INTO revlog VALUES (?,?,?,?,?,?,?,?,?)', r.id, cid, -1, r.ease, r.ivl, r.lastIvl, r.factor, r.time, r.type)
    }
  }
  // Notes that came without a usable card would never be seen
  collection.run('DELETE FROM notes WHERE id NOT IN (SELECT nid FROM cards)')
  collection.saveBook()
  return { ...count, decks: [...touched] }
}

const noteMaps = new WeakMap<NoteRecord[], Map<number, NoteRecord>>()
function notesById(notes: NoteRecord[]): Map<number, NoteRecord> {
  let map = noteMaps.get(notes)
  if (!map) noteMaps.set(notes, (map = new Map(notes.map((n) => [n.id, n]))))
  return map
}

// ---------- Export ----------

export async function exportPackage(collection: Collection, file: string, choice: ExportChoice): Promise<{ notes: number; cards: number; missing: string[] }> {
  const { book } = collection
  collection.clock()
  const chosen = choice.deckId === null ? null : book.decks[choice.deckId]
  if (choice.deckId !== null && !chosen) throw new Error('This deck no longer exists.')
  const start = chosen ? `${chosen.name}::`.toLowerCase() : ''
  const ids = Object.values(book.decks).filter((d) => !chosen || d.id === chosen.id || d.name.toLowerCase().startsWith(start)).map((d) => d.id)
  const cards = collection.rows<CardRecord>(`SELECT * FROM cards WHERE did IN (${ids}) ORDER BY nid, ord`)
  if (!cards.length) throw new Error('There are no cards to export.')
  const notes = collection.rows<NoteRecord>(`SELECT * FROM notes WHERE id IN (SELECT nid FROM cards WHERE did IN (${ids}))`)

  // Only what these cards use
  const blank = newBook(Date.now())
  const usedModels = new Set(notes.map((n) => n.mid))
  const usedDecks = new Set(cards.map((c) => c.did))
  const names = new Set(Object.values(book.decks).filter((d) => usedDecks.has(d.id)).flatMap((d) => d.name.toLowerCase().split('::').map((_, i, all) => all.slice(0, i + 1).join('::'))))
  const decks: Book['decks'] = { 1: blank.decks[1] }
  const dconf: Book['dconf'] = { 1: blank.dconf[1] }
  for (const d of Object.values(book.decks)) {
    if (!names.has(d.name.toLowerCase())) continue
    decks[d.id] = { ...newDeck(d.id, d.name, 1), desc: d.desc, mod: d.mod, usn: 0 }
    if (choice.progress && book.dconf[d.conf]) {
      Object.assign(decks[d.id], { conf: d.conf, newLimit: d.newLimit ?? null, reviewLimit: d.reviewLimit ?? null })
      dconf[d.conf] = book.dconf[d.conf]
    }
  }
  const models = Object.fromEntries(Object.values(book.models).filter((m) => usedModels.has(m.id)).map((m) => [m.id, { ...m, usn: 0 }]))
  const conf = { ...blank.conf, curModel: notes[0].mid, nextPos: Number(book.conf.nextPos) || 1 }

  const temp = scratch(collection.dir)
  const part = `${file}.part`
  try {
    const db = createCollection(temp, { crt: book.crt, conf, models, decks, dconf })
    try {
      db.exec('BEGIN')
      const addNote = db.prepare('INSERT INTO notes VALUES (?,?,?,?,?,?,?,?,?,?,?)')
      for (const n of notes) {
        const tags = choice.progress ? n.tags : packTags(n.tags.split(' ').filter((t) => !/^(leech|marked)$/i.test(t)))
        addNote.run(n.id, n.guid, n.mid, n.mod, 0, tags, n.flds, n.sfld, n.csum, 0, '')
      }
      const addCard = db.prepare('INSERT INTO cards VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
      const position = new Map(notes.map((n, i) => [n.id, i + 1]))
      for (const c of cards) {
        const keep = choice.progress
        const queue = c.queue >= QUEUE.suspended ? c.queue : c.type === TYPE.fresh ? 0 : c.type === TYPE.review ? 2 : c.due > 1e9 ? 1 : 3
        if (keep) addCard.run(c.id, c.nid, c.did, c.ord, c.mod, 0, c.type, queue, c.due, c.ivl, c.factor, c.reps, c.lapses, c.left, 0, 0, c.flags, c.data)
        else addCard.run(c.id, c.nid, c.did, c.ord, c.mod, 0, 0, 0, position.get(c.nid)!, 0, 0, 0, 0, 0, 0, 0, 0, '')
      }
      if (choice.progress) {
        const addReview = db.prepare('INSERT INTO revlog VALUES (?,?,?,?,?,?,?,?,?)')
        for (const r of collection.rows<Record<string, number>>(`SELECT * FROM revlog WHERE cid IN (SELECT id FROM cards WHERE did IN (${ids}))`)) {
          addReview.run(r.id, r.cid, 0, r.ease, r.ivl, r.lastIvl, r.factor, r.time, r.type)
        }
      }
      db.exec('COMMIT')
    } finally {
      db.close()
    }

    const media: Record<string, string> = {}
    const missing: string[] = []
    const zip = new yazl.ZipFile()
    zip.addFile(temp, 'collection.anki21')
    if (choice.media) {
      const wanted = new Set<string>()
      notes.forEach((n) => mediaIn(n.flds).forEach((m) => wanted.add(m.normalize('NFC'))))
      const looks = Object.values(models).flatMap((m) => [m.css, ...m.tmpls.flatMap((t) => [t.qfmt, t.afmt])])
      looks.forEach((text) => mediaIn(text).forEach((m) => !m.includes('{{') && wanted.add(m.normalize('NFC'))))
      // Fonts and the like, which a style sheet names
      for (const f of fs.readdirSync(collection.mediaDir)) if (f.startsWith('_') && looks.some((text) => text.includes(f))) wanted.add(f)
      let n = 0
      for (const named of wanted) {
        const name = [named, decodedName(named)].find((f) => path.basename(f) === f && fs.existsSync(path.join(collection.mediaDir, f)))
        if (!name) {
          missing.push(named)
          continue
        }
        media[n] = name
        zip.addFile(path.join(collection.mediaDir, name), String(n++), { compress: false })
      }
    }
    zip.addBuffer(Buffer.from(JSON.stringify(media)), 'media')
    zip.end()
    await new Promise<void>((resolve, reject) => {
      zip.on('error', reject)
      pipeline(zip.outputStream, fs.createWriteStream(part)).then(resolve, reject)
    })
    fs.renameSync(part, file)
    return { notes: notes.length, cards: cards.length, missing }
  } finally {
    fs.rmSync(temp, { force: true })
    fs.rmSync(part, { force: true })
  }
}

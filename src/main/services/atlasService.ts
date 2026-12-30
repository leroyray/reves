import { app, net, safeStorage } from 'electron'
import { createHash } from 'crypto'
import fs from 'fs/promises'
import path from 'path'
import { z } from 'zod'
import type { Article, ArticleSection, AtlasAnswer, AtlasEvent, AtlasKeys, CityArticle, CountryFacts, EventKind, Figure, Flight, OrbitData, Ship, Track } from '@shared/atlas'

const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE
const lat = z.number().min(-90).max(90)
const lon = z.number().min(-180).max(180)
const requestSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('picture'), area: z.tuple([lat, lon, lat, lon]).optional() }),
  z.object({ kind: z.literal('facts'), iso3: z.string().regex(/^[A-Z]{3}$/), factbook: z.string().regex(/^[a-z-]+\/[a-z]{2}$/).nullable() }),
  z.object({ kind: z.literal('article'), title: z.string().min(1).max(120) }),
  z.object({ kind: z.literal('city'), name: z.string().min(1).max(120), lat, lon }),
  z.object({ kind: z.literal('tile'), z: z.number().int().min(0).max(19), x: z.number().int().min(0).max(524287), y: z.number().int().min(0).max(524287) }),
  z.object({ kind: z.literal('weather'), points: z.array(z.tuple([lat, lon])).min(1).max(590) }),
  z.object({ kind: z.literal('track'), id: z.string().regex(/^[0-9a-f]{6}$/) }),
  z.object({ kind: z.enum(['satellites', 'events', 'flights', 'ships', 'keys']) })
])
const keysSchema = z.object({
  ships: z.string().trim().max(200).optional(),
  flightsId: z.string().trim().max(200).optional(),
  flightsSecret: z.string().trim().max(200).optional(),
  esri: z.string().trim().max(1000).optional()
})

const folder = (): string => path.join(app.getPath('userData'), 'atlas')

async function request(url: string, init: { headers?: Record<string, string>; method?: string; body?: string } = {}): Promise<Response> {
  const res = await net.fetch(url, { ...init, credentials: 'omit', signal: AbortSignal.timeout(30_000) })
  if (res.status === 429) throw new Error(`${new URL(url).hostname} has had too many requests. Try again later.`)
  if (!res.ok) throw new Error(`${new URL(url).hostname} answered with an error (${res.status}).`)
  return res
}
const getJson = async (url: string, headers?: Record<string, string>): Promise<any> => (await request(url, { headers })).json()

/* ---- What was fetched is kept, so that sources are asked no more than they allow ---- */

const memory = new Map<string, { at: number; data: unknown }>()
const busy = new Map<string, Promise<AtlasAnswer<any>>>()

function keep<T>(name: string, lifetime: number, load: () => Promise<T>): Promise<AtlasAnswer<T>> {
  const running = busy.get(name)
  if (running) return running
  const work = (async (): Promise<AtlasAnswer<T>> => {
    const file = path.join(folder(), `${name}.json`)
    let saved = memory.get(name) as { at: number; data: T } | undefined
    if (!saved) {
      try {
        saved = JSON.parse(await fs.readFile(file, 'utf8'))
      } catch {
        // Not fetched before, or damaged: fetched again
      }
    }
    const isUsable = saved !== undefined && Number.isFinite(saved.at) && saved.data !== undefined
    if (isUsable) memory.set(name, saved!)
    if (isUsable && Date.now() - saved!.at < lifetime) return { ...saved!, old: false }
    try {
      const fresh = { at: Date.now(), data: await load() }
      memory.set(name, fresh)
      await fs.mkdir(folder(), { recursive: true })
      await fs.writeFile(file, JSON.stringify(fresh))
      return { ...fresh, old: false }
    } catch (err) {
      if (isUsable) return { ...saved!, old: true }
      throw err
    }
  })().finally(() => busy.delete(name))
  busy.set(name, work)
  return work
}

/* ---- Pictures of the Earth, from NASA ---- */

async function picture(area?: [number, number, number, number]): Promise<ArrayBuffer> {
  const file = path.join(folder(), 'earth.jpg')
  if (!area) {
    const saved = await fs.readFile(file).catch(() => null)
    if (saved && saved.length > 100_000) return new Uint8Array(saved).buffer
  }
  const [south, west, north, east] = area ?? [-90, -180, 90, 180]
  const [width, height] = area ? [1536, Math.max(64, Math.min(1536, Math.round((1536 * (north - south)) / (east - west))))] : [4096, 2048]
  const res = await request(
    'https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi?SERVICE=WMS&REQUEST=GetMap&VERSION=1.3.0&STYLES=' +
      `&LAYERS=BlueMarble_ShadedRelief_Bathymetry&CRS=EPSG:4326&FORMAT=image/jpeg&BBOX=${south},${west},${north},${east}&WIDTH=${width}&HEIGHT=${height}`
  )
  if (!res.headers.get('content-type')?.startsWith('image/')) throw new Error('NASA sent no picture.')
  const data = await res.arrayBuffer()
  if (!area) {
    await fs.mkdir(folder(), { recursive: true })
    await fs.writeFile(file, new Uint8Array(data))
  }
  return data
}

/* ---- Countries ---- */

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ccedil: 'ç', eacute: 'é', egrave: 'è', ntilde: 'ñ', aacute: 'á', atilde: 'ã', oacute: 'ó', iacute: 'í', uuml: 'ü', ouml: 'ö', auml: 'ä', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', ndash: '–', mdash: '–' }
const plain = (v: unknown): string =>
  (typeof v === 'string' ? v : '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Math.min(0x10ffff, Number(n))))
    .replace(/&([a-z]+);/gi, (all, name) => ENTITIES[name.toLowerCase()] ?? all)
    .replace(/\s+/g, ' ')
    .trim()

/** "11.208 million PARIS (capital), 1.761 million Lyon" → "Paris" */
function firstCity(text: string): string {
  const name = text.match(/^[\d.,]+\s*(?:million|billion)?\s*(.+?)(?:\s*\(|,|;|$)/)?.[1] ?? ''
  return name === name.toUpperCase() ? name.toLowerCase().replace(/(^|[\s'-])\p{L}/gu, (c) => c.toUpperCase()) : name
}

async function facts(iso3: string, factbook: string | null): Promise<CountryFacts> {
  const figure = async (id: string): Promise<Figure | null> => {
    const [, rows] = await getJson(`https://api.worldbank.org/v2/country/${iso3}/indicator/${id}?format=json&mrnev=1`)
    const row = rows?.[0]
    return typeof row?.value === 'number' ? { value: row.value, year: String(row.date) } : null
  }
  const [bank, book] = await Promise.all([
    Promise.allSettled(['SP.POP.TOTL', 'NY.GDP.MKTP.CD', 'VC.IHR.PSRC.P5'].map(figure)),
    factbook ? getJson(`https://raw.githubusercontent.com/factbook/factbook.json/master/${factbook}.json`).catch(() => null) : null
  ])
  // Kept for weeks, so something that failed for a moment must not be kept as "nothing known"
  if (bank.some((b) => b.status === 'rejected') || (factbook && !book)) throw new Error('The facts about this country could not be loaded. Check your connection and try again.')
  const [population, gdp, homicides] = bank.map((b) => (b.status === 'fulfilled' ? b.value : null))
  const people = book?.['People and Society']
  const total = people?.Population?.total?.text ?? people?.Population?.text
  return {
    population,
    gdp,
    homicides,
    largestCity: firstCity(plain(people?.['Major urban areas - population']?.text)),
    languages: plain(people?.Languages?.Languages?.text ?? people?.Languages?.text),
    religions: plain(people?.Religions?.text),
    government: plain(book?.Government?.['Government type']?.text),
    populationText: plain(total),
    gdpText: plain(book?.Economy?.['GDP (official exchange rate)']?.text)
  }
}

const LEFT_OUT = /^(see also|notes?|references|external links|further reading|bibliography|sources|citations|footnotes|works cited|explanatory notes)$/i

async function article(title: string): Promise<Article> {
  const [data, media] = await Promise.all([
    getJson(
      'https://en.wikipedia.org/w/api.php?action=query&prop=extracts|info&inprop=url&explaintext=1&exsectionformat=wiki&redirects=1&format=json&formatversion=2' +
        `&titles=${encodeURIComponent(title)}`
    ),
    getJson(`https://en.wikipedia.org/api/rest_v1/page/media-list/${encodeURIComponent(title.replace(/ /g, '_'))}`).catch(() => null)
  ])
  const page = data.query?.pages?.[0]
  if (!page?.extract) throw new Error('Wikipedia has no article about this place under that name.')
  const images = new Map<number, ArticleSection['images']>()
  for (const item of media?.items ?? []) {
    const src = item.srcset?.[0]?.src
    if (item.type !== 'image' || typeof src !== 'string' || !/^\/\/[a-z]+\.wikimedia\.org\//.test(src) || !/\.(jpe?g|png)$/i.test(item.title)) continue
    const list = images.get(item.section_id) ?? []
    images.set(item.section_id, list)
    if (item.section_id > 0 && list.length < 2) list.push({ src: `https:${src.split('?')[0]}`, caption: plain(item.caption?.text) })
  }
  const sections: ArticleSection[] = []
  let skipping = false
  // Every heading counts, as pictures are listed by the number of their section
  String(page.extract).split(/^(?==+ .+ =+$)/m).forEach((part, i) => {
    const heading = part.match(/^(=+) (.+?) =+\n?/)
    const level = heading?.[1].length ?? 2
    const name = heading?.[2] ?? ''
    if (level === 2) skipping = LEFT_OUT.test(name)
    const text = part.slice(heading?.[0].length ?? 0).trim()
    if (!skipping) sections.push({ title: name, level, text, images: images.get(i) ?? [] })
  })
  // A main section with nothing in it or in its parts
  const kept = sections.filter((s, i) => {
    if (s.text || s.images.length) return true
    for (let n = i + 1; n < sections.length && sections[n].level > s.level; n++) if (sections[n].text) return true
    return false
  })
  return { title: page.title, url: page.fullurl, sections: kept }
}

/* ---- Cities ---- */

const simple = (s: string): string => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

/** The map knows a city by name and position, so the article is the one found by both */
async function city(name: string, at: number, east: number): Promise<CityArticle> {
  const words = name.replace(/["\\:]/g, ' ')
  const data = await getJson(
    'https://en.wikipedia.org/w/api.php?action=query&format=json&formatversion=2&generator=search&gsrlimit=10' +
      '&prop=coordinates|pageimages|description|extracts&exintro=1&explaintext=1&exsentences=4&exlimit=max&colimit=max&pilimit=max&pithumbsize=640' +
      `&gsrsearch=${encodeURIComponent(`${words} nearcoord:30km,${at.toFixed(4)},${east.toFixed(4)}`)}`
  )
  const pages: any[] = (data.query?.pages ?? []).sort((a: any, b: any) => a.index - b.index)
  const wanted = simple(name)
  // "Springfield, Illinois" and "Victoria (city)" are about the place called by the first part
  const page = pages.find((p) => simple(p.title).split(/, | \(/)[0] === wanted) ?? pages.find((p) => simple(p.title).startsWith(wanted))
  if (!page) throw new Error(`Wikipedia has no article found for ${name}.`)
  const image = String(page.thumbnail?.source ?? '')
  return {
    title: page.title,
    description: plain(page.description),
    summary: String(page.extract ?? '').trim(),
    image: /^https:\/\/(upload|thumb)\.wikimedia\.org\//.test(image) ? image : ''
  }
}

/* ---- Satellite pictures from Esri, with the user's own key ---- */

/** Not saved: Esri's terms do not allow keeping them */
async function tile(z: number, x: number, y: number): Promise<ArrayBuffer> {
  const key = (await readKeys()).esri
  if (!key) throw new Error('Add an Esri key to see its pictures.')
  const res = await net.fetch(`https://ibasemaps-api.arcgis.com/arcgis/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}?token=${encodeURIComponent(key)}`, { credentials: 'omit', signal: AbortSignal.timeout(30_000) })
  if (!res.ok || !res.headers.get('content-type')?.startsWith('image/')) throw new Error('Esri did not send the picture. Check your Esri key in Settings.')
  return res.arrayBuffer()
}

/* ---- Weather, from Open-Meteo ---- */

async function weather(points: Array<[number, number]>): Promise<Array<[number, number, number]>> {
  const parts: Array<Array<[number, number]>> = []
  for (let i = 0; i < points.length; i += 200) parts.push(points.slice(i, i + 200))
  const answers = await Promise.all(
    parts.map(async (part) => {
      const data = await getJson(
        `https://api.open-meteo.com/v1/forecast?current=temperature_2m,weather_code,is_day&latitude=${part.map((p) => p[0]).join()}&longitude=${part.map((p) => p[1]).join()}`
      )
      return (Array.isArray(data) ? data : [data]).map((d: any): [number, number, number] => [Number(d.current.temperature_2m), Number(d.current.weather_code), Number(d.current.is_day)])
    })
  )
  return answers.flat()
}

/* ---- Live feeds ---- */

async function satellites(): Promise<OrbitData[]> {
  const found = new Map<number, OrbitData>()
  // One at a time: CelesTrak asks for restraint
  for (const group of ['stations', 'visual', 'weather', 'science', 'resource']) {
    for (const s of (await getJson(`https://celestrak.org/NORAD/elements/gp.php?GROUP=${group}&FORMAT=json`)) as OrbitData[]) found.set(s.NORAD_CAT_ID, s)
  }
  return [...found.values()]
}

const EVENT_KINDS: Record<string, EventKind> = { wildfires: 'wildfire', severeStorms: 'storm', volcanoes: 'volcano', seaLakeIce: 'ice', earthquakes: 'earthquake' }
const webLink = (v: unknown): string => (/^https?:\/\//.test(String(v)) ? String(v) : '')

async function events(): Promise<AtlasEvent[]> {
  const [quakes, nature] = await Promise.allSettled([
    getJson('https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_day.geojson'),
    getJson('https://eonet.gsfc.nasa.gov/api/v3/events?status=open&days=30&limit=500')
  ])
  if (quakes.status === 'rejected' && nature.status === 'rejected') throw quakes.reason
  const list: AtlasEvent[] = []
  if (quakes.status === 'fulfilled') {
    for (const f of quakes.value.features) {
      const [x, y, depth] = f.geometry.coordinates
      list.push({ id: f.id, kind: 'earthquake', title: `Earthquake ${Number(f.properties.mag).toFixed(1)}`, lat: y, lon: x, time: f.properties.time, detail: `${plain(f.properties.place)}, ${Math.round(depth)} km deep`, url: webLink(f.properties.url) })
    }
  }
  if (nature.status === 'fulfilled') {
    for (const e of nature.value.events) {
      const last = e.geometry?.[e.geometry.length - 1]
      const kind = EVENT_KINDS[e.categories?.[0]?.id] ?? 'other'
      if (last?.type !== 'Point' || kind === 'earthquake') continue
      const size = last.magnitudeValue ? `${Number(last.magnitudeValue).toLocaleString('en')} ${String(last.magnitudeUnit).replace('NM^2', 'sq nautical miles').replace('kts', 'knots')}` : ''
      list.push({ id: e.id, kind, title: plain(e.title), lat: last.coordinates[1], lon: last.coordinates[0], time: Date.parse(last.date), detail: [plain(e.categories[0].title), size].filter(Boolean).join(', '), url: webLink(e.sources?.[0]?.url) })
    }
  }
  return list.filter((e) => Number.isFinite(e.lat) && Number.isFinite(e.lon)).sort((a, b) => b.time - a.time)
}

let token: { value: string; until: number } | null = null
async function skyHeaders(): Promise<Record<string, string>> {
  const { flightsId, flightsSecret } = await readKeys()
  if (!flightsId || !flightsSecret) return {}
  if (!token || token.until < Date.now()) {
    const res = await request('https://auth.opensky-network.org/auth/realms/opensky-network/protocol/openid-connect/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'client_credentials', client_id: flightsId, client_secret: flightsSecret }).toString()
    }).catch(() => {
      throw new Error('OpenSky did not accept the flight account in Settings.')
    })
    const data = (await res.json()) as { access_token: string; expires_in: number }
    token = { value: data.access_token, until: Date.now() + (data.expires_in - 60) * 1000 }
  }
  return { authorization: `Bearer ${token.value}` }
}

async function flights(): Promise<Flight[]> {
  const data = await getJson('https://opensky-network.org/api/states/all', await skyHeaders())
  const list: Flight[] = []
  for (const s of data.states ?? []) {
    if (s[8] || typeof s[5] !== 'number' || typeof s[6] !== 'number') continue
    list.push({ id: s[0], name: String(s[1] ?? '').trim() || String(s[0]).toUpperCase(), country: String(s[2] ?? ''), lon: +s[5].toFixed(3), lat: +s[6].toFixed(3), height: Math.round(s[13] ?? s[7] ?? 0), speed: Math.round(s[9] ?? 0), heading: Math.round(s[10] ?? 0), time: (s[3] ?? data.time) * 1000 })
  }
  return list
}

async function track(id: string): Promise<Track> {
  const data = await getJson(`https://opensky-network.org/api/tracks/all?icao24=${id}&time=0`, await skyHeaders())
  // Each is: time, latitude, longitude, height in meters, heading, on the ground
  const path: unknown[][] = (data.path ?? []).filter((p: unknown[]) => typeof p[1] === 'number' && typeof p[2] === 'number')
  const [first] = path
  return {
    points: path.map((p) => [p[1] as number, p[2] as number]),
    departed: first !== undefined && (first[5] === true || (typeof first[3] === 'number' && first[3] < 1000))
  }
}

/* Ships arrive one by one over an open connection, which closes when nobody looks any more */

const MAX_SHIPS = 8000
const ships = new Map<string, Ship>()
let shipSocket: WebSocket | null = null
let shipError = ''
let shipRest: ReturnType<typeof setTimeout> | undefined
let shipRetryAt = 0

function closeShips(): void {
  const socket = shipSocket
  shipSocket = null
  socket?.close()
}

async function liveShips(): Promise<Ship[]> {
  const key = (await readKeys()).ships
  if (!key) throw new Error('Ships need a free key from aisstream.io.')
  clearTimeout(shipRest)
  shipRest = setTimeout(closeShips, 20_000)
  if (!shipSocket && Date.now() > shipRetryAt) {
    const socket = new WebSocket('wss://stream.aisstream.io/v0/stream')
    shipSocket = socket
    shipRetryAt = Date.now() + 15_000
    socket.binaryType = 'arraybuffer'
    socket.onopen = () => socket.send(JSON.stringify({ APIKey: key, BoundingBoxes: [[[-90, -180], [90, 180]]], FilterMessageTypes: ['PositionReport'] }))
    socket.onmessage = ({ data }) => {
      try {
        const m = JSON.parse(typeof data === 'string' ? data : new TextDecoder().decode(data as ArrayBuffer))
        if (m.error) {
          shipError = `aisstream.io says: ${String(m.error).slice(0, 120)}`
          return
        }
        const report = m.Message?.PositionReport
        const { MMSI, ShipName, latitude, longitude } = m.MetaData ?? {}
        if (!report || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return
        shipError = ''
        const id = String(MMSI)
        // Put last again, so that the first are always the oldest
        ships.delete(id)
        ships.set(id, { id, name: String(ShipName ?? '').trim() || `Ship ${id}`, lat: +latitude.toFixed(4), lon: +longitude.toFixed(4), speed: report.Sog ?? 0, heading: report.TrueHeading < 360 ? report.TrueHeading : (report.Cog ?? 0), time: Date.now() })
        if (ships.size > MAX_SHIPS) ships.delete(ships.keys().next().value!)
      } catch {
        // One message that makes no sense
      }
    }
    socket.onclose = () => {
      if (shipSocket === socket) shipSocket = null
    }
    socket.onerror = () => {
      shipError ||= 'aisstream.io could not be reached. Trying again.'
    }
  }
  const oldest = Date.now() - 30 * MINUTE
  for (const [id, ship] of ships) {
    if (ship.time > oldest) break
    ships.delete(id)
  }
  if (ships.size === 0 && shipError) throw new Error(shipError)
  return [...ships.values()]
}

/* ---- Keys: encrypted with the user's Windows account, and never sent to the interface ---- */

const keyFile = (): string => path.join(app.getPath('userData'), 'atlas-keys.bin')

async function readKeys(): Promise<AtlasKeys> {
  try {
    return JSON.parse(safeStorage.decryptString(await fs.readFile(keyFile())))
  } catch {
    return {}
  }
}

export async function saveAtlasKeys(raw: unknown): Promise<void> {
  const change = keysSchema.parse(raw)
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Windows cannot store the key safely right now, so it was not saved.')
  await fs.writeFile(keyFile(), safeStorage.encryptString(JSON.stringify({ ...(await readKeys()), ...change })))
  token = null
  shipError = ''
  shipRetryAt = 0
  closeShips()
  if (change.flightsId !== undefined) memory.delete('flights')
}

/* ---- */

export async function getAtlas(raw: unknown): Promise<AtlasAnswer<unknown>> {
  const r = requestSchema.parse(raw)
  const now = async <T>(data: Promise<T>): Promise<AtlasAnswer<T>> => ({ data: await data, at: Date.now(), old: false })
  switch (r.kind) {
    case 'picture':
      return now(picture(r.area))
    case 'facts':
      return keep(`facts-${r.iso3}`, 14 * DAY, () => facts(r.iso3, r.factbook))
    case 'article':
      return keep(`article-${createHash('sha1').update(r.title).digest('hex').slice(0, 16)}`, 7 * DAY, () => article(r.title))
    case 'city':
      return keep(`city-${createHash('sha1').update(JSON.stringify([r.name, r.lat.toFixed(2), r.lon.toFixed(2)])).digest('hex').slice(0, 16)}`, 7 * DAY, () => city(r.name, r.lat, r.lon))
    case 'tile':
      return now(tile(r.z, r.x, r.y))
    case 'weather':
      return keep(`weather-${createHash('sha1').update(JSON.stringify(r.points)).digest('hex').slice(0, 16)}`, 60 * MINUTE, () => weather(r.points))
    case 'satellites':
      return keep('satellites', 3 * 60 * MINUTE, satellites)
    case 'events':
      return keep('events', 10 * MINUTE, events)
    case 'flights': {
      // OpenSky allows about 100 looks at the whole world a day, or 1,000 with an account
      const { flightsId, flightsSecret } = await readKeys()
      return keep('flights', flightsId && flightsSecret ? 1.5 * MINUTE : 15 * MINUTE, flights)
    }
    case 'track':
      return now(track(r.id))
    case 'ships':
      return now(liveShips())
    case 'keys': {
      const keys = await readKeys()
      return now(Promise.resolve({ ships: Boolean(keys.ships), flights: Boolean(keys.flightsId && keys.flightsSecret), esri: Boolean(keys.esri) }))
    }
  }
}

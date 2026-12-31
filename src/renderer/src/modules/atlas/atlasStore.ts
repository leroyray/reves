import { create } from 'zustand'
import type { AtlasAnswer, AtlasAnswers, AtlasEvent, AtlasRequest, Flight, Ship, Track } from '@shared/atlas'
import { json2satrec, type SatRec } from 'satellite.js'
import type { Area, Borders, Country } from './geo'
import { blend, WEATHER_POINTS, type HeatMap } from './weather'

export type AtlasMode = 'map' | 'weather' | 'live'
export type AtlasLook = 'satellite' | 'lines' | 'ascii'
export type FeedId = 'flights' | 'ships' | 'satellites' | 'events'
export const FEEDS: Array<{ id: FeedId; label: string }> = [
  { id: 'flights', label: 'Flights' },
  { id: 'ships', label: 'Ships' },
  { id: 'satellites', label: 'Satellites' },
  { id: 'events', label: 'Events' }
]
export interface Sat {
  id: string
  name: string
  rec: SatRec
}
export const SPACE_STATION = '25544'
export interface Followed {
  feed: FeedId
  id: string
}
export interface FeedState {
  at: number
  old: boolean
  loading: boolean
  error: string
}
const RESTING: FeedState = { at: 0, old: false, loading: false, error: '' }

/** A city picked on the 2D map */
export interface Place {
  name: string
  lat: number
  lon: number
  /** Two letters, empty when not known */
  country: string
}

interface AtlasState {
  view: 'globe' | '2d'
  /** What lies under the roads of the 2D map */
  imagery: 'map' | 'satellite'
  /** The city whose details are open */
  city: Place | null
  cityPage: boolean
  mode: AtlasMode
  look: AtlasLook
  unit: 'C' | 'F'
  layers: Record<FeedId, boolean>
  borders: Borders
  /** The disputed place under the pointer */
  area: Area | null
  /** The country whose details are open */
  country: Country | null
  tab: 'overview' | 'notes'
  /** The country whose full page is open */
  page: Country | null
  follow: Followed | null
  /** The way of the plane that is followed. Null while it is looked up. */
  track: Track | null
  flights: Flight[]
  ships: Ship[]
  satellites: Sat[]
  events: AtlasEvent[]
  feeds: Record<FeedId, FeedState>
  heat: HeatMap | null
  weather: FeedState
  keys: { ships: boolean; flights: boolean; esri: boolean }
}

/** What stays the same the next time Rêves opens */
const SAVED = ['view', 'imagery', 'mode', 'look', 'unit', 'layers', 'borders'] as const
const saved = ((): Partial<AtlasState> => {
  try {
    const s = JSON.parse(localStorage.getItem('reves-atlas') ?? '{}')
    return {
      ...(['globe', '2d'].includes(s.view) && { view: s.view }),
      ...(['map', 'satellite'].includes(s.imagery) && { imagery: s.imagery }),
      ...(['map', 'weather', 'live'].includes(s.mode) && { mode: s.mode }),
      ...(['satellite', 'lines', 'ascii'].includes(s.look) && { look: s.look }),
      ...(['C', 'F'].includes(s.unit) && { unit: s.unit }),
      ...(['control', 'marked', 'india'].includes(s.borders) && { borders: s.borders }),
      ...(FEEDS.every((f) => typeof s.layers?.[f.id] === 'boolean') && { layers: s.layers })
    }
  } catch {
    return {}
  }
})()

export const useAtlas = create<AtlasState>(() => ({
  view: 'globe',
  imagery: 'map',
  city: null,
  cityPage: false,
  mode: 'map',
  look: 'satellite',
  unit: 'C',
  layers: { flights: true, ships: true, satellites: true, events: true },
  borders: 'marked',
  area: null,
  country: null,
  tab: 'overview',
  page: null,
  follow: { feed: 'satellites', id: SPACE_STATION },
  track: null,
  flights: [],
  ships: [],
  satellites: [],
  events: [],
  feeds: { flights: RESTING, ships: RESTING, satellites: RESTING, events: RESTING },
  heat: null,
  weather: RESTING,
  keys: { ships: false, flights: false, esri: false },
  ...saved
}))
useAtlas.subscribe((s, before) => {
  if (SAVED.every((k) => s[k] === before[k])) return
  localStorage.setItem('reves-atlas', JSON.stringify(Object.fromEntries(SAVED.map((k) => [k, s[k]]))))
})

export async function ask<K extends AtlasRequest['kind']>(request: Extract<AtlasRequest, { kind: K }>): Promise<AtlasAnswer<AtlasAnswers[K]>> {
  const res = await window.reves.atlas.get<K>(request)
  if (!res.ok || !res.data) throw new Error(friendly(res.error))
  return res.data
}
const friendly = (error?: string): string =>
  !error || /net::ERR_|fetch failed|aborted|timeout/i.test(error) ? 'No answer. Check your internet connection.' : error

const setFeed = (id: FeedId, patch: Partial<FeedState>): void => useAtlas.setState((s) => ({ feeds: { ...s.feeds, [id]: { ...s.feeds[id], ...patch } } }))

const load: Record<FeedId, () => Promise<void>> = {
  flights: async () => {
    const { data, at, old } = await ask({ kind: 'flights' })
    useAtlas.setState({ flights: data })
    setFeed('flights', { at, old })
  },
  ships: async () => {
    const { data, at } = await ask({ kind: 'ships' })
    useAtlas.setState({ ships: data })
    setFeed('ships', { at, old: false })
  },
  satellites: async () => {
    const { data, at, old } = await ask({ kind: 'satellites' })
    if (useAtlas.getState().feeds.satellites.at === at) return
    const satellites = data.flatMap((d): Sat[] => {
      try {
        const rec = json2satrec(d as unknown as Parameters<typeof json2satrec>[0])
        return rec.error ? [] : [{ id: String(d.NORAD_CAT_ID), name: String(d.OBJECT_NAME), rec }]
      } catch {
        return []
      }
    })
    useAtlas.setState({ satellites })
    setFeed('satellites', { at, old })
  },
  events: async () => {
    const { data, at, old } = await ask({ kind: 'events' })
    useAtlas.setState({ events: data })
    setFeed('events', { at, old })
  }
}
const EVERY: Record<FeedId, number> = { flights: 60_000, ships: 4_000, satellites: 30 * 60_000, events: 5 * 60_000 }

/** Keeps one feed up to date until the returned function is called */
export function runFeed(id: FeedId): () => void {
  let timer: ReturnType<typeof setTimeout>
  let stopped = false
  const run = async (): Promise<void> => {
    setFeed(id, { loading: true })
    try {
      await load[id]()
      setFeed(id, { loading: false, error: '' })
    } catch (err) {
      setFeed(id, { loading: false, error: err instanceof Error ? err.message : String(err) })
    }
    if (!stopped) timer = setTimeout(run, EVERY[id])
  }
  void run()
  return () => {
    stopped = true
    clearTimeout(timer)
  }
}

export async function loadWeather(): Promise<void> {
  const set = (patch: Partial<FeedState>): void => useAtlas.setState((s) => ({ weather: { ...s.weather, ...patch } }))
  set({ loading: true })
  try {
    const { data, at, old } = await ask({ kind: 'weather', points: WEATHER_POINTS })
    if (useAtlas.getState().weather.at !== at) useAtlas.setState({ heat: blend(data) })
    set({ at, old, loading: false, error: '' })
  } catch (err) {
    set({ loading: false, error: err instanceof Error ? err.message : String(err) })
  }
}

export async function refreshKeys(): Promise<void> {
  const { data } = await ask({ kind: 'keys' })
  useAtlas.setState({ keys: data })
}

export const openCountry = (country: Country | null, tab: 'overview' | 'notes' = 'overview'): void => useAtlas.setState({ country, tab, city: null, cityPage: false })
export const openCity = (city: Place | null): void => useAtlas.setState({ city, tab: 'overview', country: null, cityPage: false })
